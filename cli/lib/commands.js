'use strict';

const fs = require('fs');
const path = require('path');
const cache = require('./cache.js');
const fetch = require('./fetch.js');
const search = require('./search.js');
const fmt = require('./format.js');
const inject = require('./inject.js');
const repo = require('./repo.js');
const { lint, BASELINE_FILE } = require('./lint.js');
const vault = require('./vault.js');
const local = require('./local.js');
const { scan } = require('./scan.js');
const { assertSafeSkill, assertSafeFilename } = require('./safe.js');

const err = msg => process.stderr.write(msg + '\n');

// Pull leading/anywhere options out of args. `spec` maps flag -> 'bool' | 'value'.
function takeOptions(args, spec, { leadingOnly = false } = {}) {
  const opts = {};
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (spec[a] && !(leadingOnly && rest.length)) {
      if (spec[a] === 'value') {
        if (i + 1 >= args.length) throw new Error(`${a} needs a value`);
        opts[a] = args[++i];
      } else {
        opts[a] = true;
      }
    } else {
      if (leadingOnly) return { opts, rest: rest.concat(args.slice(i)) };
      rest.push(a);
    }
  }
  return { opts, rest };
}

async function loadIndex() {
  let index = cache.readIndex();
  if (!index) {
    err('First run — syncing skill index...');
    index = await fetch.fetchIndex();
    cache.writeIndex(index);
  }
  return index;
}

async function loadSkillContent(skill) {
  let content = cache.readSkill(skill.name);
  if (!content) {
    content = await fetch.fetchSkill(skill);
    cache.writeSkill(skill.name, content);
  }
  return content;
}

function requireMatch(skills, name) {
  const result = search.resolveSkill(skills, name);
  if (result.ambiguous) {
    const list = result.matches.map(s => `  ${fmt.cyan(s.name)}  ${fmt.dim(s.category)}`).join('\n');
    throw new Error(`Ambiguous — multiple matches:\n${list}\nBe more specific.`);
  }
  if (!result.match) {
    throw new Error(`Skill "${name}" not found. Try: quiver search ${name}`);
  }
  return assertSafeSkill(result.match);
}

async function loadReferences(skill) {
  const refs = [];
  for (const f of await fetch.listReferenceFiles(skill)) {
    assertSafeFilename(f);
    let rc = cache.readReference(skill.name, f);
    if (!rc) {
      rc = await fetch.fetchReference(skill, f);
      cache.writeReference(skill.name, f, rc);
    }
    refs.push({ name: f, content: rc });
  }
  return refs;
}

// ── Remote (installed-package) commands ────────────────────────────────

async function cmdList() {
  const skills = await loadIndex();
  const grouped = {};
  for (const s of skills) {
    (grouped[s.category] || (grouped[s.category] = [])).push(s);
  }
  const cats = Object.keys(grouped).sort();
  for (const cat of cats) {
    process.stdout.write(`\n${fmt.bold(fmt.cyan(cat + '/'))}\n`);
    const rows = grouped[cat].map(s => [
      s.name, s.type, s.weight, s.description || ''
    ]);
    process.stdout.write(fmt.table(['Name', 'Type', 'Weight', 'Description'], rows) + '\n');
  }
  process.stdout.write(`\n${fmt.dim(`${skills.length} skills across ${cats.length} categories`)}\n`);
}

async function cmdSearch(args) {
  if (!args.length) throw new Error('Usage: quiver search <keyword>');
  const skills = await loadIndex();
  const results = search.fuzzyMatch(skills, args.join(' '));
  if (!results.length) {
    process.stdout.write(`No skills found matching "${args.join(' ')}"\n`);
    return;
  }
  const rows = results.map(s => [s.name, s.category, s.weight, s.description || '']);
  process.stdout.write(fmt.table(['Name', 'Category', 'Weight', 'Description'], rows) + '\n');
  process.stdout.write(fmt.dim(`${results.length} result${results.length > 1 ? 's' : ''}`) + '\n');
}

async function cmdDraw(args) {
  if (!args.length) throw new Error('Usage: quiver draw <name>');
  const skills = await loadIndex();
  const skill = requireMatch(skills, args[0]);
  const content = await loadSkillContent(skill);
  process.stdout.write(content);
}

