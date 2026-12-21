// Team server (mode 3): sign-in with invite codes, OAuth 2.1 + PKCE, tokens, people list, per-person folders.
import './helpers.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer as netServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

process.env.VIBELANE_DATA_DIR = mkdtempSync(join(tmpdir(), 'vibelane-team-'));
const { startTeamServer, publicUrl } = await import('../dist/hosted/app.js');
const store = await import('../dist/hosted/store.js');

const freePort = () =>
  new Promise((ok) => {
    const s = netServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });

const CB = 'http://127.0.0.1:9/callback';
const pkce = () => {
  const verifier = randomBytes(48).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

async function start(extra = {}) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const s = await startTeamServer({ port, host: '127.0.0.1', base, ...extra });
  const post = (path, body, headers = {}) =>
    fetch(base + path, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: typeof body === 'string' ? body : new URLSearchParams(body).toString(),
    });
  async function registerClient() {
    const r = await fetch(`${base}/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: [CB], client_name: 'Test app' }),
    });
    assert.equal(r.status, 201);
    return (await r.json()).client_id;
  }
  /** Opens the sign-in page: returns the hidden request id and the binding cookie. */
  async function openSignIn(clientId, challenge, extraParams = {}) {
    const q = new URLSearchParams({
      client_id: clientId,
      redirect_uri: CB,
      response_type: 'code',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'xyz',
      resource: `${base}/mcp`,
      ...extraParams,
    });
    const r = await fetch(`${base}/authorize?${q}`, { redirect: 'manual' });
    if (r.status !== 200) return { response: r };
    const html = await r.text();
    const rid = /name="rid" value="([^"]+)"/.exec(html)[1];
    const cookie = r.headers.get('set-cookie').split(';')[0];
    return { rid, cookie, html };
  }
  /** The whole connect flow; returns tokens. */
  async function connectAs(code) {
    const clientId = await registerClient();
    const { verifier, challenge } = pkce();
    const { rid, cookie } = await openSignIn(clientId, challenge);
    const r = await post('/signin', { rid, code }, { cookie });
    assert.equal(r.status, 302, await r.text());
    const to = new URL(r.headers.get('location'));
    assert.equal(to.searchParams.get('state'), 'xyz');
    assert.equal(to.searchParams.get('iss'), base);
    const tr = await post('/token', {
      grant_type: 'authorization_code',
      code: to.searchParams.get('code'),
      code_verifier: verifier,
      client_id: clientId,
      redirect_uri: CB,
      resource: `${base}/mcp`,
    });
    assert.equal(tr.status, 200);
    return { clientId, ...(await tr.json()) };
  }
  async function mcpClient(accessToken) {
    const client = new Client({ name: 'team-test', version: '0.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${accessToken}` } },
      }),
    );
    return client;
  }
  return {
    ...s,
    base,
    post,
    registerClient,
    openSignIn,
    connectAs,
    mcpClient,
    close: () => new Promise((ok) => s.server.close(ok)),
  };
}

test('publicUrl accepts an https origin and refuses paths and plain http', () => {
  assert.equal(publicUrl('https://team.example.com/'), 'https://team.example.com');
  assert.equal(publicUrl('http://localhost:8787'), 'http://localhost:8787');
  assert.throws(() => publicUrl('http://team.example.com'), /https/);
  assert.throws(() => publicUrl('https://team.example.com/mcp'), /path|пути/);
  assert.throws(() => publicUrl(undefined), /PUBLIC_URL/);
});

