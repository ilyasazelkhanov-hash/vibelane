import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { connect, configFor } from '../dist/cli/connect.js';
import { diagnose } from '../dist/cli/doctor.js';
import { mergeToml } from '../dist/cli/platform.js';
import { setup, uninstall } from '../dist/cli/setup.js';
import { gitInit, tmpProject } from './helpers.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const BIN = join(here, '..', 'dist', 'bin.js');
const fixture = (name) =>
  readFileSync(join(here, 'fixtures', 'connect', name), 'utf8')
    .replaceAll('"{{NODE}}"', JSON.stringify(process.execPath))
    .replaceAll('"{{BIN}}"', JSON.stringify(BIN))
    .replace(/\r\n/g, '\n');
const quiet = () => {};
const URL_ = 'https://mcp.example.com/mcp';

test('connect configs match the reference files for Claude Code, Codex and Antigravity', () => {
  const parse = (s) => JSON.parse(s);
  assert.deepEqual(parse(configFor('claude', {}).text), parse(fixture('claude.json')));
  assert.deepEqual(
    parse(configFor('claude', { url: URL_ }).text),
    parse(fixture('claude-remote.json')),
  );
  assert.deepEqual(parse(configFor('antigravity', {}).text), parse(fixture('antigravity.json')));
  assert.deepEqual(
    parse(configFor('antigravity', { url: URL_ }).text),
    parse(fixture('antigravity-remote.json')),
  );
  assert.equal(configFor('codex', {}).text, fixture('codex.toml'));
  assert.equal(configFor('codex', { url: URL_ }).text, fixture('codex-remote.toml'));
  assert.equal(configFor('vscode', {}).text, fixture('vscode.txt').trimEnd());
});

// The name "vibelane" is not taken on npm (checked 26.12.2026), so `npx vibelane` would run whatever
// a stranger publishes under it. Nothing the kit prints or writes may start it that way.
const NPX_VIBELANE = /\bnpx\b[^\n]{0,40}\bvibelane\b|"npx"[\s\S]{0,60}vibelane@?/;

test('nothing that setup or connect writes or prints runs vibelane through npx', async () => {
  const p = tmpProject();
  const home = tmpProject();
  const lines = [];
  const log = (l) => lines.push(l);
  const saved = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  try {
    gitInit(p.dir);
    await setup({ dir: p.dir, yes: false, log });
    await setup({ dir: p.dir, yes: true, log });
    await connect(undefined, { dir: p.dir, write: false, log });
    await connect('profiles', { dir: p.dir, write: false, log });
    await connect('all', { dir: p.dir, write: false, home: home.dir, log });
    await connect('all', { dir: p.dir, write: true, home: home.dir, log });
    await uninstall({ dir: p.dir, yes: false, log });
    for (const f of await diagnose(p.dir, home.dir)) log(f.text);
    assert.doesNotMatch(lines.join('\n'), NPX_VIBELANE);
    for (const root of [p.dir, home.dir])
      for (const f of readdirSync(root, { recursive: true, withFileTypes: true })) {
        if (!f.isFile()) continue;
        const file = join(f.parentPath, f.name);
        assert.doesNotMatch(readFileSync(file, 'utf8'), NPX_VIBELANE, file);
      }
  } finally {
    if (saved !== undefined) process.env.CODEX_HOME = saved;
    p.cleanup();
    home.cleanup();
  }
});

test('projects set up earlier: setup and connect replace the old npx commands, doctor names them', async () => {
  const p = tmpProject({
    'AGENTS.md':
      '# Mine\n\nUse `npx vibelane setup` (my own note).\n\n<!-- vibelane:start -->\ninstalled by `npx vibelane setup`.\nRemove them with `npx vibelane uninstall`.\n<!-- vibelane:end -->\n',
    '.mcp.json': JSON.stringify({
      mcpServers: { vibelane: { command: 'npx', args: ['-y', 'vibelane@0.1.0'] } },
    }),
  });
  const home = tmpProject();
  try {
    gitInit(p.dir);
    const before = (await diagnose(p.dir, home.dir)).map((f) => `${f.level}: ${f.text}`);
    assert.ok(
      before.some((t) => /^problem: .*\.mcp\.json.*npx.*connect claude --write/.test(t)),
      before.join('\n'),
    );
    await setup({ dir: p.dir, yes: true, log: quiet });
    const agents = readFileSync(join(p.dir, 'AGENTS.md'), 'utf8');
    assert.match(
      agents,
      /Use `npx vibelane setup` \(my own note\)/,
      'text outside our section stays',
    );
    assert.doesNotMatch(agents.slice(agents.indexOf('<!-- vibelane:start')), /npx/);
    await connect('claude', { dir: p.dir, write: true, home: home.dir, log: quiet });
    const after = (await diagnose(p.dir, home.dir)).map((f) => `${f.level}: ${f.text}`);
    assert.ok(!after.some((t) => /npx/.test(t)), after.join('\n'));
  } finally {
    p.cleanup();
    home.cleanup();
  }
});

