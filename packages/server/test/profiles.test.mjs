import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { connect as connectCli } from '../dist/cli/connect.js';
import { enabledProfiles, findProfiles, profileServer } from '../dist/profiles.js';
import { createServer } from '../dist/server.js';
import { connect, tmpProject } from './helpers.mjs';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { Client } from '@modelcontextprotocol/client';

const quiet = () => {};
const byId = (id) => findProfiles([id])[0];

test('provider servers: read-only switches and project scope go into the address', () => {
  assert.equal(
    profileServer(byId('supabase'), 'abcdefghijklmnop').url,
    'https://mcp.supabase.com/mcp?read_only=true&project_ref=abcdefghijklmnop',
  );
  assert.equal(profileServer(byId('neon')).url, 'https://mcp.neon.tech/mcp?readonly=true');
  assert.equal(
    profileServer(byId('sentry'), 'my-org/my-app').url,
    'https://mcp.sentry.dev/mcp/my-org/my-app',
  );
  assert.equal(profileServer(byId('posthog')).url, 'https://mcp.posthog.com/mcp?readonly=true');
  assert.deepEqual(profileServer(byId('shadcn')), {
    command: 'npx',
    args: ['shadcn@latest', 'mcp'],
  });
  assert.equal(profileServer(byId('design')), null, 'suggestions add no server');
  for (const bad of ['../x', 'a b', 'x?y=1', 'a/b/c', ''])
    assert.throws(() => profileServer(byId('supabase'), bad), /project/i, bad);
  assert.throws(() => findProfiles(['nope']), /nope/);
});

test('connect --profile writes the provider server next to vibelane, keeps other servers, adds no key', async () => {
  const p = tmpProject({
    '.mcp.json': JSON.stringify({ mcpServers: { mine: { command: 'x' } } }),
  });
  const lines = [];
  try {
    const opts = {
      dir: p.dir,
      write: true,
      profiles: ['supabase', 'shadcn'],
      project: 'abcdefghijklmnop',
      log: (l) => lines.push(l),
    };
    assert.equal(await connectCli('claude', opts), 0);
    const cfg = JSON.parse(readFileSync(join(p.dir, '.mcp.json'), 'utf8'));
    assert.deepEqual(Object.keys(cfg.mcpServers).sort(), [
      'mine',
      'shadcn',
      'supabase',
      'vibelane',
    ]);
    assert.deepEqual(cfg.mcpServers.supabase, {
      type: 'http',
      url: 'https://mcp.supabase.com/mcp?read_only=true&project_ref=abcdefghijklmnop',
    });
    const out = lines.join('\n');
    assert.match(out, /\/mcp/, 'tells how to sign in');
    assert.match(out, /Read-only/);
    assert.doesNotMatch(JSON.stringify(cfg), /key|token|secret|bearer/i);
    // Second run changes nothing.
    lines.length = 0;
    assert.equal(await connectCli('claude', opts), 0);
    assert.equal(lines.filter((l) => /Already set up/.test(l)).length, 3);
  } finally {
    p.cleanup();
  }
});

test('connect --profile for Codex and Antigravity uses each client format', async () => {
  const p = tmpProject({ '.codex/config.toml': '[mcp_servers.other]\ncommand = "y"\n' });
  try {
    const base = { dir: p.dir, write: true, scope: 'project', log: quiet };
    await connectCli('codex', { ...base, profiles: ['neon', 'compat'] });
    const toml = readFileSync(join(p.dir, '.codex', 'config.toml'), 'utf8');
    assert.match(toml, /\[mcp_servers\.other\]/);
    assert.match(
      toml,
      /\[mcp_servers\.neon\]\nurl = "https:\/\/mcp\.neon\.tech\/mcp\?readonly=true"/,
    );
    assert.match(toml, /args = \["-y", "vibelane@[^"]+", "--profiles=compat"\]/);
    await connectCli('antigravity', { ...base, profiles: ['posthog'] });
    const ag = JSON.parse(readFileSync(join(p.dir, '.agents', 'mcp_config.json'), 'utf8'));
    assert.deepEqual(ag.mcpServers.posthog, {
      serverUrl: 'https://mcp.posthog.com/mcp?readonly=true',
    });
  } finally {
    p.cleanup();
  }
});

test('connect refuses unclear requests and lists profiles', async () => {
  const p = tmpProject();
  try {
    await assert.rejects(
      connectCli('claude', { dir: p.dir, write: false, profiles: ['nope'], log: quiet }),
      /nope/,
    );
    await assert.rejects(
      connectCli('claude', {
        dir: p.dir,
        write: false,
        profiles: ['supabase', 'neon'],
        project: 'x',
        log: quiet,
      }),
      /one profile/,
    );
    const lines = [];
    assert.equal(
      await connectCli('profiles', { dir: p.dir, write: false, log: (l) => lines.push(l) }),
      0,
    );
    for (const id of ['supabase', 'neon', 'sentry', 'posthog', 'stripe', 'shadcn', 'compat'])
      assert.ok(
        lines.some((l) => l.trimStart().startsWith(`${id} — `)),
        id,
      );
    assert.ok(lines.some((l) => /Works without it/.test(l)));
    // A broken JSON file is left alone.
    writeFileSync(join(p.dir, '.mcp.json'), '{oops');
    assert.equal(
      await connectCli('claude', { dir: p.dir, write: true, profiles: ['neon'], log: quiet }),
      1,
    );
    assert.equal(readFileSync(join(p.dir, '.mcp.json'), 'utf8'), '{oops');
  } finally {
    p.cleanup();
  }
});

test('profiles are read from --profiles=... or VIBELANE_PROFILES', () => {
  assert.deepEqual(enabledProfiles(['--profiles=compat, X'], {}), ['compat', 'x']);
  assert.deepEqual(enabledProfiles([], { VIBELANE_PROFILES: 'compat' }), ['compat']);
  assert.deepEqual(enabledProfiles([], {}), []);
});

test('compat profile adds skills_list and skill_get after the default twelve', async () => {
  const p = tmpProject();
  const server = createServer({ root: p.dir, profiles: ['compat'] });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const client = new Client({ name: 't', version: '0' });
  await client.connect(a);
  try {
    const names = (await client.listTools()).tools.map((t) => t.name);
    assert.equal(names.length, 14);
    assert.deepEqual(names.slice(12), ['skills_list', 'skill_get']);
    const list = (await client.callTool({ name: 'skills_list', arguments: {} })).structuredContent;
    assert.ok(list.skills.some((s) => s.name === 'secure' && /security_scan/.test(s.description)));
    const got = (await client.callTool({ name: 'skill_get', arguments: { name: 'design' } }))
      .structuredContent;
    assert.match(got.content, /^---\nname: design/);
    assert.ok(got.files.includes('SKILL.md'));
    for (const file of ['../secure/SKILL.md', '../../package.json', '/etc/passwd']) {
      const r = await client.callTool({ name: 'skill_get', arguments: { name: 'design', file } });
      assert.ok(r.isError, file);
    }
    const missing = await client.callTool({ name: 'skill_get', arguments: { name: 'nope' } });
    assert.ok(missing.isError);
  } finally {
    await client.close();
    await server.close();
    p.cleanup();
  }
});

test('without the compat profile the skill tools are not offered', async () => {
  const p = tmpProject();
  const s = await connect(p.dir);
  try {
    const names = (await s.client.listTools()).tools.map((t) => t.name);
    assert.ok(!names.includes('skills_list'));
  } finally {
    await s.close();
    p.cleanup();
  }
});
