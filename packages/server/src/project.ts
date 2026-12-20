import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun';

export interface PackageInfo {
  name?: string;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
}

export function readPackageJson(dir: string): PackageInfo | null {
  const file = join(dir, 'package.json');
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    const obj = (v: unknown): Record<string, string> =>
      v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {};
    return {
      name: typeof raw.name === 'string' ? raw.name : undefined,
      scripts: obj(raw.scripts),
      dependencies: { ...obj(raw.devDependencies), ...obj(raw.dependencies) },
    };
  } catch {
    return { scripts: {}, dependencies: {} };
  }
}

export function detectPackageManager(dir: string): PackageManager {
  if (existsSync(join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(join(dir, 'yarn.lock'))) return 'yarn';
  if (existsSync(join(dir, 'bun.lockb')) || existsSync(join(dir, 'bun.lock'))) return 'bun';
  return 'npm';
}

const FRAMEWORKS: [string, string][] = [
  ['next', 'Next.js'],
  ['astro', 'Astro'],
  ['@sveltejs/kit', 'SvelteKit'],
  ['nuxt', 'Nuxt'],
  ['@remix-run/react', 'Remix'],
  ['react-router', 'React Router'],
  ['vite', 'Vite'],
  ['react', 'React'],
  ['vue', 'Vue'],
  ['svelte', 'Svelte'],
  ['express', 'Express'],
  ['hono', 'Hono'],
  ['fastify', 'Fastify'],
  ['expo', 'Expo'],
  ['electron', 'Electron'],
];

export function detectFrameworks(pkg: PackageInfo | null): string[] {
  if (!pkg) return [];
  return FRAMEWORKS.filter(([dep]) => dep in pkg.dependencies).map(([, label]) => label);
}

export const CHECK_SCRIPTS = {
  lint: ['lint'],
  typecheck: ['typecheck', 'type-check', 'check-types', 'tsc'],
  test: ['test'],
  build: ['build'],
} as const;

export type CheckName = keyof typeof CHECK_SCRIPTS;
export const CHECK_NAMES = Object.keys(CHECK_SCRIPTS) as CheckName[];

const NPM_DEFAULT_TEST = /no test specified/;

/** Finds the package.json script for each check, if any. */
export function findCheckScripts(pkg: PackageInfo | null): Partial<Record<CheckName, string>> {
  const found: Partial<Record<CheckName, string>> = {};
  if (!pkg) return found;
  for (const name of CHECK_NAMES) {
    const script = CHECK_SCRIPTS[name].find((s) => s in pkg.scripts);
    if (!script) continue;
    if (name === 'test' && NPM_DEFAULT_TEST.test(pkg.scripts[script] ?? '')) continue;
    found[name] = script;
  }
  return found;
}
