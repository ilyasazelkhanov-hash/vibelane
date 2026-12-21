// Stage 4 done criteria: install works with no keys, and turning off any external service
// (or all of them, VIBELANE_OFFLINE=1) does not break the base mode.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadProfiles } from '../dist/profiles.js';
import { makeSecurityScanTool } from '../dist/tools/security_scan.js';
import { connect, gitInit, tmpProject } from './helpers.mjs';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'bin.js');

/** The current environment without anything that looks like a key, token or secret. */
function keylessEnv(extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|AUTH/i.test(k)) continue;
    if (k === 'NODE_TEST_CONTEXT') continue;
    env[k] = v;
  }
  return { ...env, VIBELANE_LANG: 'en', ...extra };
}

const APP = {
  'package.json': JSON.stringify({
    name: 'offline-app',
    scripts: { test: 'node -e "console.log(\'1 passing\')"' },
  }),
  'package-lock.json': JSON.stringify({ name: 'offline-app', lockfileVersion: 3, packages: {} }),
  'SPEC.md':
    '# Goal\nA list of notes.\n## Users\nOne person.\n## Acceptance\n1. A note can be added.\n## Done\nTests pass.\n',
  'index.html': '<!doctype html><title>x</title><p>hi</p>',
  'src/app.js': 'export const add = (a, b) => a + b;\n',
};

test('install with no keys and no network: setup, connect for three clients, doctor', () => {
  const p = tmpProject(APP);
  const home = tmpProject();
  try {
    gitInit(p.dir);
    const env = keylessEnv({
      VIBELANE_OFFLINE: '1',
      HOME: home.dir,
      USERPROFILE: home.dir,
      CODEX_HOME: join(home.dir, '.codex'),
    });
    const run = (...args) =>
      spawnSync(process.execPath, [BIN, ...args, '--dir', p.dir], { env, encoding: 'utf8' });
    const steps = [
      ['setup', '--yes'],
      ['connect', 'claude', '--write'],
      ['connect', 'codex', '--write', '--scope', 'project'],
      ['connect', 'antigravity', '--write', '--scope', 'project'],
      ['connect', 'profiles'],
    ];
    for (const args of steps) {
      const r = run(...args);
      assert.equal(r.status, 0, `${args.join(' ')}\n${r.stdout}\n${r.stderr}`);
    }
    assert.ok(existsSync(join(p.dir, '.mcp.json')));
    assert.ok(existsSync(join(p.dir, '.codex', 'config.toml')));
    assert.ok(existsSync(join(p.dir, '.agents', 'mcp_config.json')));
    // No key was written anywhere: the configs only hold commands and addresses.
    for (const f of ['.mcp.json', '.codex/config.toml', '.agents/mcp_config.json'])
      assert.doesNotMatch(readFileSync(join(p.dir, f), 'utf8'), /key|token|secret|bearer/i, f);
    const doctor = run('doctor');
    assert.doesNotMatch(
      doctor.stdout + doctor.stderr,
      /Error:|at .*\.js:\d+/,
      'doctor does not crash',
    );
  } finally {
    p.cleanup();
    home.cleanup();
  }
});

test('offline mode: every default tool answers, local ones still do their work', async () => {
  const p = tmpProject(APP);
  process.env.VIBELANE_OFFLINE = '1';
  const s = await connect(p.dir);
  try {
    gitInit(p.dir);
    const ok = async (name, args) => {
      const r = await s.call(name, args);
      assert.ok(!r.isError, `${name}: ${JSON.stringify(r.content)}`);
      return r.structuredContent;
    };
    assert.ok((await ok('start')).checks_available.includes('test'));
    assert.ok(await ok('spec_check'));
    assert.ok(await ok('code_map', { query: 'add' }));
    const checks = await ok('run_checks');
    assert.ok(['passed', 'running'].includes(checks.status), JSON.stringify(checks));
    const scan = await ok('security_scan');
    assert.equal(scan.parts.dependencies.status, 'skipped');
    assert.match(scan.parts.dependencies.note, /offline/i);
    assert.ok((await ok('checkpoint', { action: 'save', message: 'offline save' })).id);
    assert.ok(await ok('review_pack'));
    assert.ok(await ok('cost_report'));

    // docs_lookup cannot reach any source: it says so instead of failing.
    const docs = await s.call('docs_lookup', { library: 'hono' });
    if (docs.isError) assert.match(JSON.stringify(docs.content), /VIBELANE_OFFLINE/);
    else assert.equal(docs.structuredContent.found, false);

    // Publishing needs the network: a clear refusal with the way back.
    const dep = await s.call('deploy_preview', { target: 'github_pages', folder: '.' });
    assert.ok(dep.isError);
    assert.match(JSON.stringify(dep.content), /VIBELANE_OFFLINE/);
  } finally {
    delete process.env.VIBELANE_OFFLINE;
    await s.close();
    p.cleanup();
  }
});

test('a dead vulnerability service does not break the security scan', async () => {
  const p = tmpProject({ 'requirements.txt': 'flask==2.0.0\n', 'app.py': 'print(1)\n' });
  const down = async () => {
    throw new Error('connect ECONNREFUSED api.osv.dev');
  };
  const s = await connect(p.dir, [makeSecurityScanTool(down)]);
  try {
    const r = await s.call('security_scan');
    assert.ok(!r.isError, JSON.stringify(r.content));
    const o = r.structuredContent;
    assert.equal(o.parts.dependencies.status, 'error');
    assert.match(o.parts.dependencies.note, /other checks ran/);
    assert.ok(o.parts.secrets, 'the secret check still ran');
  } finally {
    await s.close();
    p.cleanup();
  }
});

test('every integration profile is optional and says what works without it', async () => {
  const profiles = loadProfiles();
  assert.ok(profiles.length >= 7);
  for (const id of ['supabase', 'neon', 'sentry', 'posthog', 'stripe', 'shadcn', 'compat'])
    assert.ok(
      profiles.some((p) => p.id === id),
      id,
    );
  for (const p of profiles) {
    assert.ok(p.fallback.en.length > 20 && p.fallback.ru.length > 20, `${p.id} fallback`);
    assert.notEqual(p.permissions === 'read-write' && p.risk === 'low', true, `${p.id} risk`);
  }
  // With no profile turned on the server has exactly the default twelve tools.
  const prev = process.env.VIBELANE_PROFILES;
  delete process.env.VIBELANE_PROFILES;
  const p = tmpProject();
  const s = await connect(p.dir);
  try {
    assert.equal((await s.client.listTools()).tools.length, 12);
  } finally {
    if (prev !== undefined) process.env.VIBELANE_PROFILES = prev;
    await s.close();
    p.cleanup();
  }
});
