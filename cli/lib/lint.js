'use strict';

// Frontmatter and index rules for SKILL.md files.
//
// Errors fail `quiver lint` unless the same skill + code pair is recorded in
// lint-baseline.json (legacy debt). Warnings never fail. Fixing a skill and
// running `quiver lint --update-baseline` shrinks the baseline.

const fs = require('fs');
const path = require('path');
const { scanSkills, buildIndex, readText } = require('./repo.js');

const TYPES = ['execution', 'reference', 'persona', 'setup'];
// Taxonomy from CLAUDE.md / system/format.
const CATEGORIES = [
  'plan', 'code', 'code/tools', 'test', 'ship',
  'design/core', 'design/verbs', 'design/quality',
  'prompt', 'ops', 'review', 'system', 'domain',
];
const MODELS = ['any', 'sonnet', 'opus'];
const REQUIRED = ['name', 'type', 'category', 'source', 'model', 'description'];
const BASELINE_FILE = 'lint-baseline.json';
const HEAVY_LINES = 250;
const PREFERRED_LINES = 200;

function str(v) {
  return typeof v === 'string' ? v : '';
}

// Returns [{ dir, code, level: 'error'|'warning', message }]
function checkSkills(scanned, { deprecatedModels = [] } = {}) {
  const issues = [];
  const add = (dir, level, code, message) => issues.push({ dir, level, code, message });
  const names = new Map();

  for (const s of scanned) {
    const { dir, fm, parts, lineCount, text } = s;
    const dirName = parts[parts.length - 2];

    if (!Object.keys(fm).length) {
      add(dir, 'error', 'no-frontmatter', 'no frontmatter block; the skill is left out of the index');
      continue;
    }
    for (const field of REQUIRED) {
      if (!str(fm[field]).trim()) add(dir, 'error', `missing-${field}`, `required field "${field}" is missing or empty`);
    }
    const name = str(fm.name);
    if (name) {
      if (name !== dirName) add(dir, 'error', 'name-mismatch', `name "${name}" does not match directory "${dirName}"`);
      if (!names.has(name)) names.set(name, []);
      names.get(name).push(dir);
    }
    if (str(fm.type) && !TYPES.includes(fm.type)) {
      add(dir, 'error', 'invalid-type', `type "${fm.type}" is not one of ${TYPES.join(', ')}`);
    }
    if (str(fm.category) && !CATEGORIES.includes(fm.category)) {
      add(dir, 'error', 'invalid-category', `category "${fm.category}" is not in the taxonomy`);
    }
    if (str(fm.model) && !MODELS.includes(fm.model)) {
      add(dir, 'error', 'invalid-model', `model "${fm.model}" is not one of ${MODELS.join(', ')}`);
    }
    if (fm.type === 'execution' && !str(fm.description).includes('TRIGGER')) {
      add(dir, 'error', 'missing-trigger', 'execution skill description has no "TRIGGER when:" clause');
    }
    for (const model of deprecatedModels) {
      if (text.includes(model)) add(dir, 'error', `deprecated-model:${model}`, `mentions deprecated model ${model}`);
    }
    if (lineCount > HEAVY_LINES) {
      add(dir, 'warning', 'heavy', `${lineCount} lines (heavy, over ${HEAVY_LINES})`);
    } else if (lineCount > PREFERRED_LINES) {
      add(dir, 'warning', 'long', `${lineCount} lines (over the preferred ${PREFERRED_LINES})`);
    }
  }

  for (const [name, dirs] of names) {
    if (dirs.length > 1) {
      for (const dir of dirs) add(dir, 'error', 'duplicate-name', `name "${name}" is also used by ${dirs.filter(d => d !== dir).join(', ')}`);
    }
  }

  // pairs_with should point at real skill ids.
  const ids = new Set(scanned.map(s => s.dir));
  for (const s of scanned) {
    const pairs = Array.isArray(s.fm.pairs_with) ? s.fm.pairs_with : [];
    for (const p of pairs) {
      if (p && !ids.has(p)) add(s.dir, 'warning', 'unknown-pair', `pairs_with "${p}" is not a skill id`);
    }
  }
  return issues;
}

function loadJson(file, fallback) {
  try {
    return JSON.parse(readText(file));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw new Error(`${path.basename(file)}: ${err.message}`);
  }
}

function baselineFrom(issues) {
  const out = {};
  for (const i of issues) {
    if (i.level !== 'error') continue;
    (out[i.dir] || (out[i.dir] = [])).push(i.code);
  }
  const sorted = {};
  for (const dir of Object.keys(out).sort()) sorted[dir] = [...new Set(out[dir])].sort();
  return sorted;
}

// Lint a quiver checkout. Returns { issues, failures, known, fixed, ... }.
function lint(root, { updateBaseline = false } = {}) {
  const baselineJson = loadJson(path.join(root, 'baseline.json'), {});
  const deprecatedModels = ((baselineJson.models || {}).deprecated) || [];
  const scanned = scanSkills(root);
  const issues = checkSkills(scanned, { deprecatedModels });

  const baselinePath = path.join(root, BASELINE_FILE);
  if (updateBaseline) {
    fs.writeFileSync(baselinePath, JSON.stringify(baselineFrom(issues), null, 2) + '\n');
  }
  const baseline = loadJson(baselinePath, {});
  const isKnown = i => (baseline[i.dir] || []).includes(i.code);

  const errors = issues.filter(i => i.level === 'error');
  const failures = errors.filter(i => !isKnown(i));
  const known = errors.filter(isKnown);
  const warnings = issues.filter(i => i.level === 'warning');

  // Baseline entries that no longer occur: the debt was paid, so shrink it.
  const current = new Set(errors.map(i => `${i.dir}\u0000${i.code}`));
  const fixed = [];
  for (const [dir, codes] of Object.entries(baseline)) {
    for (const code of codes) if (!current.has(`${dir}\u0000${code}`)) fixed.push({ dir, code });
  }

  const indexed = buildIndex(scanned).length;
  return { issues, failures, known, warnings, fixed, scanned: scanned.length, indexed, baselinePath };
}

module.exports = { lint, checkSkills, baselineFrom, TYPES, CATEGORIES, MODELS, REQUIRED, BASELINE_FILE };