test('connect without --write only prints; with --write merges, keeps other servers and makes a backup', async () => {
  const p = tmpProject({
    '.mcp.json': JSON.stringify({ mcpServers: { other: { command: 'x' } }, extra: 1 }),
  });
  try {
    const lines = [];
    assert.equal(
      await connect('claude', { dir: p.dir, write: false, log: (l) => lines.push(l) }),
      0,
    );
    assert.match(lines.join('\n'), /--write/);
    assert.deepEqual(JSON.parse(readFileSync(join(p.dir, '.mcp.json'), 'utf8')).mcpServers, {
      other: { command: 'x' },
    });

    assert.equal(await connect('claude', { dir: p.dir, write: true, log: quiet }), 0);
    const after = JSON.parse(readFileSync(join(p.dir, '.mcp.json'), 'utf8'));
    assert.deepEqual(Object.keys(after.mcpServers), ['other', 'vibelane']);
    assert.equal(after.extra, 1);
    assert.equal(
      readdirSync(p.dir).filter((n) => n.startsWith('.mcp.json.vibelane-backup-')).length,
      1,
      'one backup',
    );
    assert.ok(readFileSync(join(p.dir, '.mcp.json'), 'utf8').endsWith('\n'));
  } finally {
    p.cleanup();
  }
});

test('connect --write refuses to touch a broken JSON file', async () => {
  const p = tmpProject({ '.mcp.json': '{ broken' });
  try {
    const lines = [];
    assert.equal(
      await connect('claude', { dir: p.dir, write: true, log: (l) => lines.push(l) }),
      1,
    );
    assert.equal(readFileSync(join(p.dir, '.mcp.json'), 'utf8'), '{ broken');
    assert.match(lines.join('\n'), /not valid JSON/);
  } finally {
    p.cleanup();
  }
});

test('connect writes user-level Codex and Antigravity configs into the given home', async () => {
  const home = tmpProject({
    '.codex/config.toml': 'model = "x"\n\n[mcp_servers.other]\ncommand = "o"\n',
  });
  const proj = tmpProject();
  const saved = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  try {
    await connect('all', { dir: proj.dir, write: true, home: home.dir, log: quiet });
    const toml = readFileSync(join(home.dir, '.codex', 'config.toml'), 'utf8');
    assert.match(toml, /^model = "x"/);
    assert.match(toml, /\[mcp_servers\.other\]\ncommand = "o"/);
    assert.ok(toml.includes(fixture('codex.toml')));
    const ag = JSON.parse(
      readFileSync(join(home.dir, '.gemini', 'config', 'mcp_config.json'), 'utf8'),
    );
    assert.deepEqual(
      ag.mcpServers.vibelane,
      JSON.parse(fixture('antigravity.json')).mcpServers.vibelane,
    );
    assert.ok(existsSync(join(proj.dir, '.mcp.json')));
    assert.ok(!existsSync(join(proj.dir, '.cursor')), 'unverified clients are never written');
  } finally {
    if (saved !== undefined) process.env.CODEX_HOME = saved;
    home.cleanup();
    proj.cleanup();
  }
});

test('TOML merge replaces only the vibelane table (and its sub-tables)', () => {
  const before =
    'a = 1\n[mcp_servers.vibelane]\ncommand = "old"\n[mcp_servers.vibelane.env]\nX = "1"\n[mcp_servers.z]\ncommand = "z"\n';
  const after = mergeToml(before, '[mcp_servers.vibelane]\nurl = "https://x"\n');
  assert.equal(
    after,
    'a = 1\n[mcp_servers.vibelane]\nurl = "https://x"\n[mcp_servers.z]\ncommand = "z"\n',
  );
  assert.equal(
    mergeToml(after, '[mcp_servers.vibelane]\nurl = "https://x"\n'),
    after,
    'idempotent',
  );
});

test('setup: shows the plan and changes nothing without consent', async () => {
  const p = tmpProject();
  try {
    gitInit(p.dir);
    const lines = [];
    const code = await setup({ dir: p.dir, yes: false, log: (l) => lines.push(l) });
    assert.equal(code, 1);
    assert.match(lines.join('\n'), /AGENTS\.md/);
    assert.ok(!existsSync(join(p.dir, 'AGENTS.md')) && !existsSync(join(p.dir, '.vibelane')));
  } finally {
    p.cleanup();
  }
});

