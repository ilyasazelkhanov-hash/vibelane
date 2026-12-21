import assert from 'node:assert/strict';
import { test } from 'node:test';
import { perPerson } from './tip.js';

test('acceptance criteria', () => {
  assert.equal(perPerson(100, 10, 4), '27.50');
  assert.throws(() => perPerson(100, 10, 0), /At least one person/);
  assert.equal(perPerson(10, 15, 3), '3.84');
  assert.throws(() => perPerson(-5, 10, 2), /Bill must not be negative/);
  assert.equal(perPerson(0, 20, 3), '0.00');
});
