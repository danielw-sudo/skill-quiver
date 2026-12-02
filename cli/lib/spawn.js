'use strict';

// Run a command without letting a shell interpret its arguments.
//
// On POSIX, and for .exe/.com on Windows, the command is spawned directly
// (no shell). Windows .cmd/.bat files (e.g. npm-installed `codex.cmd`,
// `gemini.cmd`) cannot be spawned without cmd.exe, so for those we build
// the cmd.exe command line ourselves with every argument quoted and every
// cmd metacharacter caret-escaped. The escaping follows cross-spawn
// (MIT, https://github.com/moxystudio/node-cross-spawn).
//
// Arguments are expected to be short (flags, a prompt). Large or untrusted
// text such as skill content must go through `input` (written to stdin),
// never through argv.

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const isWin = process.platform === 'win32';
const META_CHARS = /([()\][%!^"`<>&|;, *?])/g;

function escapeCommand(cmd) {
  return cmd.replace(META_CHARS, '^$1');
}

function escapeArgument(arg, doubleEscape) {
  let a = String(arg);
  // Double backslashes that precede a quote, then escape the quote.
  a = a.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"');
  // Double trailing backslashes so they don't escape the closing quote.
  a = a.replace(/(?=(\\+?)?)\1$/, '$1$1');
  a = `"${a}"`;
  a = a.replace(META_CHARS, '^$1');
  // Batch-file shims re-parse %* once more, so escape a second time.
  if (doubleEscape) a = a.replace(META_CHARS, '^$1');
  return a;
}

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

// Resolve a command name to a file path the way cmd.exe would (PATH x PATHEXT).
function resolveWindowsCommand(command, env = process.env) {
  const exts = (env.PATHEXT || '.COM;.EXE;.BAT;.CMD')
    .split(';').filter(Boolean).map(e => e.toLowerCase());
  const hasExt = exts.includes(path.extname(command).toLowerCase());
  const candidates = name => (hasExt ? [name] : []).concat(exts.map(e => name + e));

  if (/[\\/]/.test(command)) {
    return candidates(path.resolve(command)).find(isFile) || null;
  }
  const dirs = [process.cwd()].concat((env.PATH || env.Path || '').split(';').filter(Boolean));
  for (const dir of dirs) {
    const hit = candidates(path.join(dir, command)).find(isFile);
    if (hit) return hit;
  }
  return null;
}

// Returns { file, args, options } ready for child_process.spawn.
function buildSpawn(command, args, { env = process.env, platformIsWin = isWin } = {}) {
  if (!platformIsWin) return { file: command, args, options: {} };

  const resolved = resolveWindowsCommand(command, env);
  if (!resolved) {
    const err = new Error(`Command not found: ${command}`);
    err.code = 'ENOENT';
    throw err;
  }
  if (!/\.(cmd|bat)$/i.test(resolved)) {
    return { file: resolved, args, options: {} };
  }

  // cmd.exe cannot carry a newline inside an argument.
  const bad = args.find(a => /[\r\n]/.test(String(a)));
  if (bad !== undefined) {
    throw new Error(
      `Argument contains a line break, which ${path.basename(resolved)} (a batch file) cannot receive safely. ` +
      'Put multi-line text on one line or pipe it via stdin.'
    );
  }
  const line = [escapeCommand(resolved)]
    .concat(args.map(a => escapeArgument(a, true)))
    .join(' ');
  return {
    file: env.comspec || env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', `"${line}"`],
    options: { windowsVerbatimArguments: true },
  };
}

// Run a command; write `input` (if given) to its stdin. Resolves on exit 0.
function runCommand(command, args, { input, stdout = 'inherit', stderr = 'inherit', env = process.env } = {}) {
  return new Promise((resolve, reject) => {
    let spec;
    try {
      spec = buildSpawn(command, args, { env });
    } catch (err) {
      reject(err);
      return;
    }
    const child = spawn(spec.file, spec.args, {
      ...spec.options,
      env,
      stdio: [input === undefined ? 'inherit' : 'pipe', stdout, stderr],
    });
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code}`));
    });
    if (input !== undefined) {
      child.stdin.on('error', err => {
        // The child may exit before reading everything; that is its call.
        if (err.code !== 'EPIPE') reject(err);
      });
      child.stdin.end(input);
    }
  });
}

module.exports = { buildSpawn, runCommand, resolveWindowsCommand, escapeArgument, escapeCommand };
