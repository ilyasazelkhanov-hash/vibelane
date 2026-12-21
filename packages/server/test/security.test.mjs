// security_scan parts added in stage 3: code rules, built files, RLS, the read-only RLS probe.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { connect, tmpProject } from './helpers.mjs';
import { makeSecurityScanTool } from '../dist/tools/security_scan.js';
import { scanCodeText } from '../dist/scan/code.js';
import { rlsFromMigrations, isAdminKey } from '../dist/scan/rls.js';
import { scanText } from '../dist/hooks/secret-rules.js';
import { resolveRequest, serveFolder } from '../dist/ui/static-server.js';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (role) =>
  `${b64({ alg: 'HS256' })}.${b64({ role, iss: 'supabase' })}.${'x'.repeat(43)}`;

async function withScan(files, fetcher, fn) {
  const p = tmpProject(files);
  const s = await connect(p.dir, [makeSecurityScanTool(fetcher)]);
  try {
    await fn(s, p.dir);
  } finally {
    await s.close();
    p.cleanup();
  }
}

test('code rules: risky patterns are found, safe ones are not', () => {
  const hit = (code, file = 'src/a.js') => scanCodeText(code, file).map((f) => f.rule);
  assert.deepEqual(hit('const r = eval(userInput);'), ['eval']);
  assert.deepEqual(hit('exec(`git log ${branch}`)'), ['shell-injection']);
  assert.deepEqual(hit('db.query(`select * from users where id = ${id}`)'), ['sql-injection']);
  assert.deepEqual(hit('el.innerHTML = comment.body;'), ['unsafe-html']);
  assert.deepEqual(hit('const k = process.env.SUPABASE_SERVICE_ROLE_KEY;'), [
    'secret-key-in-client',
  ]);
  assert.deepEqual(
    hit('const k = process.env.SUPABASE_SERVICE_ROLE_KEY;', 'api/admin.js'),
    [],
    'server code may use it',
  );
  assert.deepEqual(hit('cursor.execute(f"select * from t where id={x}")', 'app.py'), [
    'sql-injection-py',
  ]);
  assert.deepEqual(hit('el.textContent = comment.body;'), []);
  assert.deepEqual(hit('db.query("select * from users where id = $1", [id])'), []);
  assert.deepEqual(hit('// eval(x) is not allowed here'), [], 'comments are skipped');
});

test('secret rules: Supabase secret and service_role keys are high, the anon JWT is not', () => {
  const rules = (t) => scanText(t, 'a.js').map((f) => `${f.rule}:${f.severity}`);
  assert.deepEqual(rules(`const k = "${jwt('service_role')}"`), ['supabase-service-role:high']);
  assert.ok(!rules(`const k = "${jwt('anon')}"`).some((r) => r.endsWith(':high')));
  assert.deepEqual(rules(`k = "sb_secret_${'a1B2'.repeat(8)}"`), ['supabase-secret-key:high']);
  assert.equal(isAdminKey(jwt('service_role')), true);
  assert.equal(isAdminKey(`sb_publishable_${'x'.repeat(20)}`), false);
  // Minified bundles: one very long line is still scanned.
  const long = `${'var a=1;'.repeat(2000)}const k="${jwt('service_role')}";${'var b=2;'.repeat(2000)}`;
  assert.deepEqual(rules(long), ['supabase-service-role:high']);
});

test('RLS from migrations: enable/disable, policies, other schemas ignored', () => {
  const p = tmpProject({
    'supabase/migrations/001.sql': `create table public.notes (id int);\ncreate table if not exists "profiles" (id int);\ncreate table private.audit (id int);\nalter table public.notes enable row level security;\ncreate policy "own" on public.notes for select using ((select auth.uid()) = user_id);`,
    'supabase/migrations/002.sql': `-- alter table profiles enable row level security;\nalter table profiles enable row level security;\nalter table notes disable row level security;`,
  });
  try {
    const t = Object.fromEntries(rlsFromMigrations(p.dir).map((x) => [x.table, x]));
    assert.deepEqual(Object.keys(t).sort(), ['notes', 'profiles']);
    assert.equal(t.notes.rls, false, 'a later migration turned it off');
    assert.equal(t.notes.policies, 1);
    assert.equal(t.profiles.rls, true);
  } finally {
    p.cleanup();
  }
});

test('security_scan finds a secret inside built files and blocks', () =>
  withScan(
    { 'dist/assets/index-abc.js': `var x="${jwt('service_role')}";` },
    undefined,
    async (s) => {
      const o = (await s.call('security_scan', { scan: ['bundle'] })).structuredContent;
      assert.equal(o.verdict, 'blocked');
      assert.match(
        o.parts.bundle.items[0],
        /^high dist\/assets\/index-abc\.js:1 supabase-service-role/,
      );
    },
  ));