async function cmdInstall(args) {
  const { opts, rest } = takeOptions(args, { '--target': 'value' });
  if (!rest.length) throw new Error('Usage: quiver install <name> [--target <dir>]');
  const skills = await loadIndex();
  const skill = requireMatch(skills, rest[0]);
  const target = opts['--target'] || '.claude/skills';

  const destDir = path.join(target, skill.name);
  fs.mkdirSync(destDir, { recursive: true });
  const content = await loadSkillContent(skill);
  fs.writeFileSync(path.join(destDir, 'SKILL.md'), content);
  err(`${fmt.green('Installed')} ${skill.name} → ${destDir}/SKILL.md`);

  const refs = await loadReferences(skill);
  if (refs.length) {
    const refDir = path.join(destDir, 'reference');
    fs.mkdirSync(refDir, { recursive: true });
    for (const r of refs) fs.writeFileSync(path.join(refDir, r.name), r.content);
    err(fmt.dim(`  + ${refs.length} reference file(s)`));
  }
}

async function cmdInfo(args) {
  if (!args.length) throw new Error('Usage: quiver info <name>');
  const skills = await loadIndex();
  const skill = requireMatch(skills, args[0]);
  const fields = [
    ['Name', fmt.bold(skill.name)],
    ['ID', skill.id],
    ['Type', skill.type],
    ['Category', skill.category],
    ['Weight', skill.weight],
    ['Description', skill.description || ''],
    ['Pairs with', (skill.pairs_with || []).join(', ') || fmt.dim('none')],
    ['Reviewed', skill.reviewed_at || fmt.dim('not yet')],
    ['Model tested', skill.model_tested || fmt.dim('unknown')],
    ['Path', skill.path],
  ];
  const maxLabel = Math.max(...fields.map(f => f[0].length));
  for (const [label, val] of fields) {
    process.stdout.write(`  ${fmt.cyan(fmt.padRight(label, maxLabel + 1))} ${val}\n`);
  }
}

async function cmdSync() {
  err('Fetching latest skill index...');
  const skills = await fetch.fetchIndex();
  const prev = cache.readIndex();
  cache.writeIndex(skills);
  cache.clearSkills();
  const cats = new Set(skills.map(s => s.category));
  let msg = `Synced: ${skills.length} skills (${cats.size} categories); cached skill files cleared`;
  if (prev) {
    const diff = skills.length - prev.length;
    if (diff > 0) msg += ` — ${diff} new`;
    else if (diff < 0) msg += ` — ${Math.abs(diff)} removed`;
  }
  err(fmt.green(msg));
}

async function cmdInject(args) {
  const { opts, rest } = takeOptions(args, { '--local': 'bool', '--root': 'value' }, { leadingOnly: true });
  if (rest.length < 2) throw new Error('Usage: quiver inject [--local [--root <dir>]] <skill> <command> [args...]');
  const [name, cli, ...cliArgs] = rest;

  let content;
  let refs;
  if (opts['--local'] || opts['--root']) {
    const root = repo.findRoot({ root: opts['--root'] });
    const match = local.resolveLocal(root, name);
    if (match.vault) err(fmt.dim(`Using private vault skill ${match.id}`));
    ({ content, refs } = local.loadLocal(match));
  } else {
    const skill = requireMatch(await loadIndex(), name);
    content = await loadSkillContent(skill);
    refs = await loadReferences(skill);
  }
  await inject.injectAndRun(cli, cliArgs, inject.buildContext(content, refs));
}

// ── Maintainer commands (run inside a quiver checkout) ─────────────────

function rootFrom(args, spec = {}) {
  const { opts, rest } = takeOptions(args, { '--root': 'value', ...spec });
  return { root: repo.findRoot({ root: opts['--root'] }), opts, rest };
}

async function cmdBuild(args) {
  const { root, opts } = rootFrom(args, { '--check': 'bool' });
  const res = repo.build(root, { check: !!opts['--check'] });
  if (opts['--check']) {
    if (res.stale.length) {
      process.exitCode = 1;
      err(fmt.red(`Out of date: ${res.stale.join(', ')}. Run "quiver build" and commit the result.`));
    } else {
      err(fmt.green(`Index up to date: ${res.skills.length} skills across ${res.categories} categories`));
    }
    return;
  }
  process.stdout.write(`skills.json: ${res.skills.length} skills\n`);
  process.stdout.write(`MANIFEST.md: ${res.skills.length} skills across ${res.categories} categories\n`);
  process.stdout.write(res.stale.length ? `Updated: ${res.stale.join(', ')}\n` : 'No changes.\n');
}

