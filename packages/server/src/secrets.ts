import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { scanText, type SecretFinding } from './hooks/secret-rules.js';
import { toPosix } from './paths.js';

export { SECRET_RULES, scanText, type SecretFinding, type Severity } from './hooks/secret-rules.js';

const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.output',
  'coverage',
  '.venv',
  'venv',
  '__pycache__',
  '.turbo',
  '.vercel',
  '.cache',
  'vendor',
  'target',
  '.idea',
  '.vibelane', // vibelane's own hook scripts and screenshots in a set-up project
]);
const SKIP_FILES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'poetry.lock',
  'uv.lock',
  'Cargo.lock',
]);
const BINARY_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.avif',
  '.ico',
  '.pdf',
  '.zip',
  '.gz',
  '.tgz',
  '.7z',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.mp3',
  '.mp4',
  '.mov',
  '.webm',
  '.wasm',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.bin',
  '.lockb',
  '.sqlite',
  '.db',
]);
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_FILES = 10_000;

export function scanTree(
  root: string,
  start: string,
): { files: number; findings: SecretFinding[]; truncated: boolean } {
  const findings: SecretFinding[] = [];
  let files = 0;
  let truncated = false;
  const stack = [start];
  while (stack.length) {
    const dir = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const abs = join(dir, e.name);
      if (e.isSymbolicLink()) continue; // never follow links (they may point outside the project)
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) stack.push(abs);
        continue;
      }
      if (!e.isFile() || SKIP_FILES.has(e.name) || BINARY_EXT.has(extname(e.name).toLowerCase()))
        continue;
      if (files >= MAX_FILES) {
        truncated = true;
        break;
      }
      try {
        if (lstatSync(abs).size > MAX_FILE_BYTES) continue;
        const text = readFileSync(abs, 'utf8');
        if (text.includes('\u0000')) continue;
        files++;
        findings.push(...scanText(text, toPosix(relative(root, abs))));
      } catch {
        // unreadable file: skip
      }
    }
  }
  return { files, findings, truncated };
}

/** All text-ish files under start (relative to root, posix), skipping build and dependency folders. */
export function listFiles(root: string, start: string): string[] {
  const out: string[] = [];
  const stack = [start];
  while (stack.length && out.length < MAX_FILES) {
    const dir = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const abs = join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) stack.push(abs);
      } else if (e.isFile() && !BINARY_EXT.has(extname(e.name).toLowerCase())) {
        out.push(toPosix(relative(root, abs)));
      }
    }
  }
  return out.sort();
}
