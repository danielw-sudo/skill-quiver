#!/usr/bin/env node
'use strict';

// CI security gate: run NVIDIA SkillSpector on skills and enforce the
// curation policy from CLAUDE.md:
//   score > 50   REJECT  (fails the job)
//   score 26–50  REVIEW  (warning; a human decides)
//   score <= 25  PASS
// A scanner error or missing report also fails the job.
//
// scan-allowlist.json records rejects a human has reviewed and accepted:
//   { "skills": { "<skill dir>": { "max_score": 76, "reason": "...", "reviewed_at": "YYYY-MM-DD" } } }
// A REJECT at or below max_score becomes ACCEPTED (passes, noted in the
// summary); a score above it fails again, so a riskier edit gets re-reviewed.
//
// Usage:
//   node .github/scripts/skill-scan.js --changed <file-with-changed-paths>
//   node .github/scripts/skill-scan.js --all
// Env:
//   SKILLSPECTOR_CMD   JSON array command prefix (default ["skillspector"])
//   ANTHROPIC_API_KEY  if set, LLM-assisted scan; otherwise --no-llm
//   GITHUB_STEP_SUMMARY  markdown summary target (set by Actions)
//   SCAN_OUT_DIR       report directory (default scan-reports)

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { EXCLUDE_DIRS, listSkillFiles } = require('../../cli/lib/repo.js');

const REJECT_ABOVE = 50; // SkillSpector's own RISK_THRESHOLD (scan_policy.py)
const REVIEW_ABOVE = 25;
const ALLOWLIST_FILE = 'scan-allowlist.json';
const ISO_DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

// Returns { entries, problems }. A malformed file is reported, never ignored.
function loadAllowlist(root) {
  const file = path.join(root, ALLOWLIST_FILE);
  if (!fs.existsSync(file)) return { entries: {}, problems: [] };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return { entries: {}, problems: [`${ALLOWLIST_FILE}: ${e.message}`] };
  }
  const entries = {};
  const problems = [];
  for (const [dir, e] of Object.entries((data && data.skills) || {})) {
    const ok = e && Number.isFinite(e.max_score) && e.max_score >= 0 && e.max_score <= 100
      && typeof e.reason === 'string' && e.reason.trim() !== ''
      && ISO_DATE.test(e.reviewed_at || '');
    if (ok) entries[dir] = e;
    else problems.push(`${ALLOWLIST_FILE}: entry "${dir}" needs max_score (0-100), reason and reviewed_at (YYYY-MM-DD)`);
  }
  return { entries, problems };
}

function applyAllowlist(result, entry) {
  if (!entry || result.verdict === 'ERROR') return result;
  if (result.verdict !== 'REJECT') {
    return { ...result, detail: `allowlisted (≤ ${entry.max_score}) but now scores ${result.score}; entry can be removed` };
  }
  if (result.score <= entry.max_score) {
    return { ...result, verdict: 'ACCEPTED', detail: `reviewed ${entry.reviewed_at}, accepted ≤ ${entry.max_score}: ${entry.reason}` };
  }
  return { ...result, detail: `score rose above the accepted ${entry.max_score} (reviewed ${entry.reviewed_at}); re-review` };
}

// Map changed file paths to the skill directories that contain them.
function skillDirsFor(root, files) {
  const dirs = new Set();
  for (const raw of files) {
    const file = raw.trim().replace(/\\/g, '/');
    if (!file) continue;
    const parts = file.split('/');
    if (parts.some(p => EXCLUDE_DIRS.has(p))) continue;
    for (let i = parts.length - 1; i >= 1; i--) {
      const dir = parts.slice(0, i).join('/');
      if (fs.existsSync(path.join(root, dir, 'SKILL.md'))) {
        dirs.add(dir);
        break;
      }
    }
  }
  return [...dirs].sort();
}

function allSkillDirs(root) {
  return listSkillFiles(root).map(parts => parts.slice(0, -1).join('/'));
}

function classify(score) {
  if (score > REJECT_ABOVE) return 'REJECT';
  if (score > REVIEW_ABOVE) return 'REVIEW';
  return 'PASS';
}

