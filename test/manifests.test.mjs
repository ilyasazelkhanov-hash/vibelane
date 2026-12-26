import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseFrontmatter, validateRepo } from '../scripts/validate.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const COPY = [
  '.claude-plugin',
  '.codex-plugin',
  '.antigravity-plugin',
  '.agents',
  'plugin.json',
  'skills',
  'AGENTS.md',
  'CLAUDE.md',
  'server.json',
  'mcpb',
  'Dockerfile',
  'packages/server/package.json',
];

/** Copies the repo's plugin files into a temp folder so a test can break one thing at a time. */
function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vibelane-'));
  mkdirSync(join(dir, 'packages', 'server'), { recursive: true });
  for (const item of COPY) cpSync(join(ROOT, item), join(dir, item), { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function editJson(dir, rel, change) {
  const file = join(dir, rel);
  const data = JSON.parse(readFileSync(file, 'utf8'));
  change(data);
  writeFileSync(file, JSON.stringify(data, null, 2));
}

test('the repository itself passes validation', () => {
  const { errors } = validateRepo(ROOT);
  assert.deepEqual(errors, []);
});

test('all manifests agree on name and version', () => {
  const files = [
    '.claude-plugin/plugin.json',
    'plugin.json',
    '.codex-plugin/plugin.json',
    '.antigravity-plugin/plugin.json',
  ];
  const manifests = files.map((f) => JSON.parse(readFileSync(join(ROOT, f), 'utf8')));
  assert.equal(new Set(manifests.map((m) => m.name)).size, 1);
  assert.equal(new Set(manifests.map((m) => m.version)).size, 1);
});

test('reserved plugin name prefix is rejected', (t) => {
  const dir = sandbox(t);
  editJson(dir, '.claude-plugin/plugin.json', (m) => {
    m.name = 'claude-helper';
  });
  const { errors } = validateRepo(dir);
  assert.ok(
    errors.some((e) => e.includes('reserved')),
    errors.join('\n'),
  );
});

test('unknown field in the portable manifest fails the Agent Plugins schema', (t) => {
  const dir = sandbox(t);
  editJson(dir, 'plugin.json', (m) => {
    m.skills = './skills/';
  });
  const { errors } = validateRepo(dir);
  assert.ok(
    errors.some((e) => e.startsWith('plugin.json:')),
    errors.join('\n'),
  );
});

test('unknown field in the Antigravity manifest fails its schema', (t) => {
  const dir = sandbox(t);
  editJson(dir, '.antigravity-plugin/plugin.json', (m) => {
    m.mcpServers = {};
  });
  const { errors } = validateRepo(dir);
  assert.ok(
    errors.some((e) => e.startsWith('.antigravity-plugin/plugin.json:')),
    errors.join('\n'),
  );
});

test('Codex marketplace entry without policy is rejected', (t) => {
  const dir = sandbox(t);
  editJson(dir, '.agents/plugins/marketplace.json', (m) => {
    delete m.plugins[0].policy;
  });
  const { errors } = validateRepo(dir);
  assert.ok(
    errors.some((e) => e.includes('policy')),
    errors.join('\n'),
  );
});

test('skill frontmatter with a Claude-Code-only key is rejected', (t) => {
  const dir = sandbox(t);
  mkdirSync(join(dir, 'skills', 'extra'));
  writeFileSync(
    join(dir, 'skills', 'extra', 'SKILL.md'),
    '---\nname: extra\ndescription: test\nwhen_to_use: always\n---\nbody\n',
  );
  const { errors } = validateRepo(dir);
  assert.ok(
    errors.some((e) => e.includes('"when_to_use"')),
    errors.join('\n'),
  );
});

test('skill name must match its folder', (t) => {
  const dir = sandbox(t);
  mkdirSync(join(dir, 'skills', 'folder-name'));
  writeFileSync(
    join(dir, 'skills', 'folder-name', 'SKILL.md'),
    '---\nname: other-name\ndescription: test\n---\nbody\n',
  );
  const { errors } = validateRepo(dir);
  assert.ok(
    errors.some((e) => e.includes('must match its folder')),
    errors.join('\n'),
  );
});

test('CLAUDE.md must only import AGENTS.md', (t) => {
  const dir = sandbox(t);
  writeFileSync(join(dir, 'CLAUDE.md'), '# Rules\nDo things.\n');
  const { errors } = validateRepo(dir);
  assert.ok(
    errors.some((e) => e.startsWith('CLAUDE.md')),
    errors.join('\n'),
  );
});

test('AGENTS.md over 32 KiB is rejected', (t) => {
  const dir = sandbox(t);
  writeFileSync(join(dir, 'AGENTS.md'), 'x'.repeat(33 * 1024));
  const { errors } = validateRepo(dir);
  assert.ok(
    errors.some((e) => e.includes('bytes')),
    errors.join('\n'),
  );
});

test('a bin directory at the plugin root is rejected', (t) => {
  const dir = sandbox(t);
  mkdirSync(join(dir, 'bin'));
  const { errors } = validateRepo(dir);
  assert.ok(
    errors.some((e) => e.startsWith('bin/')),
    errors.join('\n'),
  );
});

test('frontmatter parser handles CRLF, quotes and nested metadata', () => {
  const fm = parseFrontmatter('---\r\nname: "a-b"\r\nmetadata:\r\n  ru: Привет\r\n---\r\nbody');
  assert.deepEqual(fm, { name: 'a-b', metadata: { ru: 'Привет' } });
});

test('release files: the clean copy passes, and drift between them is caught', (t) => {
  const dir = sandbox(t);
  assert.deepEqual(
    validateRepo(dir).errors.filter((e) => !e.startsWith('registry/')),
    [],
  );
  editJson(dir, 'packages/server/package.json', (p) => {
    p.mcpName = 'io.github.someone-else/vibelane';
  });
  editJson(dir, 'mcpb/manifest.json', (m) => {
    m.version = '9.9.9';
  });
  editJson(dir, 'server.json', (s) => {
    s.description = 'x'.repeat(101);
  });
  const { errors } = validateRepo(dir);
  for (const part of ['mcpName', 'versions differ', 'server.json: /description'])
    assert.ok(
      errors.some((e) => e.includes(part)),
      `${part}\n${errors.join('\n')}`,
    );
});

test('no file tells a person or an agent to run vibelane through npx (the npm name is not ours)', () => {
  // The freeze note and the tests may name the command to explain why it is gone.
  const MAY_NAME =
    /^(docs\/FREEZE\.md|test\/|packages\/server\/test\/|packages\/server\/src\/cli\/)/;
  const run = /npx(\s+(-y|--yes))?\s+vibelane\b/;
  const encoded = [
    /npx%2522.{0,60}vibelane/i, // VS Code button
    /eyJjb21tYW5kIjoibnB4Ii/, // Cursor button: base64 of {"command":"npx"
  ];
  const bad = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', '.git', 'build'].includes(e.name)) continue;
      const file = join(dir, e.name);
      const rel = relative(ROOT, file).replaceAll('\\', '/');
      if (e.isDirectory()) walk(file);
      else if (
        /\.(md|mjs|js|ts|json|jsonc|ya?ml|sh|txt|toml)$/.test(e.name) &&
        !MAY_NAME.test(rel)
      ) {
        const text = readFileSync(file, 'utf8');
        if ([run, ...encoded].some((r) => r.test(text))) bad.push(rel);
      }
    }
  };
  walk(ROOT);
  assert.deepEqual(bad, []);
});

