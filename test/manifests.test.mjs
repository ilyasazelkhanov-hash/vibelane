import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
