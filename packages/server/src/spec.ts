import { existsSync, readFileSync } from 'node:fs';
import { parseSpec, type ParsedSpec } from './spec-text.js';

export * from './spec-text.js';

export function readSpec(file: string): ParsedSpec | null {
  if (!existsSync(file)) return null;
  return parseSpec(readFileSync(file, 'utf8'));
}
