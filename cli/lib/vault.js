'use strict';

// Private skill vault (<root>/vault/, gitignored). Port of bin/quiver-vault.

const fs = require('fs');
const path = require('path');
const { parseFrontmatter } = require('./frontmatter.js');
const { readText } = require('./repo.js');
const { resolveLocal } = require('./local.js');

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function vaultDir(root) {
  return path.join(root, 'vault');
}

function ensureVault(root, log) {
  const dir = vaultDir(root);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    log(`Created vault directory at ${dir}`);
  }
  return dir;
}

function requireKebab(name, label) {
  if (!KEBAB.test(name)) throw new Error(`${label} "${name}" must be kebab-case (lowercase letters, digits, hyphens).`);
}

function init(root, log = console.log) {
  ensureVault(root, log);
  const gi = path.join(root, '.gitignore');
  const ignored = fs.existsSync(gi) && readText(gi).split('\n').some(l => /^\/?vault\/?$/.test(l.trim()));
  if (!ignored) log('Warning: vault/ is not in .gitignore — private skills could be committed.');
  log('Vault initialization complete.');
}

function template(name, date) {
  return `---
name: ${name}
type: execution
category: vault
source: original
model: any
description: >-
  A custom vault skill. TRIGGER when: user asks to...
reviewed_at: ${date}
---

# ${name}

Describe how this skill works.

## Triggers

- TRIGGER when: user says "run ${name}"

## Execution Steps

1. First step
2. Second step
`;
}

function create(root, name, { log = console.log, now = new Date() } = {}) {
  requireKebab(name, 'Skill name');
  const dir = path.join(ensureVault(root, log), name);
  if (fs.existsSync(dir)) throw new Error(`Vault skill directory "${name}" already exists.`);
  fs.mkdirSync(dir);
  const date = now.toISOString().slice(0, 10);
  const file = path.join(dir, 'SKILL.md');
  fs.writeFileSync(file, template(name, date));
  log(`Created new vault skill "${name}" at ${file}`);
  return file;
}

// Rewrite name/category inside the first frontmatter block only.
function retag(text, newName) {
  const lines = text.split('\n');
  let fences = 0;
  return lines.map(line => {
    if (line.startsWith('---')) {
      fences++;
      return line;
    }
    if (fences === 1) {
      if (line.startsWith('name:')) return `name: ${newName}`;
      if (line.startsWith('category:')) return 'category: vault';
    }
    return line;
  }).join('\n');
}

function clone(root, publicName, newName, { log = console.log } = {}) {
  requireKebab(newName, 'New name');
  const target = path.join(ensureVault(root, log), newName);
  if (fs.existsSync(target)) throw new Error(`Target vault directory "${newName}" already exists.`);
  const match = resolveLocal(root, publicName, { includeVault: false });
  const source = path.dirname(match.file);
  fs.cpSync(source, target, { recursive: true });
  const file = path.join(target, 'SKILL.md');
  fs.writeFileSync(file, retag(readText(file), newName));
  log(`Cloned public skill "${match.id}" into vault as "${newName}"`);
  return file;
}

function list(root) {
  const dir = vaultDir(root);
  if (!fs.existsSync(dir)) return null;
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const file = path.join(dir, ent.name, 'SKILL.md');
    if (!ent.isDirectory() || !fs.existsSync(file)) continue;
    const fm = parseFrontmatter(readText(file));
    out.push({
      name: ent.name,
      type: typeof fm.type === 'string' && fm.type ? fm.type : 'reference',
      path: `vault/${ent.name}/`,
      description: typeof fm.description === 'string' ? fm.description : '',
    });
  }
  return out;
}

module.exports = { init, create, clone, list, retag, KEBAB };
