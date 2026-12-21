// Secrets in built output (what the browser downloads): dist, build, out, .next/static and friends.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { scanText, type SecretFinding } from '../hooks/secret-rules.js';
import { toPosix } from '../paths.js';

export const BUNDLE_DIRS = [
  'dist',
  'build',
  'out',
  '.next/static',
  '.output/public',
  '.svelte-kit/output/client',
  '.vercel/output/static',
  'public/build',
];
const TEXT = /\.(js|mjs|cjs|map|html|css|json|txt|svg|xml|webmanifest)$/i;

/** Scans the given folders (absolute paths inside root). Symlinks are skipped. */
export function scanFolders(root: string, dirs: string[]): SecretFinding[] {
  const findings: SecretFinding[] = [];
  let files = 0;
  for (const d of dirs) {
    const stack = [d];
    while (stack.length && files < 5000) {
      const cur = stack.pop()!;
      let entries;
      try {
        entries = readdirSync(cur, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        const abs = join(cur, e.name);
        if (e.isSymbolicLink()) continue;
        if (e.isDirectory()) {
          if (e.name !== 'node_modules' && e.name !== '.git') stack.push(abs);
        } else if (e.isFile() && TEXT.test(e.name)) {
          if (lstatSync(abs).size > 5 * 1024 * 1024) continue;
          files++;
          findings.push(...scanText(readFileSync(abs, 'utf8'), toPosix(relative(root, abs))));
        }
      }
    }
  }
  return findings;
}

export function scanBundles(
  root: string,
  dir: string,
): { dirs: string[]; findings: SecretFinding[] } {
  const dirs = BUNDLE_DIRS.map((d) => join(dir, d)).filter((d) => existsSync(d));
  return {
    dirs: dirs.map((d) => toPosix(relative(root, d))),
    findings: scanFolders(root, dirs),
  };
}
