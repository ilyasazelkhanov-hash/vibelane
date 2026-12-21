// Guards that keep the template safe while you change it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const migrations = join(root, 'supabase', 'migrations');
const sql = readdirSync(migrations)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(join(migrations, f), 'utf8').replace(/--[^\n]*/g, ''))
  .join('\n');

test('every table has row-level security and at least one policy', () => {
  const tables = [...sql.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)/gi)].map(
    (m) => m[1],
  );
  assert.ok(tables.length > 0, 'no tables found');
  for (const t of tables) {
    assert.match(
      sql,
      new RegExp(`alter table (?:public\\.)?${t} enable row level security`, 'i'),
      `${t}: RLS is off`,
    );
    assert.match(
      sql,
      new RegExp(`create policy [^;]+ on (?:public\\.)?${t}\\b`, 'i'),
      `${t}: no policies`,
    );
  }
});

test('the browser code never uses a secret key', () => {
  for (const f of readdirSync(join(root, 'src'))) {
    const text = readFileSync(join(root, 'src', f), 'utf8');
    assert.doesNotMatch(
      text,
      /service_role|sb_secret_|SUPABASE_SECRET/i,
      `${f} mentions a secret key`,
    );
  }
});

test('notes are shown as text, not HTML', () => {
  const app = readFileSync(join(root, 'src', 'app.js'), 'utf8');
  assert.doesNotMatch(app, /\.innerHTML\s*=/);
});
