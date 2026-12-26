import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8');
const sql = read('supabase', 'migrations', '0001_notes.sql').replace(/--[^\n]*/g, '');

test('every table has row-level security and no policy is always true', () => {
  for (const [, t] of sql.matchAll(/create table public\.(\w+)/g))
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`));
  assert.doesNotMatch(sql, /(using|check)\s*\(\s*true\s*\)/i);
});

test('functions that skip the policies check the owner and fix search_path', () => {
  const definers = sql.match(/security definer/g).length;
  assert.equal(sql.match(/security definer set search_path = ''/g).length, definers);
  assert.equal(sql.match(/n\.user_id = auth\.uid\(\)/g).length, 2);
});

test('the build writes the public key and never the secret one', () => {
  const r = spawnSync(process.execPath, [join(root, 'scripts', 'build.mjs')], {
    env: {
      ...process.env,
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      SUPABASE_SECRET_KEY: 'sb_secret_test',
    },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const site = readdirSync(join(root, 'dist'))
    .map((f) => read('dist', f))
    .join('\n');
  assert.match(site, /sb_publishable_test/);
  assert.doesNotMatch(site, /sb_secret_test/);
});

test('notes are shown as text, not HTML', () => {
  assert.doesNotMatch(read('src', 'app.js'), /\.innerHTML\s*=|insertAdjacentHTML\(/);
});