function scanOne(root, dir, { cmd, outDir, llm }) {
  const out = path.join(outDir, dir.replace(/\//g, '__') + '.json');
  const args = [...cmd.slice(1), 'scan', path.join(root, dir), '--format', 'json', '--output', out];
  if (!llm) args.push('--no-llm');
  const proc = spawnSync(cmd[0], args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  const base = { dir, exit: proc.status, report: out };
  if (proc.error) return { ...base, verdict: 'ERROR', detail: proc.error.message };
  let report;
  try {
    report = JSON.parse(fs.readFileSync(out, 'utf8'));
  } catch (e) {
    const tail = (proc.stderr || '').trim().split('\n').slice(-3).join(' ');
    return { ...base, verdict: 'ERROR', detail: `no JSON report (exit ${proc.status}) ${tail}`.trim() };
  }
  if (report.execution_successful === false || proc.status === 2) {
    return { ...base, verdict: 'ERROR', detail: `scan did not complete (exit ${proc.status})` };
  }
  const ra = report.risk_assessment || {};
  const score = Number(ra.score ?? report.risk_score);
  if (!Number.isFinite(score)) return { ...base, verdict: 'ERROR', detail: 'report has no risk score' };
  const findings = Array.isArray(report.issues) ? report.issues.length : undefined;
  return { ...base, verdict: classify(score), score, severity: ra.severity, findings };
}

function summarize(results, { llm }) {
  const icon = { PASS: '✅', REVIEW: '⚠️', REJECT: '❌', ERROR: '💥', ACCEPTED: '☑️' };
  const lines = [
    '## Skill security scan (SkillSpector)',
    '',
    `Mode: ${llm ? 'static + LLM' : 'static only (--no-llm)'} · ${results.length} skill(s) · reject > ${REJECT_ABOVE}, review > ${REVIEW_ABOVE}`,
    '',
    '| Skill | Verdict | Score | Severity | Findings | Note |',
    '|---|---|---|---|---|---|',
  ];
  const order = { ERROR: 0, REJECT: 1, REVIEW: 2, ACCEPTED: 3, PASS: 4 };
  for (const r of [...results].sort((a, b) => order[a.verdict] - order[b.verdict] || (b.score || 0) - (a.score || 0))) {
    lines.push(`| \`${r.dir}\` | ${icon[r.verdict]} ${r.verdict} | ${r.score ?? '–'} | ${r.severity ?? '–'} | ${r.findings ?? '–'} | ${(r.detail || '').replace(/\|/g, '\\|')} |`);
  }
  return lines.join('\n') + '\n';
}

function main(argv) {
  const root = path.resolve(__dirname, '..', '..');
  let dirs;
  if (argv[0] === '--all') {
    dirs = allSkillDirs(root);
  } else if (argv[0] === '--changed' && argv[1]) {
    dirs = skillDirsFor(root, fs.readFileSync(argv[1], 'utf8').split('\n'));
  } else {
    console.error('Usage: skill-scan.js --all | --changed <file-list>');
    return 2;
  }
  if (!dirs.length) {
    console.log('No skills changed — nothing to scan.');
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Skill security scan\n\nNo skills changed.\n');
    return 0;
  }

  const cmd = process.env.SKILLSPECTOR_CMD ? JSON.parse(process.env.SKILLSPECTOR_CMD) : ['skillspector'];
  const outDir = path.resolve(process.env.SCAN_OUT_DIR || 'scan-reports');
  fs.mkdirSync(outDir, { recursive: true });
  const llm = !!process.env.ANTHROPIC_API_KEY;
  const allow = loadAllowlist(root);
  for (const p of allow.problems) console.log(`::error file=${ALLOWLIST_FILE}::${p}`);
  if (argv[0] === '--all') {
    for (const dir of Object.keys(allow.entries)) {
      if (!dirs.includes(dir)) console.log(`::warning file=${ALLOWLIST_FILE}::entry "${dir}" matches no skill; remove it`);
    }
  }

  const results = [];
  for (const dir of dirs) {
    const r = applyAllowlist(scanOne(root, dir, { cmd, outDir, llm }), allow.entries[dir]);
    results.push(r);
    console.log(`${r.verdict.padEnd(6)} ${String(r.score ?? '-').padStart(3)}  ${dir}${r.detail ? '  ' + r.detail : ''}`);
    const file = `${dir}/SKILL.md`;
    if (r.verdict === 'REJECT') console.log(`::error file=${file}::SkillSpector risk score ${r.score} > ${REJECT_ABOVE} — reject`);
    if (r.verdict === 'REVIEW') console.log(`::warning file=${file}::SkillSpector risk score ${r.score} (26–50) — needs human review`);
    if (r.verdict === 'ERROR') console.log(`::error file=${file}::SkillSpector scan failed: ${r.detail}`);
    if (r.verdict === 'ACCEPTED') console.log(`::notice file=${file}::score ${r.score} accepted via ${ALLOWLIST_FILE}`);
  }

  const md = summarize(results, { llm });
  fs.writeFileSync(path.join(outDir, 'summary.md'), md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);

  const failed = results.filter(r => r.verdict === 'REJECT' || r.verdict === 'ERROR');
  const count = v => results.filter(r => r.verdict === v).length;
  console.log(`\n${results.length} scanned: ${failed.length} failing, ${count('REVIEW')} for review, ${count('ACCEPTED')} accepted via allowlist.`);
  return failed.length || allow.problems.length ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { skillDirsFor, allSkillDirs, classify, scanOne, summarize, main, loadAllowlist, applyAllowlist };
