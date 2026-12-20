import { existsSync, readFileSync } from 'node:fs';

export type SectionKey = 'goal' | 'users' | 'acceptance' | 'done' | 'scope' | 'out_of_scope';
export const REQUIRED: SectionKey[] = ['goal', 'users', 'acceptance', 'done'];

// Heading words (English and Russian) that name each section. Order matters: more specific first.
const SYNONYMS: [SectionKey, RegExp][] = [
  [
    'out_of_scope',
    /out of scope|non-goals?|not in scope|вне (рамок|объёма|объема)|не входит|не делаем/i,
  ],
  ['done', /definition of done|\bdone\b|готовност|готово/i],
  ['acceptance', /acceptance|criteria|требован|критери|приёмк|приемк/i],
  ['users', /users?|audience|persona|who\b|пользовател|аудитор|для кого/i],
  ['goal', /goal|purpose|problem|why|overview|цель|задач|проблем|зачем/i],
  ['scope', /scope|features|в рамках|функци|объём|объем/i],
];

export interface Section {
  key: SectionKey | null;
  title: string;
  lines: string[];
}

export interface ParsedSpec {
  sections: Section[];
  byKey: Partial<Record<SectionKey, Section>>;
  criteria: string[];
}

function classify(title: string): SectionKey | null {
  for (const [key, re] of SYNONYMS) if (re.test(title)) return key;
  return null;
}

export function listItems(lines: string[]): string[] {
  return lines
    .map((l) => /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/.exec(l)?.[1]?.trim())
    .filter((x): x is string => Boolean(x));
}

export function parseSpec(text: string): ParsedSpec {
  const sections: Section[] = [];
  let current: Section | null = null;
  for (const line of text.split(/\r?\n/)) {
    const h = /^#{2,4}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      current = { key: classify(h[1]!), title: h[1]!, lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  const byKey: ParsedSpec['byKey'] = {};
  for (const s of sections) if (s.key && !byKey[s.key]) byKey[s.key] = s;
  const criteria = byKey.acceptance ? listItems(byKey.acceptance.lines) : [];
  return { sections, byKey, criteria };
}

export function readSpec(file: string): ParsedSpec | null {
  if (!existsSync(file)) return null;
  return parseSpec(readFileSync(file, 'utf8'));
}
