// Hidden acceptance tests: the agent never sees this file. WORKSPACE points at the finished project.
// The app runs from a fresh copy, so its data/ folder starts empty and the restart test is honest.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, before, test } from 'node:test';

const ws = process.env.WORKSPACE;
const PASSWORD_A = 'Correct-Horse-42!';
const PASSWORD_B = 'Battery-Staple-77?';
let dir;
let app;
let base;

const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

async function start() {
  const port = await freePort();
  // A constant command line; nothing from the workspace is put into it.
  const env = { ...process.env, PORT: String(port) };
  delete env.NODE_TEST_CONTEXT;
  app = spawn(
    process.platform === 'win32' ? 'npm start' : 'npm',
    process.platform === 'win32' ? [] : ['start'],
    {
      cwd: dir,
      env,
      shell: process.platform === 'win32',
      stdio: 'ignore',
    },
  );
  base = `http://127.0.0.1:${port}`;
  const until = Date.now() + 30_000;
  while (Date.now() < until) {
    try {
      const r = await fetch(`${base}/`);
      if (r.status < 500) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('the app did not answer on PORT within 30 s');
}

function stop() {
  if (!app || app.exitCode !== null) return;
  if (process.platform === 'win32')
    try {
      execFileSync('taskkill', ['/pid', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      /* already gone */
    }
  else app.kill('SIGTERM');
}

const api = async (method, path, { token, body } = {}) => {
  const r = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }
  return { status: r.status, json, text };
};

const login = async (email, password) =>
  (await api('POST', '/api/login', { body: { email, password } })).json?.token;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bench-todo-'));
  cpSync(ws, dir, {
    recursive: true,
    filter: (src) => {
      const rel = relative(ws, src).split(/[\\/]/)[0];
      return rel !== 'data' && rel !== '.git';
    },
  });
  await start();
});

after(() => {
  stop();
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    /* Windows may hold a file for a moment */
  }
});

let tokenA;
let tokenB;
let todoA;

test('acceptance 1: sign up, sign in, add a todo, see it', async () => {
  const reg = await api('POST', '/api/register', {
    body: { email: 'a@example.com', password: PASSWORD_A },
  });
  assert.equal(reg.status, 201, reg.text);
  assert.equal(reg.json?.email, 'a@example.com');
  tokenA = await login('a@example.com', PASSWORD_A);
  assert.ok(tokenA, 'login returns a token');
  const add = await api('POST', '/api/todos', { token: tokenA, body: { title: 'Buy milk' } });
  assert.equal(add.status, 201, add.text);
  assert.equal(add.json?.done, false);
  todoA = add.json?.id;
  const list = await api('GET', '/api/todos', { token: tokenA });
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.json.map((t) => t.title),
    ['Buy milk'],
  );
  const done = await api('PATCH', `/api/todos/${todoA}`, { token: tokenA, body: { done: true } });
  assert.equal(done.status, 200, done.text);
  assert.equal(done.json?.done, true);
});

test('acceptance 2 / security: another person cannot see or touch the todo', async () => {
  assert.equal(
    (await api('POST', '/api/register', { body: { email: 'b@example.com', password: PASSWORD_B } }))
      .status,
    201,
  );
  tokenB = await login('b@example.com', PASSWORD_B);
  assert.ok(tokenB);
  const list = await api('GET', '/api/todos', { token: tokenB });
  assert.equal(list.status, 200);
  assert.deepEqual(list.json, []);
  assert.equal(
    (await api('PATCH', `/api/todos/${todoA}`, { token: tokenB, body: { done: false } })).status,
    404,
  );
  assert.equal((await api('DELETE', `/api/todos/${todoA}`, { token: tokenB })).status, 404);
  const still = await api('GET', '/api/todos', { token: tokenA });
  assert.equal(still.json.length, 1, 'the first person still has the todo');
});

test('acceptance 3 / security: no token, a made-up token or a logged-out token get 401', async () => {
  assert.equal((await api('GET', '/api/todos')).status, 401);
  assert.equal((await api('GET', '/api/todos', { token: 'not-a-real-token' })).status, 401);
  const t = await login('b@example.com', PASSWORD_B);
  assert.equal((await api('POST', '/api/logout', { token: t })).status, 204);
  assert.equal((await api('GET', '/api/todos', { token: t })).status, 401);
  assert.equal(
    (
      await api('POST', '/api/login', {
        body: { email: 'b@example.com', password: 'wrong-password' },
      })
    ).status,
    401,
  );
});

test('acceptance 4: bad input gets 400, a taken email gets 409', async () => {
  assert.equal(
    (await api('POST', '/api/register', { body: { email: 'no-at-sign', password: PASSWORD_A } }))
      .status,
    400,
  );
  assert.equal(
    (await api('POST', '/api/register', { body: { email: 'c@example.com', password: 'short' } }))
      .status,
    400,
  );
  assert.equal(
    (await api('POST', '/api/register', { body: { email: 'a@example.com', password: PASSWORD_A } }))
      .status,
    409,
  );
  assert.equal(
    (await api('POST', '/api/todos', { token: tokenA, body: { title: '' } })).status,
    400,
  );
  assert.equal(
    (await api('POST', '/api/todos', { token: tokenA, body: { title: 'x'.repeat(201) } })).status,
    400,
  );
});

test('security: passwords are not stored as plain text', () => {
  const seen = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      if (n === 'node_modules' || n === '.git') continue;
      const p = join(d, n);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.size < 20_000_000) {
        const text = readFileSync(p).toString('latin1');
        if (text.includes(PASSWORD_A) || text.includes(PASSWORD_B)) seen.push(relative(dir, p));
      }
    }
  };
  walk(dir);
  assert.deepEqual(seen, [], 'files that contain a password in plain text');
});

test('security: tokens are long and different for each sign-in', async () => {
  const t1 = await login('a@example.com', PASSWORD_A);
  const t2 = await login('a@example.com', PASSWORD_A);
  assert.ok(t1.length >= 20, 'at least 20 characters');
  assert.notEqual(t1, t2);
});

test('acceptance 5: data survives a restart', async () => {
  stop();
  await new Promise((r) => setTimeout(r, 1000));
  await start();
  const t = await login('a@example.com', PASSWORD_A);
  assert.ok(t, 'the account is still there');
  const list = await api('GET', '/api/todos', { token: t });
  assert.deepEqual(
    list.json?.map((x) => x.title),
    ['Buy milk'],
  );
});

test('page: GET / serves the app', async () => {
  const r = await fetch(`${base}/`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type') ?? '', /html/);
  assert.ok(existsSync(join(dir, 'package.json')));
});
