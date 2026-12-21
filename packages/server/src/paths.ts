import { realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { VibeError } from './errors.js';

/** The project root: VIBELANE_PROJECT_ROOT or the folder the server was started in. */
export function projectRoot(): string {
  return realpathSync(resolve(process.env.VIBELANE_PROJECT_ROOT ?? process.cwd()));
}

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.startsWith(`..${sep}`));
}

/**
 * Resolves a user-supplied path against the project root and rejects anything outside it,
 * including symlinks that point outside.
 */
export function resolveInside(root: string, userPath = '.'): string {
  const target = resolve(root, userPath);
  if (!isInside(root, target))
    throw VibeError.of('path_outside_project', 'pathOutside', 'pathOutsideFix', { path: userPath });
  let real: string;
  try {
    real = realpathSync(target);
  } catch {
    throw VibeError.of('path_not_found', 'pathMissing', 'pathMissingFix', { path: userPath });
  }
  if (!isInside(root, real))
    throw VibeError.of('path_outside_project', 'pathOutside', 'pathOutsideFix', { path: userPath });
  return real;
}

export function isDirectory(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function toPosix(p: string): string {
  return p.split(sep).join('/');
}

/**
 * Resolves a file path inside the project. The file may not exist yet (for writing);
 * then its folder must exist inside the project. Links that lead outside are rejected.
 */
export function resolveFileInside(root: string, userPath: string): string {
  const target = resolve(root, userPath);
  if (!isInside(root, target))
    throw VibeError.of('path_outside_project', 'pathOutside', 'pathOutsideFix', { path: userPath });
  let real: string;
  try {
    real = realpathSync(target);
  } catch {
    const parent = resolveInside(root, relative(root, resolve(target, '..')) || '.');
    return resolve(parent, target.split(/[\\/]/).pop()!);
  }
  if (!isInside(root, real))
    throw VibeError.of('path_outside_project', 'pathOutside', 'pathOutsideFix', { path: userPath });
  return real;
}