test('discovery documents point apps to the sign-in server', async () => {
  const s = await start();
  try {
    const prm = await (await fetch(`${s.base}/.well-known/oauth-protected-resource/mcp`)).json();
    assert.equal(prm.resource, `${s.base}/mcp`);
    assert.deepEqual(
      prm.authorization_servers.map((x) => x.replace(/\/$/, '')),
      [s.base],
    );
    const as = await (await fetch(`${s.base}/.well-known/oauth-authorization-server`)).json();
    assert.equal(as.token_endpoint, `${s.base}/token`);
    assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
    assert.equal(as.client_id_metadata_document_supported, true);
    assert.equal(as.authorization_response_iss_parameter_supported, true);
    const unauth = await fetch(`${s.base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(unauth.status, 401);
    assert.match(unauth.headers.get('www-authenticate'), /resource_metadata=/);
    const health = await (await fetch(`${s.base}/health`)).json();
    assert.equal(health.ok, true);
  } finally {
    await s.close();
  }
});

test('an invite code signs a person in once; tools run inside their own folder', async () => {
  const s = await start();
  try {
    const p = store.addPerson('Анна Тест');
    const { code } = store.newInvite(p.id);
    const t = await s.connectAs(code);
    assert.match(t.access_token, /^vla_/);
    assert.equal(t.expires_in, 3600);
    const client = await s.mcpClient(t.access_token);
    const tools = await client.listTools();
    assert.equal(tools.tools.length, 12);
    const spec = await client.callTool({ name: 'spec_check', arguments: {} });
    assert.equal(spec.structuredContent.status, 'missing');
    const escape = await client.callTool({
      name: 'spec_check',
      arguments: { path: '../../access.json' },
    });
    assert.equal(escape.isError, true);
    await client.close();
    assert.ok(existsSync(join(process.env.VIBELANE_DATA_DIR, 'people', p.id)));
    // The same code does not work twice.
    const clientId = await s.registerClient();
    const { rid, cookie } = await s.openSignIn(clientId, pkce().challenge);
    const again = await s.post('/signin', { rid, code }, { cookie });
    assert.equal(again.status, 200);
    assert.match(await again.text(), /did not work/);
  } finally {
    await s.close();
  }
});

test('the sign-in page closes after 5 wrong codes and needs its own cookie', async () => {
  const s = await start();
  try {
    const p = store.addPerson('Lock Test');
    const { code } = store.newInvite(p.id);
    const clientId = await s.registerClient();
    const { rid, cookie } = await s.openSignIn(clientId, pkce().challenge);
    const noCookie = await s.post('/signin', { rid, code });
    assert.equal(noCookie.status, 400);
    for (let i = 0; i < 5; i++) {
      const r = await s.post('/signin', { rid, code: `VL-WRONG-CODE-${i}0000` }, { cookie });
      assert.equal(r.status, 200);
    }
    const locked = await s.post('/signin', { rid, code }, { cookie });
    assert.equal(locked.status, 429);
  } finally {
    await s.close();
  }
});

test('PKCE, redirect and resource checks', async () => {
  const s = await start();
  try {
    const p = store.addPerson('Pkce Test');
    const { code } = store.newInvite(p.id);
    const clientId = await s.registerClient();
    const bad = await s.openSignIn(clientId, pkce().challenge, {
      resource: 'https://evil.example/mcp',
    });
    assert.equal(bad.response.status, 302);
    assert.equal(
      new URL(bad.response.headers.get('location')).searchParams.get('error'),
      'invalid_target',
    );
    const wrongRedirect = await s.openSignIn(clientId, pkce().challenge, {
      redirect_uri: 'https://evil.example/cb',
    });
    assert.equal(wrongRedirect.response.status, 400);
    const noPkce = await s.openSignIn(clientId, '');
    assert.equal(
      new URL(noPkce.response.headers.get('location')).searchParams.get('error'),
      'invalid_request',
    );
    const { challenge } = pkce();
    const { rid, cookie } = await s.openSignIn(clientId, challenge);
    const r = await s.post('/signin', { rid, code }, { cookie });
    const authCode = new URL(r.headers.get('location')).searchParams.get('code');
    const wrongVerifier = await s.post('/token', {
      grant_type: 'authorization_code',
      code: authCode,
      code_verifier: pkce().verifier,
      client_id: clientId,
    });
    assert.equal(wrongVerifier.status, 400);
    assert.equal((await wrongVerifier.json()).error, 'invalid_grant');
    const badReg = await fetch(`${s.base}/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: ['javascript:alert(1)'] }),
    });
    assert.equal(badReg.status, 400);
    const httpReg = await fetch(`${s.base}/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ redirect_uris: ['http://evil.example/cb'] }),
    });
    assert.equal(httpReg.status, 400);
  } finally {
    await s.close();
  }
});

test('refresh tokens rotate; an old one coming back drops the connection', async () => {
  const s = await start({ graceSeconds: 0 });
  try {
    const p = store.addPerson('Refresh Test');
    const t = await s.connectAs(store.newInvite(p.id).code);
    const refresh = (rt) =>
      s.post('/token', { grant_type: 'refresh_token', refresh_token: rt, client_id: t.clientId });
    const r1 = await refresh(t.refresh_token);
    assert.equal(r1.status, 200);
    const t1 = await r1.json();
    assert.notEqual(t1.refresh_token, t.refresh_token);
    await new Promise((ok) => setTimeout(ok, 20));
    const reused = await refresh(t.refresh_token);
    assert.equal(reused.status, 400);
    // The connection is gone: even the newest refresh token and the access token stop working.
    assert.equal((await refresh(t1.refresh_token)).status, 400);
    const call = await fetch(`${s.base}/mcp`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${t1.access_token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    assert.equal(call.status, 401);
  } finally {
    await s.close();
  }
});

test('removing a person cuts access at once; a made-up token and a foreign origin are refused', async () => {
  const s = await start();
  try {
    const p = store.addPerson('Remove Test');
    const t = await s.connectAs(store.newInvite(p.id).code);
    const call = (token, headers = {}) =>
      fetch(`${s.base}/mcp`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...headers,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
    assert.equal((await call(t.access_token, { origin: 'https://evil.example' })).status, 403);
    const forged = t.access_token.replace(/\.[\w-]+$/, '.AAAA');
    assert.equal((await call(forged)).status, 401);
    store.setPersonActive(p.id, false);
    const after = await call(t.access_token);
    assert.equal(after.status, 401);
    assert.equal(store.listPeople().find((x) => x.id === p.id).connections.length, 0);
    assert.throws(() => store.newInvite(p.id), /no access|закрыт/);
  } finally {
    await s.close();
  }
});

test('apps can sign in with a client ID metadata document (CIMD)', async () => {
  const id = 'https://app.example.com/oauth/client.json';
  const fetched = [];
  const s = await start({
    publicGet: async (url) => {
      fetched.push(url);
      return {
        status: 200,
        body: JSON.stringify({ client_id: id, client_name: 'CIMD App', redirect_uris: [CB] }),
      };
    },
  });
  try {
    const p = store.addPerson('Cimd Test');
    const { code } = store.newInvite(p.id);
    const { verifier, challenge } = pkce();
    const { rid, cookie, html } = await s.openSignIn(id, challenge);
    assert.match(html, /CIMD App/);
    const r = await s.post('/signin', { rid, code }, { cookie });
    const authCode = new URL(r.headers.get('location')).searchParams.get('code');
    const tr = await s.post('/token', {
      grant_type: 'authorization_code',
      code: authCode,
      code_verifier: verifier,
      client_id: id,
    });
    assert.equal(tr.status, 200);
    assert.deepEqual(fetched, [id]);
  } finally {
    await s.close();
  }
});

test('people list: names are unique, deleting needs a closed access first', () => {
  const p = store.addPerson('Uniq Name');
  assert.throws(() => store.addPerson('  uniq   name '), /already/);
  assert.throws(() => store.addPerson('<script>'), /Bad name|Имя/);
  assert.throws(() => store.deletePerson(p.id), /Close the access/);
  store.setPersonActive(p.id, false);
  store.deletePerson(p.id);
  assert.equal(
    store.listPeople().some((x) => x.id === p.id),
    false,
  );
  const raw = JSON.stringify(store.db());
  assert.doesNotMatch(raw, /VL-[0-9A-F]{5}/, 'invite codes are stored only as hashes');
});

test.after(() =>
  rmSync(process.env.VIBELANE_DATA_DIR, { recursive: true, force: true, maxRetries: 3 }),
);
