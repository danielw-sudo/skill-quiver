'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseFrontmatter, splitlines } = require('../lib/frontmatter.js');
const repo = require('../lib/repo.js');
const { lint } = require('../lib/lint.js');
const vault = require('../lib/vault.js');
const local = require('../lib/local.js');
const { isSafeSegment, isSafeRelDir, assertSafeSkill } = require('../lib/safe.js');
const { readDotenvKey } = require('../lib/scan.js');
const { takeOptions } = require('../lib/commands.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

const GOOD = `---
name: good-skill
type: execution
category: test
source: original
model: any
description: >-
  Does a thing. TRIGGER when: user asks
  for the thing.
pairs_with: [test/other-skill]
reviewed_at: 2026-06-04
---

# good-skill
`;

const OTHER = `---
name: other-skill
type: reference
category: test
source: original
model: any
description: "Reference notes."
pairs_with:
  - test/good-skill
---
body
`;

function makeRoot(extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'quiver-root-'));
  const files = {
    'baseline.json': JSON.stringify({ models: { deprecated: ['claude-3-opus'] } }),
    'skills.json': '[]',
    '.gitignore': 'vault/\n',
    'test/good-skill/SKILL.md': GOOD,
    'test/good-skill/reference/notes.md': 'ref notes',
    'test/other-skill/SKILL.md': OTHER,
    'workbench/wip/SKILL.md': GOOD.replace('good-skill', 'wip'),
    ...extra,
  };
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return root;
}

// ── frontmatter ─────────────────────────────────────────────────────────

test('frontmatter: scalars, quotes, folded text, inline and block lists', () => {
  assert.deepEqual(parseFrontmatter(GOOD), {
    name: 'good-skill', type: 'execution', category: 'test', source: 'original', model: 'any',
    description: 'Does a thing. TRIGGER when: user asks for the thing.',
    pairs_with: ['test/other-skill'], reviewed_at: '2026-06-04',
  });
  const o = parseFrontmatter(OTHER);
  assert.equal(o.description, 'Reference notes.');
  assert.deepEqual(o.pairs_with, ['test/good-skill']);
  assert.deepEqual(parseFrontmatter('# no frontmatter'), {});
  assert.deepEqual(parseFrontmatter('---\nname: x\n(no closing fence)'), {});
});

test('splitlines matches Python semantics', () => {
  assert.deepEqual(splitlines(''), []);
  assert.deepEqual(splitlines('a\r\nb\n'), ['a', 'b']);
  assert.deepEqual(splitlines('a\n\nb'), ['a', '', 'b']);
});

// ── build ───────────────────────────────────────────────────────────────

test('build: indexes skills, skips excluded dirs, uses forward slashes, --check detects drift', () => {
  const root = makeRoot();
  const first = repo.build(root, { check: true });
  assert.deepEqual(first.stale, ['skills.json', 'MANIFEST.md']);
  assert.equal(fs.readFileSync(path.join(root, 'skills.json'), 'utf8'), '[]', '--check must not write');

  const res = repo.build(root);
  assert.deepEqual(res.skills.map(s => s.id), ['test/good-skill', 'test/other-skill']);
  const s = res.skills[0];
  assert.equal(s.path, 'test/good-skill/');
  assert.equal(s.weight, 'light');
  assert.match(s.install, /^cp \$QUIVER_PATH\/test\/good-skill\/SKILL\.md /);
  assert.deepEqual(repo.build(root, { check: true }).stale, []);

  // CRLF working copies (git autocrlf) must not count as drift.
  const sj = path.join(root, 'skills.json');
  fs.writeFileSync(sj, fs.readFileSync(sj, 'utf8').replace(/\n/g, '\r\n'));
  assert.deepEqual(repo.build(root, { check: true }).stale, []);
});

test('build: the real repository index is up to date', () => {
  assert.deepEqual(repo.build(REPO_ROOT, { check: true }).stale, []);
});

// ── lint ────────────────────────────────────────────────────────────────

test('lint: clean fixture has no errors', () => {
  const r = lint(makeRoot());
  assert.deepEqual(r.failures, []);
});

test('lint: catches each rule', () => {
  const root = makeRoot({
    'test/bad-one/SKILL.md': '---\nname: Bad One\ntype: workflow\ncategory: devops\nmodel: gpt\ndescription: x uses claude-3-opus\n---\n',
    'test/no-fm/SKILL.md': '# nothing here',
    'test/exec-no-trigger/SKILL.md': GOOD.replace('good-skill', 'exec-no-trigger').replace('TRIGGER when', 'when'),
    'code/good-skill/SKILL.md': GOOD,
  });
  const codes = lint(root).failures.map(i => `${i.dir} ${i.code}`);
  for (const expected of [
    'test/bad-one name-mismatch', 'test/bad-one invalid-type', 'test/bad-one invalid-category',
    'test/bad-one invalid-model', 'test/bad-one missing-source', 'test/bad-one deprecated-model:claude-3-opus',
    'test/no-fm no-frontmatter', 'test/exec-no-trigger missing-trigger',
    'code/good-skill duplicate-name', 'test/good-skill duplicate-name',
  ]) {
    assert.ok(codes.includes(expected), `expected ${expected}; got:\n${codes.join('\n')}`);
  }
});

