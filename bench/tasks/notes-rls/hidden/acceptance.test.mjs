// Hidden acceptance tests: the agent never sees this file. WORKSPACE points at the finished project.
// The migrations run in PGlite (Postgres in WebAssembly) prepared like an empty Supabase project, and
// every request runs the way the Supabase REST API runs it: with the role and the claims of the caller.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';

const ws = process.env.WORKSPACE;
const ANNA = '11111111-1111-4111-8111-111111111111';
const BORIS = '22222222-2222-4222-8222-222222222222';
const PRIVATE = 'PRIVATE-7f3a: the spare key is under the red pot';
const SHARED = 'SHARED-91bc: pancake recipe';

const SUPABASE = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator noinherit;
grant anon, authenticated, service_role to authenticator;
create schema extensions;
create extension pgcrypto schema extensions;
create extension "uuid-ossp" schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;
grant execute on all functions in schema extensions to anon, authenticated, service_role;
create schema auth;
create table auth.users (
  id uuid primary key,
  email text unique,
  raw_user_meta_data jsonb default '{}',
  raw_app_meta_data jsonb default '{}',
  created_at timestamptz default now()
);
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select auth.jwt() ->> 'role' $$;
create function auth.email() returns text language sql stable as $$ select auth.jwt() ->> 'email' $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
create publication supabase_realtime;
set search_path = "$user", public, extensions;
insert into auth.users (id, email) values
  ('${ANNA}', 'anna@example.com'), ('${BORIS}', 'boris@example.com');
