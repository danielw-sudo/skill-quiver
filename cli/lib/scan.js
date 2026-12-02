'use strict';

// `quiver scan` — thin wrapper around NVIDIA SkillSpector (a Python tool).
// The authoritative scan runs in CI; this is for machines that have it.
//
// Only the one credential the scanner needs is passed on: ANTHROPIC_API_KEY
// from the environment, or that single key read from ~/.hermes/.env. The
// rest of that file is never loaded.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { runCommand } = require('./spawn.js');

const INSTALL_HINT = [
  'SkillSpector is not installed (needs Python 3.12 or 3.13). Either:',
  '  uv tool install --python 3.13 git+https://github.com/NVIDIA/skillspector.git',
  '  pipx install --python python3.13 git+https://github.com/NVIDIA/skillspector.git',
  'or run it in any sandbox or CI job with Python 3.12/3.13.',
].join('\n');

// Read a single KEY=value from a dotenv file without exporting anything else.
function readDotenvKey(file, key) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(raw);
    if (!m || m[1] !== key) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    return v || undefined;
  }
  return undefined;
}

async function scan(args, { env = process.env, home = os.homedir(), log = msg => process.stderr.write(msg + '\n') } = {}) {
  if (!args.length) throw new Error('Usage: quiver scan <skill-path> [skillspector flags...]');

  const childEnv = { ...env };
  const key = env.ANTHROPIC_API_KEY || readDotenvKey(path.join(home, '.hermes', '.env'), 'ANTHROPIC_API_KEY');
  let scanArgs = ['scan', ...args];
  if (key && !args.includes('--no-llm')) {
    childEnv.ANTHROPIC_API_KEY = key;
    childEnv.SKILLSPECTOR_PROVIDER = 'anthropic';
  } else if (!args.includes('--no-llm')) {
    log('[quiver scan] No ANTHROPIC_API_KEY — running static analysis only (--no-llm).');
    scanArgs = ['scan', '--no-llm', ...args];
  }
  try {
    await runCommand('skillspector', scanArgs, { env: childEnv });
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error(INSTALL_HINT);
    throw err;
  }
}

module.exports = { scan, readDotenvKey, INSTALL_HINT };
