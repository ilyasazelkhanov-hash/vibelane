// Copies the integration registry and the skills into dist/, so the npm package carries them
// (connect --profile reads dist/registry; the compat tools read dist/skills).
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(pkg, '..', '..');
const dist = join(pkg, 'dist');

for (const [from, to] of [
  [join(repo, 'registry', 'integrations.json'), join(dist, 'registry', 'integrations.json')],
  [join(repo, 'skills'), join(dist, 'skills')],
]) {
  if (!existsSync(from)) throw new Error(`missing ${from}`);
  rmSync(to, { recursive: true, force: true });
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, dereference: false });
}
console.log('copied registry and skills into dist/');
