'use strict';

// Local quiver checkout: locate it, scan SKILL.md files, build the index.
// Port of sync-manifest.sh; output is byte-identical to the Python version.

const fs = require('fs');
const path = require('path');
const { parseFrontmatter, splitlines } = require('./frontmatter.js');

const EXCLUDE_DIRS = new Set([
  'resources', 'workbench', 'vault', '_sources', '_archived',
  '.git', 'web', 'node_modules', '.claude',
]);

function isQuiverRoot(dir) {
  return fs.existsSync(path.join(dir, 'baseline.json')) && fs.existsSync(path.join(dir, 'skills.json'));
}

// --root flag > $QUIVER_PATH > nearest ancestor of cwd > the checkout this CLI lives in.
function findRoot({ root, env = process.env, cwd = process.cwd() } = {}) {
  if (root) return path.resolve(root);
  if (env.QUIVER_PATH) return path.resolve(env.QUIVER_PATH);
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (isQuiverRoot(dir)) return dir;
    if (path.dirname(dir) === dir) break;
  }
  const own = path.resolve(__dirname, '..', '..');
  if (isQuiverRoot(own)) return own;
  throw new Error('Not inside a skill-quiver checkout. Use --root <dir> or set QUIVER_PATH.');
}

// Read text the way Python's read_text does: UTF-8, universal newlines.
function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
}

// Compare path parts like Python's PurePosixPath ordering.
function compareParts(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return a.length - b.length;
}

// All indexable SKILL.md files as arrays of path parts relative to root.
function listSkillFiles(root) {
  const found = [];
  const walk = (dir, parts) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (EXCLUDE_DIRS.has(ent.name)) continue;
      if (ent.isDirectory()) walk(path.join(dir, ent.name), parts.concat(ent.name));
      else if (ent.name === 'SKILL.md' && ent.isFile() && parts.length >= 1) found.push(parts.concat(ent.name));
    }
  };
  walk(root, []);
  return found.sort(compareParts);
}

function weight(lineCount) {
  if (lineCount < 100) return 'light';
  if (lineCount < 250) return 'standard';
  return 'heavy';
}

// Every SKILL.md with its parsed frontmatter, including ones the index skips.
function scanSkills(root) {
  return listSkillFiles(root).map(parts => {
    const text = readText(path.join(root, ...parts));
    return {
      parts,
      dir: parts.slice(0, -1).join('/'),
      text,
      lineCount: splitlines(text).length,
      fm: parseFrontmatter(text),
    };
  });
}

function toEntry({ parts, dir, lineCount, fm }) {
  const dirName = parts[parts.length - 2];
  const name = 'name' in fm ? fm.name : dirName;
  const relDir = dir + '/';
  const desc = fm.description === undefined ? '' : fm.description;
  return {
    id: dir,
    name,
    type: 'type' in fm ? fm.type : 'reference',
    category: 'category' in fm ? fm.category : (parts.length > 2 ? parts.slice(0, -2).join('/') : parts[0]),
    description: (Array.isArray(desc) ? desc.join(' ') : desc).replace(/\n/g, ' ').trim(),
    weight: weight(lineCount),
    pairs_with: 'pairs_with' in fm ? fm.pairs_with : [],
    proven_on: 'proven_on' in fm ? fm.proven_on : [],
    reviewed_at: fm.reviewed_at || null,
    model_tested: fm.model_tested || null,
    path: relDir,
    install: `cp $QUIVER_PATH/${relDir}SKILL.md .claude/skills/${name}/SKILL.md`,
  };
}

function buildIndex(scanned) {
  return scanned.filter(s => s.fm.name).map(toEntry);
}

// Python json.dumps(indent=2, ensure_ascii=False) and JSON.stringify agree
// for the value types used here (strings, arrays, null).
function renderIndex(skills) {
  return JSON.stringify(skills, null, 2);
}

function renderManifest(skills) {
  const byCat = new Map();
  for (const s of skills) {
    if (!byCat.has(s.category)) byCat.set(s.category, []);
    byCat.get(s.category).push(s);
  }
  const lines = [
    '# Skill Manifest\n',
    'Machine-readable index of all skills. Use for routing, search, and install decisions.\n',
    '**Type legend:** `execution` = autonomous procedure | `reference` = knowledge base | `persona` = role identity | `setup` = one-time config\n',
    '**Weight:** `light` (<100 lines) | `standard` (100-250) | `heavy` (250+)\n',
  ];
  for (const cat of [...byCat.keys()].sort()) {
    lines.push(`\n## ${cat}/\n`);
    lines.push('| Name | Type | Weight | Path | Description |');
    lines.push('|------|------|--------|------|-------------|');
    const rows = [...byCat.get(cat)].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const s of rows) {
      const chars = Array.from(s.description);
      const desc = chars.slice(0, 80).join('') + (chars.length > 80 ? '…' : '');
      lines.push(`| ${s.name} | ${s.type} | ${s.weight} | ${s.path} | ${desc} |`);
    }
  }
  return lines.join('\n') + '\n';
}

// Build skills.json + MANIFEST.md. With check: true, write nothing and
// report which files are out of date.
function build(root, { check = false } = {}) {
  const skills = buildIndex(scanSkills(root));
  const outputs = [
    ['skills.json', renderIndex(skills)],
    ['MANIFEST.md', renderManifest(skills)],
  ];
  const stale = [];
  for (const [file, content] of outputs) {
    const target = path.join(root, file);
    const current = fs.existsSync(target) ? readText(target) : null;
    if (current === content) continue;
    stale.push(file);
    if (!check) fs.writeFileSync(target, content);
  }
  return { skills, stale, categories: new Set(skills.map(s => s.category)).size };
}

module.exports = {
  EXCLUDE_DIRS, findRoot, readText, listSkillFiles, scanSkills,
  buildIndex, renderIndex, renderManifest, build, weight,
};
