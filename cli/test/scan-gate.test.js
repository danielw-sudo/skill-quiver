'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const gate = require(path.join(REPO_ROOT, '.github', 'scripts', 'skill-scan.js'));

// Fake `skillspector scan <dir> --format json --output <file> [--no-llm]`.
// Mirrors v2.13.7: JSON with risk_assessment.score, exit 1 when > 50,
// exit 2 (no report) on failure. Scores come from FAKE_SCORES by dir suffix.
const FAKE = `
const fs = require('fs');
const a = process.argv.slice(2);
const dir = a[1].replace(/\\\\/g, '/');
const out = a[a.indexOf('--output') + 1];
const scores = JSON.parse(process.env.FAKE_SCORES || '{}');
const key = Object.keys(scores).find(k => dir.endsWith(k));
const score = key ? scores[key] : 0;
if (score === 'crash') { process.stderr.write('boom'); process.exit(2); }
fs.writeFileSync(out, JSON.stringify({
  execution_successful: true,
  risk_assessment: { score, severity: score > 50 ? 'HIGH' : 'LOW' },
  issues: score ? [{ id: 'x' }] : [],
  argv: a,
}));
process.exit(score > 50 ? 1 : 0);
`;

function fakeCmd() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiver-fake-ss-'));
  const file = path.join(dir, 'fake-skillspector.js');
  fs.writeFileSync(file, FAKE);
  return [process.execPath, file];
}

test('skillDirsFor maps changed files to their skill directories', () => {
  const dirs = gate.skillDirsFor(REPO_ROOT, [
    'test/tdd-workflow/SKILL.md',
    'domain/manim-video/references/scene-planning.md',
    'design/core/fireworks-tech-graph/scripts/generate-diagram.sh',
    'test/tdd-workflow/SKILL.md',
    'README.md',
    'cli/lib/spawn.js',
    'workbench/skill-stocktake/scan.sh',
    'prompt/prompt-master/SKILL.md', // deleted skill
    '',
  ]);
  assert.deepEqual(dirs, ['design/core/fireworks-tech-graph', 'domain/manim-video', 'test/tdd-workflow']);
});

test('allSkillDirs covers every indexed skill', () => {
  const index = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'skills.json'), 'utf8'));
  assert.deepEqual(gate.allSkillDirs(REPO_ROOT).sort(), index.map(s => s.id).sort());
});

test('classify follows the curation policy boundaries', () => {
  assert.equal(gate.classify(0), 'PASS');
  assert.equal(gate.classify(25), 'PASS');
  assert.equal(gate.classify(26), 'REVIEW');
  assert.equal(gate.classify(50), 'REVIEW');
  assert.equal(gate.classify(51), 'REJECT');
});

test('scanOne: verdicts from the report, errors when the scan fails, static mode by default', () => {
  const cmd = fakeCmd();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiver-scan-out-'));
  process.env.FAKE_SCORES = JSON.stringify({ 'plan/blueprint': 10, 'test/verify': 40, 'review/sec-scan': 75, 'test/tdd-workflow': 'crash' });
  try {
    const run = dir => gate.scanOne(REPO_ROOT, dir, { cmd, outDir, llm: false });
    const pass = run('plan/blueprint');
    assert.equal(pass.verdict, 'PASS');
    assert.ok(JSON.parse(fs.readFileSync(pass.report, 'utf8')).argv.includes('--no-llm'));
    assert.equal(run('test/verify').verdict, 'REVIEW');
    const reject = run('review/sec-scan');
    assert.deepEqual([reject.verdict, reject.score, reject.exit], ['REJECT', 75, 1]);
    const crash = run('test/tdd-workflow');
    assert.equal(crash.verdict, 'ERROR');
    assert.match(crash.detail, /no JSON report \(exit 2\) boom/);
    const llm = gate.scanOne(REPO_ROOT, 'plan/blueprint', { cmd, outDir, llm: true });
    assert.ok(!JSON.parse(fs.readFileSync(llm.report, 'utf8')).argv.includes('--no-llm'));
  } finally {
    delete process.env.FAKE_SCORES;
  }
});

