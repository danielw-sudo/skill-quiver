'use strict';

// Resolve and load skills from a local quiver checkout (for `--local` use).

const fs = require('fs');
const path = require('path');
const { readText } = require('./repo.js');
const { resolveSkill } = require('./search.js');
const { isSafeRelDir } = require('./safe.js');

// Vault skills match only by exact directory name, so a loose name can never
// silently pick a private skill. Public skills match like the remote CLI:
// exact name/id, else a unique substring.
function resolveLocal(root, name, { includeVault = true } = {}) {
  if (includeVault) {
    const vaultFile = path.join(root, 'vault', name, 'SKILL.md');
    if (/^[A-Za-z0-9._-]+$/.test(name) && !/^\.+$/.test(name) && fs.existsSync(vaultFile)) {
      return { id: `vault/${name}`, name, file: vaultFile, vault: true };
    }
  }
  let skills;
  try {
    skills = JSON.parse(readText(path.join(root, 'skills.json')));
  } catch (err) {
    throw new Error(`Cannot read ${path.join(root, 'skills.json')}: ${err.message}. Run "quiver build" first.`);
  }
  const result = resolveSkill(skills, name);
  if (result.ambiguous) {
    throw new Error(`Ambiguous — matches: ${result.matches.map(s => s.id).join(', ')}`);
  }
  if (!result.match) throw new Error(`Skill "${name}" not found in vault/ (exact name) or skills.json.`);
  const skill = result.match;
  if (!isSafeRelDir(skill.path)) throw new Error(`Refusing unsafe skill path in index: ${skill.path}`);
  return { id: skill.id, name: skill.name, file: path.join(root, skill.path, 'SKILL.md'), vault: false };
}

// SKILL.md plus reference/*.md, in name order.
function loadLocal(match) {
  const content = readText(match.file);
  const refDir = path.join(path.dirname(match.file), 'reference');
  const refs = [];
  if (fs.existsSync(refDir)) {
    for (const f of fs.readdirSync(refDir).filter(f => f.endsWith('.md')).sort()) {
      const full = path.join(refDir, f);
      if (fs.statSync(full).isFile()) refs.push({ name: f, content: readText(full) });
    }
  }
  return { content, refs };
}

module.exports = { resolveLocal, loadLocal };