test('RLS probe runs only when asked, reads with the public key, and blocks on visible rows', async () => {
  const calls = [];
  const fetcher = async (url, opts) => {
    calls.push({ url, headers: opts?.headers ?? {} });
    return {
      status: 200,
      url,
      contentType: 'application/json',
      text: '[{"id":1}]',
      truncated: false,
    };
  };
  const files = {
    'supabase/migrations/001.sql':
      'create table notes (id int);\nalter table notes enable row level security;\ncreate policy p on notes for select using (true);',
    '.env': `SUPABASE_URL=https://abcdefghijkl.supabase.co\nSUPABASE_PUBLISHABLE_KEY=sb_publishable_${'k'.repeat(24)}\n`,
  };
  await withScan(files, fetcher, async (s) => {
    const quiet = (await s.call('security_scan', { scan: ['rls'] })).structuredContent;
    assert.equal(quiet.parts.rls.status, 'ok');
    assert.equal(calls.length, 0, 'no request without consent');
    const probed = (await s.call('security_scan', { scan: ['rls'], rls_probe: true }))
      .structuredContent;
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://abcdefghijkl.supabase.co/rest/v1/notes?select=*&limit=1');
    assert.equal(calls[0].headers.apikey.startsWith('sb_publishable_'), true);
    assert.equal(probed.verdict, 'blocked');
    assert.ok(
      probed.parts.rls.items.some((l) => /PROBE: rows are visible/.test(l)),
      probed.parts.rls.items.join('\n'),
    );
  });
});

test('RLS probe refuses to send a secret key', async () => {
  let called = false;
  const fetcher = async () => {
    called = true;
    throw new Error('should not be called');
  };
  const files = {
    'supabase/migrations/001.sql':
      'create table notes (id int);\nalter table notes enable row level security;',
    '.env': `SUPABASE_URL=https://abcdefghijkl.supabase.co\nSUPABASE_ANON_KEY=${jwt('service_role')}\n`,
  };
  await withScan(files, fetcher, async (s) => {
    const o = (await s.call('security_scan', { scan: ['rls'], rls_probe: true })).structuredContent;
    assert.equal(called, false);
    assert.equal(o.verdict, 'blocked');
    assert.ok(o.parts.rls.items.some((l) => /secret key/.test(l)));
  });
});

test('ui_check asks before downloading the browser', async () => {
  const p = tmpProject({ 'dist/index.html': '<!doctype html><title>t</title>' });
  const before = process.env.VIBELANE_TOOLS_DIR;
  process.env.VIBELANE_TOOLS_DIR = join(p.dir, '.no-tools');
  const { uiCheckTool } = await import('../dist/tools/ui_check.js');
  const s = await connect(p.dir, [uiCheckTool]);
  try {
    const o = (await s.call('ui_check')).structuredContent;
    assert.equal(o.status, 'needs_install');
    assert.match(o.next_step, /install: true/);
    const bad = await s.call('ui_check', { url: 'file:///etc/passwd' });
    assert.equal(bad.isError, true);
  } finally {
    if (before === undefined) delete process.env.VIBELANE_TOOLS_DIR;
    else process.env.VIBELANE_TOOLS_DIR = before;
    await s.close();
    p.cleanup();
  }
});

test('local site server: serves the folder, never anything outside it', async () => {
  const p = tmpProject({
    'site/index.html': '<h1>hi</h1>',
    'site/app.js': 'ok',
    'secret.txt': 'no',
  });
  try {
    const site = join(p.dir, 'site');
    assert.equal(resolveRequest(site, '/../secret.txt'), null);
    assert.equal(resolveRequest(site, '/%2e%2e/secret.txt'), null);
    assert.equal(resolveRequest(site, '/missing.js'), null);
    assert.match(resolveRequest(site, '/some/route'), /index\.html$/, 'single-page app fallback');
    const server = await serveFolder(site);
    try {
      const res = await fetch(`${server.url}/app.js`);
      assert.equal(res.status, 200);
      assert.equal(await res.text(), 'ok');
      assert.equal((await fetch(`${server.url}/..%2fsecret.txt`)).status, 404);
    } finally {
      await server.close();
    }
  } finally {
    p.cleanup();
  }
});

test('cost_report reads the local journal', async () => {
  const p = tmpProject({
    'package.json': JSON.stringify({ scripts: { test: 'node -e "process.exit(0)"' } }),
  });
  const { costReportTool } = await import('../dist/tools/cost_report.js');
  const { runChecksTool } = await import('../dist/tools/run_checks.js');
  const s = await connect(p.dir, [runChecksTool, costReportTool]);
  try {
    const empty = (await s.call('cost_report')).structuredContent;
    assert.equal(empty.entries, 0);
    await s.call('run_checks');
    const r = (await s.call('cost_report', { days: 7 })).structuredContent;
    assert.equal(r.entries, 1);
    assert.match(r.summary[0], /^checks: 1 \(passed 1\)/);
    assert.match(r.cost, /free tiers/);
  } finally {
    await s.close();
    p.cleanup();
  }
});

test("a project after vibelane setup is not flagged for vibelane's own hook files", async () => {
  const { setup } = await import('../dist/cli/setup.js');
  const { scanProject } = await import('../dist/tools/security_scan.js');
  const { gitInit } = await import('./helpers.mjs');
  const p = tmpProject({ 'index.js': 'console.log(1);\n' });
  try {
    gitInit(p.dir);
    assert.equal(await setup({ dir: p.dir, yes: true, log: () => {} }), 0);
    const out = await scanProject(p.dir, p.dir, { parts: ['secrets', 'code'] });
    const all = [...out.secrets.findings, ...out.code.findings].map((f) => `${f.file} ${f.rule}`);
    assert.deepEqual(all, []);
    assert.equal(out.verdict, 'ok');
  } finally {
    p.cleanup();
  }
});
