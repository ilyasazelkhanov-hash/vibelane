import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as z from 'zod/v4';
import { VibeError } from '../errors.js';
import { pick } from '../i18n.js';
import { resolveFileInside, toPosix } from '../paths.js';
import { defineTool } from '../tool.js';

// Fallback tools for clients that do not load skill files (profile "compat").
// They only read the skills that ship with vibelane.

/** dist/skills in the package (copied at build), the repo's skills/ in a checkout, or VIBELANE_SKILLS_DIR. */
export function skillsDir(): string {
  if (process.env.VIBELANE_SKILLS_DIR) return process.env.VIBELANE_SKILLS_DIR;
  const packaged = fileURLToPath(new URL('../skills/', import.meta.url));
  if (existsSync(packaged)) return packaged;
  return fileURLToPath(new URL('../../../../skills/', import.meta.url));
}

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** name and description from a SKILL.md frontmatter (one-line values, as validate.mjs requires). */
export function frontmatter(text: string): Record<string, string> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  const out: Record<string, string> = {};
  for (const line of (m?.[1] ?? '').split(/\r?\n/)) {
    const kv = /^([a-z-]+):\s*(.*)$/.exec(line);
    if (kv && kv[2]) out[kv[1]!] = kv[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export function listSkills(dir = skillsDir()): { name: string; description: string }[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => NAME.test(n) && existsSync(join(dir, n, 'SKILL.md')))
    .sort()
    .map((n) => ({
      name: n,
      description: frontmatter(readFileSync(join(dir, n, 'SKILL.md'), 'utf8')).description ?? '',
    }));
}

function filesOf(skill: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(toPosix(relative(skill, p)));
    }
  };
  walk(skill);
  return out.sort().slice(0, 50);
}

export const skillsListTool = defineTool({
  name: 'skills_list',
  title: 'Skills list',
  description:
    'List vibelane skills with when to use each. For clients that do not load skill files.',
  input: z.object({}),
  output: z.object({ skills: z.array(z.object({ name: z.string(), description: z.string() })) }),
  readOnly: true,
  async run() {
    return { skills: listSkills() };
  },
  summarize: (o) => o.skills.map((s) => s.name).join(', ') || 'no skills found',
});

export const skillGetTool = defineTool({
  name: 'skill_get',
  title: 'Skill get',
  description: 'Read one vibelane skill (SKILL.md, or a file inside it such as references/x.md).',
  input: z.object({
    name: z.string().regex(NAME).max(64),
    file: z.string().max(200).optional().describe('Default SKILL.md'),
  }),
  output: z.object({
    name: z.string(),
    file: z.string(),
    content: z.string(),
    files: z.array(z.string()),
  }),
  readOnly: true,
  async run(args) {
    const skill = join(skillsDir(), args.name);
    if (!existsSync(join(skill, 'SKILL.md')))
      throw new VibeError(
        'unknown_skill',
        pick(`Навык «${args.name}» не найден.`, `There is no skill "${args.name}".`),
        pick('Вызовите skills_list, чтобы увидеть список.', 'Call skills_list to see the list.'),
      );
    const file = args.file ?? 'SKILL.md';
    // resolveFileInside rejects .. and symlinks that lead out of the skill folder.
    const path = resolveFileInside(skill, file);
    if (!existsSync(path) || statSync(path).isDirectory())
      throw new VibeError(
        'unknown_skill_file',
        pick(
          `В навыке «${args.name}» нет файла «${file}».`,
          `Skill "${args.name}" has no file "${file}".`,
        ),
        pick(
          'Файлы навыка перечислены в поле files ответа без параметра file.',
          'Call skill_get without file: its files field lists them.',
        ),
      );
    return {
      name: args.name,
      file: toPosix(relative(skill, path)),
      content: readFileSync(path, 'utf8').slice(0, 40_000),
      files: filesOf(skill),
    };
  },
  summarize: (o) => `${o.name}/${o.file}: ${o.content.length} chars`,
});