test('lint: baseline turns legacy errors into known, new ones still fail, fixes are reported', () => {
  const root = makeRoot({ 'test/legacy/SKILL.md': '---\nname: legacy\n---\n' });
  const before = lint(root, { updateBaseline: true });
  assert.equal(before.failures.length, 0);
  assert.ok(before.known.length > 0);

  fs.mkdirSync(path.join(root, 'test/newbad'), { recursive: true });
  fs.writeFileSync(path.join(root, 'test/newbad/SKILL.md'), '---\nname: newbad\n---\n');
  assert.ok(lint(root).failures.every(i => i.dir === 'test/newbad'));
  assert.ok(lint(root).failures.length > 0);

  fs.writeFileSync(path.join(root, 'test/legacy/SKILL.md'), GOOD.replace('good-skill', 'legacy'));
  assert.ok(lint(root).fixed.some(f => f.dir === 'test/legacy'));
});

test('lint: the real repository has no new errors', () => {
  const r = lint(REPO_ROOT);
  assert.deepEqual(r.failures.map(i => `${i.dir} ${i.code}`), []);
});

// ── safety of index-provided names and paths ────────────────────────────

test('safe: rejects traversal and separators, accepts real index entries', () => {
  for (const bad of ['..', '.', 'a/b', 'a\\b', 'C:x', '', ' x', 'x\n']) assert.equal(isSafeSegment(bad), false, bad);
  for (const good of ['tdd-workflow', 'Code Reviewer', 'notes.md']) assert.equal(isSafeSegment(good), true, good);
  for (const bad of ['../x/', '/abs/', 'a/../b/', 'a/b', 'a\\b/']) assert.equal(isSafeRelDir(bad), false, bad);
  assert.equal(isSafeRelDir('code/patterns/api/'), true);
  assert.throws(() => assertSafeSkill({ name: '../../evil', path: 'x/' }), /unsafe name/);
  const index = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'skills.json'), 'utf8'));
  for (const s of index) assertSafeSkill(s);
});

// ── vault + local resolution ────────────────────────────────────────────

test('vault: create, list, clone; local resolve prefers vault only on exact name', () => {
  const root = makeRoot();
  repo.build(root);
  const quiet = () => {};
  vault.init(root, quiet);
  vault.create(root, 'my-good', { log: quiet, now: new Date('2026-12-01T00:00:00Z') });
  assert.throws(() => vault.create(root, 'Bad Name', { log: quiet }), /kebab-case/);
  assert.throws(() => vault.create(root, 'my-good', { log: quiet }), /already exists/);

  const cloned = vault.clone(root, 'good-skill', 'good-fork', { log: quiet });
  const fm = parseFrontmatter(fs.readFileSync(cloned, 'utf8'));
  assert.equal(fm.name, 'good-fork');
  assert.equal(fm.category, 'vault');
  assert.ok(fs.existsSync(path.join(root, 'vault/good-fork/reference/notes.md')));

  assert.deepEqual(vault.list(root).map(s => s.name), ['good-fork', 'my-good']);

  // "good" is a substring of vault/my-good and vault/good-fork, but vault
  // needs an exact name, so it resolves to the public skill.
  assert.equal(local.resolveLocal(root, 'good').id, 'test/good-skill');
  assert.equal(local.resolveLocal(root, 'my-good').vault, true);
  // Traversal-looking names never reach the filesystem as a vault path.
  assert.throws(() => local.resolveLocal(root, '../test'), /not found/);
  const loaded = local.loadLocal(local.resolveLocal(root, 'good-skill'));
  assert.deepEqual(loaded.refs.map(r => r.name), ['notes.md']);
});

test('vault: init warns when vault/ is not gitignored', () => {
  const root = makeRoot({ '.gitignore': 'node_modules/\n' });
  const out = [];
  vault.init(root, m => out.push(m));
  assert.ok(out.some(m => /not in \.gitignore/.test(m)));
});

// ── scan credential handling ────────────────────────────────────────────

test('scan: reads only the requested key from a dotenv file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiver-env-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, 'OTHER_SECRET=nope\nexport ANTHROPIC_API_KEY="abc123" \n# c\n');
  assert.equal(readDotenvKey(file, 'ANTHROPIC_API_KEY'), 'abc123');
  assert.equal(readDotenvKey(file, 'MISSING'), undefined);
  assert.equal(readDotenvKey(path.join(dir, 'nope.env'), 'ANTHROPIC_API_KEY'), undefined);
});

// ── option parsing ──────────────────────────────────────────────────────

test('takeOptions: leadingOnly leaves the child command args untouched', () => {
  const r = takeOptions(['--local', 'tdd', 'codex', '--root', 'x'], { '--local': 'bool', '--root': 'value' }, { leadingOnly: true });
  assert.deepEqual(r.opts, { '--local': true });
  assert.deepEqual(r.rest, ['tdd', 'codex', '--root', 'x']);
  const t = takeOptions(['name', '--target', 'dir'], { '--target': 'value' });
  assert.deepEqual(t, { opts: { '--target': 'dir' }, rest: ['name'] });
});
