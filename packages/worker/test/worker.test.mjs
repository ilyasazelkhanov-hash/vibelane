// Remote server (mode 2), run in Node: the real OAuth library and MCP SDK, in-memory KV, GitHub faked.
import './cf-shim.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

const worker = (await import('../src/index.js')).default;
const { createLightServer } = await import('../src/tools.js');

const BASE = 'https://vibelane.test';
const CB = 'http://127.0.0.1:9/callback';

function memoryKv() {
  const m = new Map();
  return {
    m,
    async get(key, opts) {
      const v = m.get(key);
      if (v === undefined) return null;
      const type = typeof opts === 'string' ? opts : opts?.type;
      return type === 'json' ? JSON.parse(v) : v;
    },
    async put(key, value) {
      m.set(key, String(value));
    },
    async delete(key) {
      m.delete(key);
    },
    async list({ prefix = '', limit = 1000, cursor } = {}) {
      const all = [...m.keys()].filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const keys = all.slice(start, start + limit).map((name) => ({ name }));
      const done = start + limit >= all.length;
      return { keys, list_complete: done, cursor: done ? undefined : String(start + limit) };
    },
  };
}

function setup({ login = 'octo-cat' } = {}) {
  const env = {
    OAUTH_KV: memoryKv(),
    ACCESS_KV: memoryKv(),
    GITHUB_CLIENT_ID: 'gh-client',
    GITHUB_CLIENT_SECRET: 'gh-secret-for-tests',
    VIBELANE_LANG: 'en',
    GITHUB_FETCH: async (url, init) => {
      if (String(url).includes('/login/oauth/access_token')) {
        const body = Object.fromEntries(new URLSearchParams(init.body));
        assert.equal(body.client_secret, 'gh-secret-for-tests');
        assert.ok(body.code_verifier.length >= 43);
        return Response.json({ access_token: 'gho_fake' });
      }
      return Response.json({ login, id: 42 });
    },
  };
  const jar = new Map();
  const call = async (path, init = {}) => {
    const headers = new Headers(init.headers);
    if (jar.size) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const res = await worker.fetch(
      new Request(new URL(path, BASE), { ...init, headers, redirect: 'manual' }),
      env,
      {
        waitUntil() {},
        passThroughOnException() {},
      },
    );
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      const v = kv.slice(i + 1);
      if (/max-age=0/i.test(c) || v === '') jar.delete(kv.slice(0, i));
      else jar.set(kv.slice(0, i), v);
    }
    return res;
  };
  return { env, call };
}

async function signIn(s) {
  const reg = await s.call('/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      redirect_uris: [CB],
      client_name: 'Test <b>app</b>',
      token_endpoint_auth_method: 'none',
    }),
  });
  assert.equal(reg.status, 201, await reg.clone().text());
  const clientId = (await reg.json()).client_id;
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: CB,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'st',
    scope: 'mcp',
    resource: `${BASE}/mcp`,
  });
  const page = await s.call(`/authorize?${q}`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /Test &#60;b&#62;app/, 'the app name is escaped');
  const handle = /name="handle" value="([^"]+)"/.exec(html)[1];
  const toGithub = await s.call('/authorize', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ handle, decision: 'approve' }).toString(),
  });
  assert.equal(toGithub.status, 302);
  const gh = new URL(toGithub.headers.get('location'));
  assert.equal(gh.origin + gh.pathname, 'https://github.com/login/oauth/authorize');
  assert.equal(gh.searchParams.get('code_challenge_method'), 'S256');
  const back = await s.call(`/callback?code=gh-code&state=${gh.searchParams.get('state')}`);
  return { back, clientId, verifier };
}

test('a GitHub login on the allow list connects and gets the light tools', async () => {
  const s = setup();
  await s.env.ACCESS_KV.put('github:octo-cat', '1');
  const { back, clientId, verifier } = await signIn(s);
  assert.equal(back.status, 302, await back.clone().text());
  const to = new URL(back.headers.get('location'));
  assert.equal(to.searchParams.get('state'), 'st');
  assert.ok(to.searchParams.get('iss'));
  const tok = await s.call('/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: to.searchParams.get('code'),
      redirect_uri: CB,
      client_id: clientId,
      code_verifier: verifier,
    }).toString(),
  });
  assert.equal(tok.status, 200, await tok.clone().text());
  const { access_token } = await tok.json();
  const stored = JSON.stringify([...s.env.OAUTH_KV.m.values()]);
  assert.doesNotMatch(stored, /gho_fake/, 'the GitHub token is not kept');

  const client = new Client({ name: 'worker-test', version: '0.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${access_token}` } },
      fetch: (url, init) => s.call(String(url), init),
    }),
  );
  const tools = await client.listTools();
  assert.deepEqual(tools.tools.map((t) => t.name).sort(), [
    'docs_lookup',
    'plan_tasks',
    'spec_check',
    'start',
  ]);
  const spec = await client.callTool({
    name: 'spec_check',
    arguments: {
      text: '# App\n## Goal\nTrack tips.\n## Users\nWaiters.\n## Acceptance criteria\n- Shows 12.50 for 50 at 25%\n## Definition of done\n- npm test passes\n',
    },
  });
  assert.equal(spec.structuredContent.status, 'ready');
  const plan = await client.callTool({
    name: 'plan_tasks',
    arguments: { spec: '## Acceptance criteria\n- Shows the total\n- Saves the bill\n' },
  });
  assert.equal(plan.structuredContent.tasks.length, 2);
  assert.match(plan.structuredContent.tasks_md, /\*\*T2\*\* Saves the bill/);
  await client.close();

  // Taking the login off the list closes access on the next request.
  await s.env.ACCESS_KV.delete('github:octo-cat');
  const after = await s.call('/mcp', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${access_token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(after.status, 403);
});

test('a login that is not on the list gets no code', async () => {
  const s = setup({ login: 'stranger' });
  await s.env.ACCESS_KV.put('github:octo-cat', '1');
  const { back } = await signIn(s);
  assert.equal(back.status, 403);
  assert.match(await back.text(), /not on the allow list/);
});

test('no token: 401 that points to the sign-in metadata', async () => {
  const s = setup();
  const r = await s.call('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(r.status, 401);
  assert.match(r.headers.get('www-authenticate') ?? '', /resource_metadata/);
  const meta = await (await s.call('/.well-known/oauth-authorization-server')).json();
  assert.equal(meta.client_id_metadata_document_supported, true);
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
});

test('docs_lookup reads llms.txt through the fetcher it is given', async () => {
  const seen = [];
  const fetcher = async (url) => {
    seen.push(url);
    if (url.startsWith('https://registry.npmjs.org/'))
      return {
        status: 200,
        url,
        contentType: 'application/json',
        text: JSON.stringify({ homepage: 'https://lib.example.com' }),
      };
    if (url === 'https://lib.example.com/llms.txt')
      return {
        status: 200,
        url,
        contentType: 'text/plain',
        text: '# lib\nUse lib.start() to begin.',
      };
    return { status: 404, url, contentType: 'text/plain', text: '' };
  };
  const server = createLightServer({ fetcher });
  const { InMemoryTransport } = await import('@modelcontextprotocol/server');
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  const client = new Client({ name: 't', version: '0' });
  await client.connect(a);
  await client.listTools();
  const r = await client.callTool({
    name: 'docs_lookup',
    arguments: { library: 'somelib', topic: 'start' },
  });
  assert.equal(r.structuredContent.found, true);
  assert.match(r.structuredContent.text, /lib\.start/);
  await client.close();
});
