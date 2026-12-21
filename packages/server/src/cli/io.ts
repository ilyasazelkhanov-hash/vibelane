// Small file helpers for the CLI: safe JSON merge, backups, questions.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

export function readText(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/** Parses JSON (comments and trailing commas are not allowed); null if the file is missing, throws if broken. */
export function readJson(file: string): Record<string, unknown> | null {
  const text = readText(file);
  if (text === null || text.trim() === '') return text === null ? null : {};
  const value = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('not a JSON object');
  return value as Record<string, unknown>;
}

export function stamp(): string {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
}

/** Writes a file; if it existed, keeps a copy next to it first. Returns the backup path. */
export function writeWithBackup(file: string, text: string): string | null {
  mkdirSync(dirname(file), { recursive: true });
  let backup: string | null = null;
  if (existsSync(file)) {
    backup = `${file}.vibelane-backup-${stamp()}`;
    copyFileSync(file, backup);
  }
  writeFileSync(file, text);
  return backup;
}

export function writeNew(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

export const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

export async function confirm(question: string, assumeYes: boolean): Promise<boolean> {
  if (assumeYes) return true;
  if (!stdin.isTTY) return false;
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const answer = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
    return ['y', 'yes', 'д', 'да'].includes(answer);
  } finally {
    rl.close();
  }
}

export interface Args {
  _: string[];
  flags: Record<string, string | true>;
}

export function parseArgs(argv: string[]): Args {
  const out: Args = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=', 2) as [string, string | undefined];
      if (v !== undefined) out.flags[k] = v;
      else if (
        argv[i + 1] &&
        !argv[i + 1]!.startsWith('-') &&
        [
          'url',
          'lang',
          'scope',
          'platform',
          'dir',
          'profile',
          'project',
          'port',
          'host',
          'days',
        ].includes(k)
      )
        out.flags[k] = argv[++i]!;
      else out.flags[k] = true;
    } else if (a === '-y') out.flags.yes = true;
    else out._.push(a);
  }
  return out;
}