async function cmdLint(args) {
  const { root, opts } = rootFrom(args, { '--update-baseline': 'bool', '--verbose': 'bool', '--json': 'bool' });
  const r = lint(root, { updateBaseline: !!opts['--update-baseline'] });

  if (opts['--json']) {
    process.stdout.write(JSON.stringify({ failures: r.failures, known: r.known, warnings: r.warnings, fixed: r.fixed }, null, 2) + '\n');
  } else {
    const show = (label, color, list) => {
      for (const i of list) process.stdout.write(`${color(label)} ${i.dir}  ${fmt.dim(i.code)}  ${i.message}\n`);
    };
    show('error  ', fmt.red, r.failures);
    if (opts['--verbose']) {
      show('known  ', fmt.yellow, r.known);
      show('warning', fmt.dim, r.warnings);
    }
    for (const f of r.fixed) process.stdout.write(`${fmt.green('fixed  ')} ${f.dir}  ${fmt.dim(f.code)}  (remove from ${BASELINE_FILE}: run quiver lint --update-baseline)\n`);
    const summary = `${r.scanned} skills: ${r.failures.length} new error(s), ${r.known.length} known (baselined), ${r.warnings.length} warning(s)`;
    process.stdout.write((r.failures.length ? fmt.red(summary) : fmt.green(summary)) + '\n');
    if (opts['--update-baseline']) process.stdout.write(`Baseline written: ${r.baselinePath}\n`);
    if (!opts['--verbose'] && (r.known.length || r.warnings.length)) process.stdout.write(fmt.dim('Use --verbose to list known errors and warnings.') + '\n');
  }
  if (r.failures.length) process.exitCode = 1;
}

async function cmdVault(args) {
  const { root, rest } = rootFrom(args);
  const [sub, ...params] = rest;
  const usage = 'Usage: quiver vault init | create <name> | clone <public-id> <new-name> | list';
  switch (sub) {
    case 'init':
      return vault.init(root);
    case 'create':
      if (!params[0]) throw new Error(usage);
      return vault.create(root, params[0]);
    case 'clone':
      if (params.length < 2) throw new Error(usage);
      return vault.clone(root, params[0], params[1]);
    case 'list': {
      const skills = vault.list(root);
      if (skills === null) return void process.stdout.write('Vault has not been initialized. Run: quiver vault init\n');
      if (!skills.length) return void process.stdout.write('Vault is empty. Use "quiver vault create <name>" to add a skill.\n');
      const rows = skills.map(s => [s.name, s.type, s.description]);
      process.stdout.write(fmt.table(['Name', 'Type', 'Description'], rows) + '\n');
      return;
    }
    default:
      throw new Error(usage);
  }
}

async function cmdScan(args) {
  await scan(args);
}

const HELP = `
${fmt.bold('skill-quiver')} — AI skill package manager

${fmt.cyan('Commands:')}
  quiver list                  Browse all skills by category
  quiver search <keyword>      Fuzzy search skills
  quiver draw <name>           Output skill to stdout (pipe to any AI)
  quiver install <name>        Copy skill to .claude/skills/
  quiver info <name>           Show skill details
  quiver sync                  Refresh skill index from GitHub (clears cached skills)
  quiver inject <name> <cmd>   Run <cmd> with the skill piped to its stdin

${fmt.cyan('Maintainer commands')} ${fmt.dim('(inside a quiver checkout, or --root <dir> / QUIVER_PATH)')}
  quiver build [--check]       Rebuild skills.json + MANIFEST.md (--check: fail if stale)
  quiver lint [--verbose]      Check frontmatter rules; new errors fail, ${BASELINE_FILE} lists legacy ones
  quiver lint --update-baseline  Rewrite the legacy-error baseline
  quiver vault <init|create|clone|list>  Manage private skills in vault/ (gitignored)
  quiver inject --local <name> <cmd>     Inject from the local checkout (vault: exact name only)
  quiver scan <path> [flags]   Run SkillSpector security scan (needs it installed; CI runs it too)

${fmt.cyan('Options:')}
  --target <dir>               Install target (default: .claude/skills/)
  --root <dir>                 Quiver checkout for maintainer commands
  --help, -h                   Show this help

${fmt.cyan('Examples:')}
  quiver search tdd            Find testing skills
  quiver draw tdd-workflow     Pipe TDD skill to AI context
  quiver install fe-design     Install frontend design skill locally
  quiver inject tdd codex exec "write tests for auth.ts"
  quiver build && quiver lint  Rebuild the index and check rules
`.trim();

const COMMANDS = {
  list: cmdList,
  search: cmdSearch,
  draw: cmdDraw,
  install: cmdInstall,
  info: cmdInfo,
  sync: cmdSync,
  inject: cmdInject,
  build: cmdBuild,
  lint: cmdLint,
  vault: cmdVault,
  scan: cmdScan,
};

async function run(argv) {
  const cmd = argv[0];
  if (!cmd || cmd === '--help' || cmd === '-h') {
    process.stdout.write(HELP + '\n');
    return;
  }
  const handler = COMMANDS[cmd];
  if (!handler) throw new Error(`Unknown command: ${cmd}. Run "quiver --help" for usage.`);
  await handler(argv.slice(1));
}

module.exports = { run, takeOptions };
