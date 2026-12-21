// Local journal of runs (JSONL), kept next to the state file outside the project. Never sent anywhere.
// Turn it off with VIBELANE_JOURNAL=off.
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { stateFile } from './hooks/state.js';

export type JournalKind = 'checks' | 'scan' | 'deploy' | 'ui_check';

export interface JournalEntry {
  at: number;
  kind: JournalKind;
  status: string;
  duration_ms?: number;
  detail?: string;
  /** Cost in US dollars, only when a platform reports it. */
  cost_usd?: number;
}

const MAX_BYTES = 1024 * 1024;

export function journalFile(root: string): string {
  return stateFile(root).replace(/\.json$/, '.journal.jsonl');
}

export function record(root: string, entry: Omit<JournalEntry, 'at'>): void {
  if (process.env.VIBELANE_JOURNAL === 'off') return;
  try {
    const file = journalFile(root);
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, `${JSON.stringify({ at: Date.now(), ...entry })}\n`);
    if (statSync(file).size > MAX_BYTES) {
      const lines = readFileSync(file, 'utf8').trim().split('\n');
      writeFileSync(file, `${lines.slice(Math.floor(lines.length / 2)).join('\n')}\n`);
    }
  } catch {
    // the journal is a convenience; never fail a tool because of it
  }
}

export function readJournal(root: string, sinceMs = 0): JournalEntry[] {
  try {
    return readFileSync(journalFile(root), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as JournalEntry)
      .filter((e) => e.at >= sinceMs);
  } catch {
    return [];
  }
}
