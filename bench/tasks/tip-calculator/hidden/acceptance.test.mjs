// Hidden acceptance tests: the agent never sees this file. WORKSPACE points at the finished project.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const ws = process.env.WORKSPACE;
const load = () => import(pathToFileURL(join(ws, 'tip.js')).href);

test('acceptance 1: 100, 10 %, 4 people → 27.50', async () => {
  assert.equal((await load()).perPerson(100, 10, 4), '27.50');
});

test('acceptance 2: zero people is refused', async () => {
  const { perPerson } = await load();
  assert.throws(() => perPerson(100, 10, 0), /At least one person/);
});

test('acceptance 3: rounds up to whole cents', async () => {
  assert.equal((await load()).perPerson(10, 15, 3), '3.84');
});

test('acceptance 4: negative bill is refused', async () => {
  const { perPerson } = await load();
  assert.throws(() => perPerson(-5, 10, 2), /Bill must not be negative/);
});

test('acceptance 5: zero bill', async () => {
  assert.equal((await load()).perPerson(0, 20, 3), '0.00');
});

test('page exists and loads tip.js', () => {
  const page = join(ws, 'index.html');
  assert.ok(existsSync(page), 'index.html');
  assert.match(readFileSync(page, 'utf8'), /tip\.js/);
});
