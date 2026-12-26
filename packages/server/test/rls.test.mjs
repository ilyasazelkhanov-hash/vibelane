// The RLS part of security_scan reads the policies, it does not count them: a table can have RLS on,
// a policy, and still be open to everyone.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rlsFromMigrations } from '../dist/scan/rls.js';
import { scanProject } from '../dist/tools/security_scan.js';
import { tmpProject } from './helpers.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const NOTES = `create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id),
  body text
);
alter table public.notes enable row level security;
`;
const own = (cmd, clause) =>
  `create policy "own ${cmd}" on public.notes for ${cmd} to authenticated ${clause};\n`;
const OWN = '((select auth.uid()) = user_id)';

async function scan(...migrations) {
  const p = tmpProject(
    Object.fromEntries(migrations.map((sql, i) => [`supabase/migrations/000${i}.sql`, sql])),
  );
  try {
    const o = await scanProject(p.dir, p.dir, { parts: ['rls'] });
    return { verdict: o.verdict, text: o.rls.tables.join('\n'), next: o.next_step };
  } finally {
    p.cleanup();
  }
}
const blocked = async (pattern, ...sql) => {
  const r = await scan(...sql);
  assert.equal(r.verdict, 'blocked', r.text);
  assert.match(r.text, pattern);
  return r;
};
const ok = async (...sql) => {
  const r = await scan(...sql);
  assert.equal(r.verdict, 'ok', r.text);
  return r;
};

test('personal rows with a policy that is always true are blocked, however "true" is written', async () => {
  for (const [expr, who] of [
    ['true', 'anyone'],
    ['((true))', 'anyone'],
    ['1 = 1', 'anyone'],
    ['(select true)', 'anyone'],
    ['user_id = user_id', 'anyone'],
    ['auth.uid() = user_id or true', 'anyone'],
    ['auth.uid() is not null', 'anyone signed in'],
    ['(select auth.uid()) is not null', 'anyone signed in'],
    ["auth.role() = 'authenticated'", 'anyone signed in'],
  ])
    await blocked(
      new RegExp(`notes: policy "p" lets ${who} read any row`),
      `${NOTES}create policy "p" on notes for select using (${expr});`,
    );
  // "to authenticated" narrows it to everyone who signs up, which is still everyone else.
  await blocked(
    /lets anyone signed in read any row/,
    `${NOTES}create policy "p" on notes for select to authenticated using (true);`,
  );
});

test('rows limited to their owner pass', async () => {
  await ok(
    NOTES +
      own('select', `using ${OWN}`) +
      own('insert', `with check ${OWN}`) +
      own('update', `using ${OWN} with check ${OWN}`) +
      own('delete', `using ${OWN}`),
  );
  await ok(`${NOTES}create policy p on notes using (auth.uid() = user_id and true);`);
});

test('write rights: a policy that lets people add, change or delete rows of others is blocked', async () => {
  await blocked(
    /lets anyone signed in add any row/,
    NOTES + own('select', `using ${OWN}`) + own('insert', 'with check (true)'),
  );
  await blocked(/change any row/, NOTES + own('update', `using (true) with check ${OWN}`));
  await blocked(/delete any row/, NOTES + own('delete', 'using (true)'));
  await blocked(
    /lets anyone read, add, change and delete any row/,
    `${NOTES}create policy "all" on notes using (true);`,
  );
  // using is right, but the changed row may belong to anyone.
  await blocked(
    /policy "own update" lets a person give their row to someone else/,
    NOTES + own('update', `using ${OWN} with check (true)`),
  );
  // No owner column does not make it fine for strangers to change or delete rows.
  await blocked(
    /products: policy "w" lets anyone change any row/,
    'create table products (id int, title text); alter table products enable row level security; create policy "w" on products for update using (true);',
  );
});

test('tables that are open on purpose are named, not blocked', async () => {
  const products =
    'create table products (id int, title text); alter table products enable row level security; create policy "r" on products for select using (true);';
  const r = await ok(products);
  assert.match(r.text, /products: open on purpose, anyone can read any row/);
  await ok(
    'create table messages (id int, body text); alter table messages enable row level security; create policy "contact form" on messages for insert to anon with check (true);',
  );
  // A blog post has an author and is public: the person says so in the migration.
  const posts = NOTES.replaceAll('notes', 'posts');
  const read = 'create policy "r" on posts for select using (true);';
  const b = await blocked(/posts: policy "r" lets anyone read/, posts + read);
  assert.match(b.next, /-- vibelane:public-read /, 'says how to mark a public table');
  const m = await ok(`-- vibelane:public-read posts\n${posts}${read}`);
  assert.match(m.text, /posts: .*marked public/);
  await ok(
    `-- vibelane:public-insert posts\n${posts}create policy "i" on posts for insert with check (true);`,
  );
  // The mark opens reading (or adding), never changing and deleting.
  await blocked(
    /change any row/,
    `-- vibelane:public-read posts\n${posts}create policy "u" on posts for update using (true);`,
  );
});

test('policies for the server only, restrictive policies and other schemas are read correctly', async () => {
  await ok(`${NOTES}create policy "srv" on notes to service_role using (true) with check (true);`);
  await ok(
    `${NOTES}create policy "r" on notes for select using (true); create policy "mine" on notes as restrictive for select using ${OWN};`,
  );
  await blocked(
    /policy "r" lets anyone read/,
    `${NOTES}create policy "mine" on notes for select using ${OWN}; create policy "r" on notes for select using (true);`,
  );
  await ok(
    `${NOTES}create table private.notes (id int); create policy "x" on private.notes using (true);`,
  );
});

test('later migrations count: drop, alter and rename', async () => {
  const hole = `${NOTES}create policy "p" on notes for select using (true);`;
  await ok(hole, 'drop policy if exists "p" on public.notes;');
  await ok(hole, `alter policy "p" on notes using ${OWN};`);
  await blocked(
    /policy "p" lets anyone read/,
    `${NOTES}create policy "p" on notes for select using ${OWN};`,
    'alter policy "p" on notes using (true);',
  );
  await blocked(/memos: policy "p"/, hole, 'alter table notes rename to memos;');
  await ok(hole, 'drop table notes;');
  await blocked(
    /products: policy "r"/,
    'create table products (id int); alter table products enable row level security; create policy "r" on products for select using (true);',
    'alter table products add column owner_id uuid references auth.users (id);',
  );
});

test('views: they skip the policies unless security_invoker is on', async () => {
  const table = `${NOTES}create policy "own" on notes using ${OWN};`;
  const view = 'create view all_notes as select id, body from public.notes;';
  await blocked(/all_notes: .*view.*skips the policies of notes/, table + view);
  await blocked(
    /all_notes/,
    `${table}create or replace view all_notes with (security_invoker = false) as select * from notes;`,
  );
  await blocked(/all_notes/, `${table}create materialized view all_notes as select * from notes;`);
  await ok(`${table}create view all_notes with (security_invoker = true) as select * from notes;`);
  await ok(`${table}create view all_notes with (security_invoker) as select * from notes;`);
  await ok(`${table}${view}alter view all_notes set (security_invoker = on);`);
  await blocked(
    /all_notes/,
    `${table}create view all_notes with (security_invoker = true) as select * from notes;`,
    'alter view all_notes set (security_invoker = off);',
  );
  await ok(`${table}${view}revoke all on all_notes from anon, authenticated;`);
  await ok(`${table}${view}drop view all_notes;`);
  await ok(`-- vibelane:public-read all_notes\n${table}${view}`);
  await ok(
    'create table products (id int); alter table products enable row level security; create policy "r" on products for select using (true); create view v as select * from products;',
  );
});

test('SQL that only looks like a policy, or hides one, is read correctly', async () => {
  const table = `${NOTES}create policy "own" on notes using ${OWN};`;
  await ok(
    `${table}/* create policy "p" on notes using (true); */ -- create policy "q" on notes using (true);\n`,
  );
  await ok(`${table}insert into log values ('x; create policy "p" on notes using (true);');`);
  await ok(
    `${table}create function f() returns int language plpgsql as $$ begin perform 1; return 1; end; $$;`,
  );
  // A common way to make a migration repeatable.
  await blocked(
    /policy "p" lets anyone read/,
    `${NOTES}do $$ begin create policy "p" on notes for select using (true); exception when duplicate_object then null; end $$;`,
  );
  await blocked(/notes: RLS off/, NOTES.replace(/alter[^;]+;/, ''));
  await blocked(
    /policy "a;b" lets anyone read/,
    `${NOTES}create policy "a;b" on notes for select using (true);`,
  );
});

test('the starter template passes, and fails when its read policy is opened', async () => {
  const sql = readFileSync(
    join(repo, 'templates', 'notes-supabase', 'supabase', 'migrations', '0001_notes.sql'),
    'utf8',
  );
  await ok(sql);
  await blocked(
    /policy "Read own notes" lets anyone signed in read/,
    sql.replace(
      /for select to authenticated\s+using \(\(select auth\.uid\(\)\) = user_id\)/,
      'for select to authenticated using (true)',
    ),
  );
});

test('a broken SQL file does not stop the scan', () => {
  const p = tmpProject({
    'supabase/migrations/1.sql': `${NOTES}create policy "x on notes using ((true;`,
  });
  try {
    assert.equal(rlsFromMigrations(p.dir).length, 1);
  } finally {
    p.cleanup();
  }
});
