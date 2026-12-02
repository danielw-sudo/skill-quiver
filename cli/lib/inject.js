'use strict';

const path = require('path');
const { runCommand } = require('./spawn.js');

function buildContext(skillContent, referenceContents) {
  let ctx = skillContent;
  if (referenceContents && referenceContents.length > 0) {
    for (const { name, content } of referenceContents) {
      ctx += `\n\n---\n\n# Reference: ${name}\n\n${content}`;
    }
  }
  return ctx;
}

function cliName(cli) {
  // win32.basename splits on both / and \ on every platform.
  return path.win32.basename(cli).toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
}

// The skill context always goes to the CLI's stdin; the user's own args are
// passed through unchanged. Skill text never touches a command line.
//   codex exec [args] [prompt]  stdin read as prompt, or appended as <stdin>
//   gemini [args] [prompt]      stdin prepended to the prompt
//   claude [args] -p [prompt]   stdin read as piped context (-p added if missing)
//   anything else               context written to stdin, args unchanged
function planInjection(cli, cliArgs) {
  const args = [...cliArgs];
  if (cliName(cli) === 'claude' && !args.includes('-p') && !args.includes('--print')) {
    args.push('-p');
  }
  return { command: cli, args };
}

function injectAndRun(cli, cliArgs, context) {
  const { command, args } = planInjection(cli, cliArgs);
  return runCommand(command, args, { input: context });
}

module.exports = { buildContext, planInjection, injectAndRun };
