// Sets one version everywhere it is written: the npm package, server.json, the MCPB manifest and the
// plugin manifests. Run it before tagging a release; the release workflow checks that the tag matches.
// Usage: node scripts/set-version.mjs 0.1.0   (a leading "v" is dropped)
// It edits only the version strings, so the files keep their formatting.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const version = String(process.argv[2] ?? '').replace(/^v/, '');
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('Give a version like 0.1.0 or v0.1.0');
  process.exit(1);
}

const FILES = [
  'packages/server/package.json',
  'server.json',
  'mcpb/manifest.json',
  '.claude-plugin/plugin.json',
  'plugin.json',
  '.codex-plugin/plugin.json',
  '.antigravity-plugin/plugin.json',
];
for (const rel of FILES) {
  const file = join(root, rel);
  const text = readFileSync(file, 'utf8')
    .replace(/("version":\s*)"[^"]*"/g, `$1"${version}"`)
    .replace(/("identifier":\s*"ghcr\.io\/[^":]+):[^"]*"/g, `$1:${version}"`);
  JSON.parse(text); // still valid JSON
  writeFileSync(file, text);
  console.log(`${rel} → ${version}`);
}

// The lockfile records the workspace version too; npm ci refuses a mismatch.
const lockFile = join(root, 'package-lock.json');
const lock = readFileSync(lockFile, 'utf8').replace(
  /("packages\/server": \{\s*"name": "vibelane",\s*"version": )"[^"]*"/,
  `$1"${version}"`,
);
JSON.parse(lock);
writeFileSync(lockFile, lock);
console.log(`package-lock.json → ${version}`);