test('setup and uninstall: keeps what was there, removes only what it added', async () => {
  const userSettings = {
    permissions: { allow: ['Bash(npm test)'] },
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo mine' }] }],
    },
  };
  const p = tmpProject({
    'AGENTS.md': '# My rules\n\nBe nice.\n',
    '.claude/settings.json': JSON.stringify(userSettings, null, 2),
    '.gitignore': 'node_modules\n',
  });
  try {
    gitInit(p.dir);
    mkdirSync(join(p.dir, '.git', 'hooks'), { recursive: true });
    writeFileSync(join(p.dir, '.git', 'hooks', 'pre-push'), '#!/bin/sh\necho my own hook\n');
    assert.equal(await setup({ dir: p.dir, yes: true, log: quiet }), 0);

    const agents = readFileSync(join(p.dir, 'AGENTS.md'), 'utf8');
    assert.match(agents, /^# My rules\n\nBe nice\.\n\n<!-- vibelane:start -->/);
    const settings = JSON.parse(readFileSync(join(p.dir, '.claude', 'settings.json'), 'utf8'));
    assert.deepEqual(settings.permissions, userSettings.permissions);
    assert.equal(settings.hooks.PreToolUse.length, 2, 'our hook is added next to the user hook');
    assert.ok(
      settings.hooks.Stop[0].hooks[0].command.includes(
        '${CLAUDE_PROJECT_DIR}/.vibelane/hooks/agent-hook.mjs',
      ),
    );
    assert.ok(existsSync(join(p.dir, '.vibelane', 'hooks', 'agent-hook.mjs')));
    assert.match(
      readFileSync(join(p.dir, '.git', 'hooks', 'pre-commit'), 'utf8'),
      /vibelane git hook/,
    );
    assert.equal(
      readFileSync(join(p.dir, '.git', 'hooks', 'pre-push'), 'utf8'),
      '#!/bin/sh\necho my own hook\n',
      'a foreign hook is never replaced',
    );
    assert.match(
      readFileSync(join(p.dir, '.gitignore'), 'utf8'),
      /^node_modules\n\n# secrets \(added by vibelane\)\n\.env\n/,
    );
    assert.ok(existsSync(join(p.dir, '.github', 'workflows', 'vibelane.yml')));
    const ag = JSON.parse(readFileSync(join(p.dir, '.agents', 'hooks.json'), 'utf8'));
    assert.match(ag['vibelane-guard'].Stop[0].command, /--platform antigravity/);

    // Running again changes nothing.
    const lines = [];
    await setup({ dir: p.dir, yes: true, log: (l) => lines.push(l) });
    assert.match(lines.join('\n'), /Everything is in place/);

    // The person edits a file we added: uninstall keeps it.
    writeFileSync(join(p.dir, '.github', 'workflows', 'vibelane.yml'), 'edited\n');
    assert.equal(await uninstall({ dir: p.dir, yes: true, log: quiet }), 0);
    assert.equal(readFileSync(join(p.dir, 'AGENTS.md'), 'utf8'), '# My rules\n\nBe nice.\n');
    assert.deepEqual(
      JSON.parse(readFileSync(join(p.dir, '.claude', 'settings.json'), 'utf8')),
      userSettings,
    );
    assert.ok(!existsSync(join(p.dir, '.git', 'hooks', 'pre-commit')));
    assert.ok(existsSync(join(p.dir, '.git', 'hooks', 'pre-push')));
    assert.ok(!existsSync(join(p.dir, '.vibelane')));
    assert.ok(!existsSync(join(p.dir, '.agents')));
    assert.equal(
      readFileSync(join(p.dir, '.github', 'workflows', 'vibelane.yml'), 'utf8'),
      'edited\n',
    );
  } finally {
    p.cleanup();
  }
});

test('doctor names each problem with a concrete action', async () => {
  const p = tmpProject({
    '.env': 'X=1\n',
    'package.json': '{"name":"x","scripts":{"test":"node t.js"}}',
  });
  const home = tmpProject();
  try {
    gitInit(p.dir);
    execFileSync('git', ['add', '.env'], { cwd: p.dir });
    const text = (await diagnose(p.dir, home.dir)).map((f) => `${f.level}: ${f.text}`).join('\n');
    assert.match(text, /problem: \.env is in git[^\n]*git rm --cached \.env/);
    assert.match(text, /problem: guard rails are not installed\. Run: node "[^"]+bin\.js" setup/);
    assert.match(text, /problem: no agent is connected[^\n]*node "[^"]+bin\.js" connect claude/);
    assert.match(text, /ok: checks found: test/);
  } finally {
    p.cleanup();
    home.cleanup();
  }
});

test('the vibelane command: help, unknown command, connect via the real binary', () => {
  const run = (...a) =>
    spawnSync(process.execPath, [BIN, ...a], {
      encoding: 'utf8',
      env: { ...process.env, VIBELANE_LANG: 'en' },
    });
  const help = run('--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /vibelane setup/);
  const bad = run('deploy-everything');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Unknown command/);
  const c = run('connect', 'codex');
  assert.equal(c.status, 0);
  assert.ok(c.stdout.includes(fixture('codex.toml').trimEnd()));
  const ru = run('connect', '--lang', 'ru');
  assert.match(ru.stdout, /Для какого агента/);
});