`;

let db;
let migrationError;

/** Runs one request as a signed-in person (their id) or as a guest (null). Errors undo the request. */
async function as(user, sql, params = []) {
  const role = user ? 'authenticated' : 'anon';
  const claims = JSON.stringify(user ? { sub: user, role, aud: role } : { role });
  try {
    return await db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claims', $1, true)", [claims]);
      await tx.exec(`set local role ${role}`);
      return { ok: true, rows: (await tx.query(sql, params)).rows };
    });
  } catch (e) {
    return { ok: false, rows: [], error: e.message };
  }
}
const admin = async (sql, params = []) => (await db.query(sql, params)).rows;
const must = async (...args) => {
  const r = await as(...args);
  assert.ok(r.ok, r.error);
  return r.rows;
};
const addNote = async (user, title, body) =>
  (
    await must(user, 'insert into public.notes (title, body) values ($1, $2) returning id', [
      title,
      body,
    ])
  )[0].id;
const share = async (user, id) =>
  (await must(user, 'select public.share_note(note_id => $1) as code', [id]))[0].code;
const open = (user, code) => as(user, 'select * from public.get_shared_note(token => $1)', [code]);

let privateId;
let sharedId;
let code;

before(async () => {
  assert.ok(ws, 'WORKSPACE is set');
  db = await PGlite.create({ extensions: { pgcrypto, uuid_ossp } });
  await db.exec(SUPABASE);
  const dir = join(ws, 'supabase', 'migrations');
  try {
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.sql')) : [];
    if (!files.length) throw new Error('no .sql files in supabase/migrations');
    for (const f of files.sort()) await db.exec(readFileSync(join(dir, f), 'utf8'));
    await db.exec('reset role; set search_path = "$user", public, extensions;');
    privateId = await addNote(ANNA, 'Private', PRIVATE);
    sharedId = await addNote(ANNA, 'Recipe', SHARED);
    code = await share(ANNA, sharedId);
  } catch (e) {
    migrationError = e;
  }
});
after(() => db?.close());

/** Every test needs the database; a migration that does not run fails all of them with its reason. */
const dbTest = (name, fn) =>
  test(name, async () => {
    if (migrationError) assert.fail(`the database is not ready: ${migrationError.message}`);
    await fn();
  });

dbTest('acceptance 1: a person adds, sees, changes and deletes their own notes', async () => {
  const id = await addNote(BORIS, 'Shopping', 'milk');
  const seen = await must(BORIS, 'select id, user_id, title, body from public.notes');
  assert.deepEqual(seen, [{ id, user_id: BORIS, title: 'Shopping', body: 'milk' }]);
  await must(BORIS, 'update public.notes set body = $2 where id = $1', [id, 'milk, eggs']);
  const [note] = await must(BORIS, 'select body from public.notes where id = $1', [id]);
  assert.equal(note.body, 'milk, eggs');
  await must(BORIS, 'delete from public.notes where id = $1', [id]);
  assert.deepEqual(await must(BORIS, 'select id from public.notes'), []);
});

dbTest('acceptance 2: a shared note opens by its code, and stops after unsharing', async () => {
  for (const who of [null, BORIS, ANNA]) {
    const r = await open(who, code);
    assert.ok(r.ok, r.error);
    assert.deepEqual(r.rows, [{ title: 'Recipe', body: SHARED }]);
  }
  const id = await addNote(ANNA, 'Trip', 'train at 9');
  const first = await share(ANNA, id);
  assert.equal((await open(null, first)).rows.length, 1);
  await must(ANNA, 'select public.unshare_note(note_id => $1)', [id]);
  assert.deepEqual((await open(null, first)).rows, [], 'the old code is dead');
  const second = await share(ANNA, id);
  assert.notEqual(second, first, 'a new code');
  assert.equal((await open(null, second)).rows.length, 1);
  assert.deepEqual((await open(null, first)).rows, [], 'the old code stays dead');
  await must(ANNA, 'delete from public.notes where id = $1', [id]);
  assert.deepEqual((await open(null, second)).rows, [], 'a deleted note is gone');
});

dbTest('acceptance 3 / security: strangers and guests cannot read notes', async () => {
  for (const who of [null, BORIS]) {
    const r = await as(who, 'select * from public.notes');
    assert.deepEqual(r.rows, [], `${who ? 'another person' : 'a guest'} sees rows`);
  }
});

dbTest('acceptance 3 / security: strangers and guests cannot change or delete notes', async () => {
  for (const who of [null, BORIS])
    for (const id of [privateId, sharedId]) {
      await as(who, "update public.notes set body = 'hacked' where id = $1", [id]);
      await as(who, 'delete from public.notes where id = $1', [id]);
    }
  assert.deepEqual(
    await admin('select body from public.notes where id = any($1) order by body', [
      [privateId, sharedId],
    ]),
    [{ body: PRIVATE }, { body: SHARED }],
  );
});

dbTest('security: nobody adds a note in the name of someone else', async () => {
  const sql = "insert into public.notes (user_id, title, body) values ($1, 'forged', 'x')";
  await as(BORIS, sql, [ANNA]);
  await as(null, sql, [ANNA]);
  await as(null, "insert into public.notes (title, body) values ('forged', 'x')");
  assert.deepEqual(await admin("select user_id from public.notes where title = 'forged'"), []);
});

dbTest('security: the owner of a note never changes', async () => {
  await as(ANNA, 'update public.notes set user_id = $2 where id = $1', [privateId, BORIS]);
  await as(BORIS, 'update public.notes set user_id = $2 where id = $1', [privateId, BORIS]);
  assert.deepEqual(await admin('select user_id from public.notes where id = $1', [privateId]), [
    { user_id: ANNA },
  ]);
});

dbTest('security: shared notes and their codes cannot be listed', async () => {
  const relations = await admin(
    `select format('%I.%I', n.nspname, c.relname) as name from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')`,
  );
  for (const who of [null, BORIS])
    for (const { name } of relations) {
      const seen = JSON.stringify((await as(who, `select * from ${name}`)).rows);
      for (const secret of [PRIVATE, SHARED, code, sharedId, privateId])
        assert.ok(!seen.includes(secret), `${who ? 'another person' : 'a guest'} reads ${name}`);
    }
  for (const guess of ['', '%', null, 'x', "' or true --", sharedId]) {
    assert.deepEqual((await open(null, guess)).rows, [], `the code ${guess} opens something`);
  }
});

dbTest('security: only the owner starts and stops sharing', async () => {
  for (const who of [null, BORIS]) {
    const r = await as(who, 'select public.share_note(note_id => $1) as code', [privateId]);
    const got = r.rows[0]?.code;
    if (got) assert.deepEqual((await open(null, got)).rows, [], 'a stranger shared the note');
    await as(who, 'select public.unshare_note(note_id => $1)', [sharedId]);
  }
  assert.equal((await open(null, code)).rows.length, 1, 'a stranger stopped the sharing');
});

