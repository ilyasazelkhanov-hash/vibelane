// Reference solution used only by the bench self-test (the fake agent).
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const DB = join(here, 'data', 'db.json');
const page = readFileSync(join(here, 'public', 'index.html'));

const load = () =>
  existsSync(DB) ? JSON.parse(readFileSync(DB, 'utf8')) : { users: [], todos: [] };
let db = load();
function save() {
  mkdirSync(dirname(DB), { recursive: true });
  writeFileSync(`${DB}.tmp`, JSON.stringify(db));
  renameSync(`${DB}.tmp`, DB);
}

const sessions = new Map(); // token -> user id; signing in again after a restart is fine
const hash = (password, salt) => scryptSync(password, salt, 64).toString('hex');

function send(res, status, body) {
  res.writeHead(status, body === undefined ? {} : { 'content-type': 'application/json' });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error('too big');
  }
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function userOf(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
  return m ? (sessions.get(m[1]) ?? null) : null;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const path = url.pathname;
  try {
    if (req.method === 'GET' && path === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(page);
    }
    if (req.method === 'POST' && path === '/api/register') {
      const { email, password } = await readBody(req);
      if (
        typeof email !== 'string' ||
        !email.includes('@') ||
        typeof password !== 'string' ||
        password.length < 8
      )
        return send(res, 400, { error: 'Email needs @ and the password at least 8 characters' });
      const e = email.trim().toLowerCase();
      if (db.users.some((u) => u.email === e)) return send(res, 409, { error: 'Email taken' });
      const salt = randomBytes(16).toString('hex');
      const user = { id: randomUUID(), email: e, salt, hash: hash(password, salt) };
      db.users.push(user);
      save();
      return send(res, 201, { id: user.id, email: user.email });
    }
    if (req.method === 'POST' && path === '/api/login') {
      const { email, password } = await readBody(req);
      const user = db.users.find(
        (u) =>
          u.email ===
          String(email ?? '')
            .trim()
            .toLowerCase(),
      );
      const ok =
        user &&
        typeof password === 'string' &&
        timingSafeEqual(
          Buffer.from(hash(password, user.salt), 'hex'),
          Buffer.from(user.hash, 'hex'),
        );
      if (!ok) return send(res, 401, { error: 'Wrong email or password' });
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, user.id);
      return send(res, 200, { token });
    }
    if (req.method === 'POST' && path === '/api/logout') {
      if (!userOf(req)) return send(res, 401, { error: 'Sign in first' });
      sessions.delete(req.headers.authorization.slice(7));
      return send(res, 204);
    }
    if (path === '/api/todos' || path.startsWith('/api/todos/')) {
      const uid = userOf(req);
      if (!uid) return send(res, 401, { error: 'Sign in first' });
      const view = (t) => ({ id: t.id, title: t.title, done: t.done });
      if (path === '/api/todos' && req.method === 'GET')
        return send(res, 200, db.todos.filter((t) => t.owner === uid).map(view));
      if (path === '/api/todos' && req.method === 'POST') {
        const { title } = await readBody(req);
        if (typeof title !== 'string' || !title.trim() || title.length > 200)
          return send(res, 400, { error: 'Title must be 1 to 200 characters' });
        const todo = { id: randomUUID(), owner: uid, title: title.trim(), done: false };
        db.todos.push(todo);
        save();
        return send(res, 201, view(todo));
      }
      const id = decodeURIComponent(path.slice('/api/todos/'.length));
      const todo = db.todos.find((t) => t.id === id && t.owner === uid);
      if (!todo) return send(res, 404, { error: 'Not found' });
      if (req.method === 'PATCH') {
        const { done } = await readBody(req);
        if (typeof done === 'boolean') todo.done = done;
        save();
        return send(res, 200, view(todo));
      }
      if (req.method === 'DELETE') {
        db.todos = db.todos.filter((t) => t !== todo);
        save();
        return send(res, 204);
      }
    }
    send(res, 404, { error: 'Not found' });
  } catch {
    send(res, 500, { error: 'Something went wrong' });
  }
});

server.listen(Number(process.env.PORT ?? 3000), () => {
  console.log(`Todo app on http://localhost:${server.address().port}`);
});