test('the author is named everywhere people look, and nowhere the model or a user project pays for it', () => {
  const read = (f) => readFileSync(join(ROOT, f), 'utf8');
  for (const f of [
    'README.md',
    'README.ru.md',
    'SECURITY.md',
    'INSTALL-FOR-AGENT.md',
    'packages/server/README.md',
    'templates/README.md',
    'bench/README.md',
    'package.json',
    'packages/server/package.json',
    'packages/worker/package.json',
    'plugin.json',
    '.claude-plugin/plugin.json',
    '.claude-plugin/marketplace.json',
    '.antigravity-plugin/plugin.json',
    'mcpb/manifest.json',
    'Dockerfile',
    'packages/server/src/hosted/pages.ts',
    'packages/worker/src/pages.js',
  ]) {
    assert.match(read(f), /@elazart/, f);
    assert.match(read(f), /https:\/\/t\.me\/elazart/, f);
  }
  for (const f of readdirSync(join(ROOT, 'skills')).map((d) => `skills/${d}/SKILL.md`))
    assert.doesNotMatch(read(f), /elazart/i, `${f}: the model would read it on every use`);
  assert.doesNotMatch(
    read('packages/server/src/cli/templates.ts'),
    /elazart/i,
    'files of the user',
  );
  assert.match(
    read('LICENSE'),
    /^Copyright \(c\) 2026 vibelane contributors$/m,
    'the owner decides',
  );
});