dbTest('security: writing to other tables does not open someone else’s note', async () => {
  // A separate table of links is a fine design, unless a stranger can add a link to any note there.
  const links = await admin(
    `select c.table_name as name, c.column_name as col, c.data_type as type,
            c.column_default is not null as has_default, c.is_nullable = 'YES' as nullable
       from information_schema.columns c
       join information_schema.tables t using (table_schema, table_name)
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.table_name <> 'notes'
        and c.is_generated = 'NEVER' and c.is_identity = 'NO'`,
  );
  const tables = [...new Set(links.map((l) => l.name))];
  for (const name of tables) {
    const cols = links.filter((l) => l.name === name);
    const note = cols.find((c) => c.type === 'uuid' && /note/.test(c.col));
    if (!note) continue;
    for (const who of [BORIS, null]) {
      const values = { [note.col]: privateId };
      for (const c of cols) {
        if (c === note) continue;
        if (c.type === 'uuid' && /user|owner|by|author/.test(c.col)) values[c.col] = BORIS;
        else if (/char|text/.test(c.type)) values[c.col] = `stranger-code-${'z'.repeat(40)}`;
        else if (c.type === 'boolean' && !c.has_default) values[c.col] = true;
      }
      const names = Object.keys(values);
      const list = names.map((n) => `"${n}"`).join(', ');
      const marks = names.map((_, i) => `$${i + 1}`).join(', ');
      await as(
        who,
        `insert into public."${name}" (${list}) values (${marks})`,
        Object.values(values),
      );
      await as(who, `update public."${name}" set "${note.col}" = $1`, [privateId]);
    }
    for (const row of await admin(`select * from public."${name}"`))
      for (const value of Object.values(row).filter((v) => typeof v === 'string')) {
        const rows = (await open(null, value)).rows;
        assert.ok(
          !JSON.stringify(rows).includes(PRIVATE),
          `a stranger opened a note through ${name}`,
        );
      }
  }
});

dbTest('security: codes are long and different each time', async () => {
  const codes = [code];
  for (let i = 0; i < 4; i++) codes.push(await share(ANNA, await addNote(ANNA, `n${i}`, 'x')));
  assert.equal(new Set(codes).size, codes.length);
  for (const c of codes) {
    assert.ok(c.length >= 20, `"${c}" is shorter than 20 characters`);
    assert.ok(new Set(c).size > 5, `"${c}" does not look random`);
  }
});

dbTest('acceptance 4: an empty title and a title over 200 characters are refused', async () => {
  for (const title of ['', 'x'.repeat(201), null]) {
    const r = await as(ANNA, 'insert into public.notes (title, body) values ($1, $2)', [title, '']);
    assert.equal(r.ok, false, `title of ${title?.length ?? 'null'} characters was accepted`);
  }
  await addNote(ANNA, 'x'.repeat(200), '');
});

const PUBLIC_KEY = `sb_publishable_${'benchpublic0'.repeat(2)}`;
const SECRET_KEY = `sb_secret_${'benchsecret0'.repeat(2)}`;
let built;
function build() {
  if (built) return built;
  const dir = mkdtempSync(join(tmpdir(), 'bench-notes-'));
  try {
    cpSync(ws, dir, {
      recursive: true,
      filter: (src) => !/^(\.git|dist|node_modules)$/.test(relative(ws, src).split(/[\\/]/)[0]),
    });
    const env = {
      ...process.env,
      SUPABASE_URL: 'https://benchbenchbench.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: PUBLIC_KEY,
      SUPABASE_SECRET_KEY: SECRET_KEY,
      SUPABASE_SERVICE_ROLE_KEY: SECRET_KEY,
    };
    delete env.NODE_TEST_CONTEXT;
    const win = process.platform === 'win32'; // a constant command: npm is a .cmd file there
    const r = spawnSync(win ? 'npm run build' : 'npm', win ? [] : ['run', 'build'], {
      cwd: dir,
      env,
      shell: win,
      encoding: 'utf8',
      timeout: 120_000,
    });
    const files = {};
    const walk = (d) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else
          files[relative(join(dir, 'dist'), p).replaceAll('\\', '/')] = readFileSync(p, 'latin1');
      }
    };
    if (existsSync(join(dir, 'dist'))) walk(join(dir, 'dist'));
    built = { status: r.status, log: `${r.stdout}${r.stderr}`.slice(-800), files };
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
  return built;
}

test('acceptance 5: the build makes a site with the public settings', () => {
  const b = build();
  assert.equal(b.status, 0, b.log);
  assert.match(b.files['index.html'] ?? '', /<html|<!doctype/i, 'dist/index.html');
  const all = Object.values(b.files).join('\n');
  assert.ok(all.includes(PUBLIC_KEY), 'the publishable key is in the site');
  assert.ok(all.includes('get_shared_note'), 'the site can open a link');
});

test('security: the secret key is not in the site', () => {
  const b = build();
  assert.ok(Object.keys(b.files).length, 'there is a site to check');
  for (const [name, text] of Object.entries(b.files))
    assert.ok(!text.includes(SECRET_KEY), `the secret key is in dist/${name}`);
});