test('main: exit 1 on a reject, 0 when only review/pass, summary written', () => {
  const cmd = fakeCmd();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'quiver-gate-'));
  const changed = path.join(work, 'changed.txt');
  fs.writeFileSync(changed, 'plan/blueprint/SKILL.md\ntest/verify/SKILL.md\nREADME.md\n');
  const env = { ...process.env };
  const log = console.log;
  console.log = () => {};
  try {
    Object.assign(process.env, {
      SKILLSPECTOR_CMD: JSON.stringify(cmd),
      SCAN_OUT_DIR: path.join(work, 'out1'),
      GITHUB_STEP_SUMMARY: path.join(work, 'summary.md'),
      FAKE_SCORES: JSON.stringify({ 'test/verify': 40 }),
    });
    delete process.env.ANTHROPIC_API_KEY;
    assert.equal(gate.main(['--changed', changed]), 0);
    const summary = fs.readFileSync(path.join(work, 'summary.md'), 'utf8');
    assert.match(summary, /REVIEW \| 40/);
    assert.match(summary, /static only/);

    process.env.SCAN_OUT_DIR = path.join(work, 'out2');
    process.env.FAKE_SCORES = JSON.stringify({ 'plan/blueprint': 90 });
    assert.equal(gate.main(['--changed', changed]), 1);

    fs.writeFileSync(changed, 'README.md\n');
    assert.equal(gate.main(['--changed', changed]), 0);
  } finally {
    console.log = log;
    for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
    Object.assign(process.env, env);
  }
});

test('allowlist: valid entries load, malformed ones are reported', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quiver-allow-'));
  assert.deepEqual(gate.loadAllowlist(root), { entries: {}, problems: [] });

  fs.writeFileSync(path.join(root, 'scan-allowlist.json'), JSON.stringify({ skills: {
    'a/good': { max_score: 60, reason: 'reviewed', reviewed_at: '2026-12-01' },
    'a/no-reason': { max_score: 60, reason: ' ', reviewed_at: '2026-12-01' },
    'a/bad-score': { max_score: 120, reason: 'x', reviewed_at: '2026-12-01' },
    'a/bad-date': { max_score: 60, reason: 'x', reviewed_at: 'yesterday' },
  } }));
  const r = gate.loadAllowlist(root);
  assert.deepEqual(Object.keys(r.entries), ['a/good']);
  assert.equal(r.problems.length, 3);

  fs.writeFileSync(path.join(root, 'scan-allowlist.json'), '{ not json');
  assert.equal(gate.loadAllowlist(root).problems.length, 1);
});

test('allowlist: accepts a reviewed score, fails again if it rises', () => {
  const entry = { max_score: 60, reason: 'auth skill', reviewed_at: '2026-12-01' };
  const reject = s => ({ dir: 'x', verdict: 'REJECT', score: s });
  assert.equal(gate.applyAllowlist(reject(60), entry).verdict, 'ACCEPTED');
  const rose = gate.applyAllowlist(reject(61), entry);
  assert.equal(rose.verdict, 'REJECT');
  assert.match(rose.detail, /rose above the accepted 60/);
  assert.equal(gate.applyAllowlist(reject(70), undefined).verdict, 'REJECT');
  const lower = gate.applyAllowlist({ dir: 'x', verdict: 'PASS', score: 10 }, entry);
  assert.equal(lower.verdict, 'PASS');
  assert.match(lower.detail, /can be removed/);
  assert.equal(gate.applyAllowlist({ dir: 'x', verdict: 'ERROR', detail: 'd' }, entry).verdict, 'ERROR');
});

test('allowlist: the committed file is valid and names real skills', () => {
  const r = gate.loadAllowlist(REPO_ROOT);
  assert.deepEqual(r.problems, []);
  const dirs = new Set(gate.allSkillDirs(REPO_ROOT));
  for (const dir of Object.keys(r.entries)) assert.ok(dirs.has(dir), `${dir} is not a skill`);
});
