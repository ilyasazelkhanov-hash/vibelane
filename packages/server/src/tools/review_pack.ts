import { readFileSync } from 'node:fs';
import * as z from 'zod/v4';
import { VibeError } from '../errors.js';
import { git, gitOk, isGitRepo } from '../git.js';
import { pick } from '../i18n.js';
import { resolveFileInside, resolveInside } from '../paths.js';
import { redact } from '../redact.js';
import { readSpec } from '../spec.js';
import { defineTool } from '../tool.js';

const REF = /^(?!-)[A-Za-z0-9._/~^@{}-]{1,100}$/;

const BRIEF = {
  en: 'You are a reviewer with fresh context. Skip style and formatting. Look for: (1) behaviour that does not match an acceptance criterion, (2) bugs and unhandled cases, (3) security holes: secrets, missing auth or row-level security, unsafe input. For each finding give file:line, what is wrong, why it matters, and severity (high/medium/low). If there are no findings, say so plainly.',
  ru: 'Вы — ревьюер со свежим контекстом. Стиль и форматирование пропустите. Ищите: (1) поведение, которое не совпадает с критерием приёмки, (2) ошибки и необработанные случаи, (3) дыры безопасности: секреты, нет авторизации или RLS, небезопасный ввод. Для каждой находки: файл:строка, что не так, почему это важно, серьёзность (high/medium/low). Если находок нет — так и скажите.',
};

const output = z.object({
  base: z.string(),
  files: z.array(z.string()).describe('path +added -removed'),
  diff: z.string(),
  truncated: z.boolean(),
  criteria: z.array(z.string()),
  brief: z.string(),
  next_step: z.string(),
});

export const reviewPackTool = defineTool({
  name: 'review_pack',
  title: 'Review pack',
  description:
    'Bundle the diff and SPEC.md acceptance criteria into a checklist for a fresh-context reviewer (spec mismatches, bugs, security; not style).',
  input: z.object({
    base: z.string().optional().describe('Git ref to compare with, default HEAD'),
    max_chars: z.number().int().min(2000).max(40_000).optional(),
  }),
  output,
  readOnly: true,
  async run(args, { root }) {
    if (!(await isGitRepo(root))) throw VibeError.of('not_a_git_repo', 'notGit', 'notGitFix');
    const base = args.base ?? 'HEAD';
    if (!REF.test(base))
      throw new VibeError(
        'bad_ref',
        pick(
          `«${base}» — не похоже на имя ветки или коммита.`,
          `"${base}" does not look like a branch or commit.`,
        ),
        pick('Укажите, например, main или HEAD~1.', 'Use, for example, main or HEAD~1.'),
      );
    const hasHead = (await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD'])).exitCode === 0;
    const against = hasHead ? base : '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // git's empty tree
    if (
      hasHead &&
      (await git(root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`])).exitCode !== 0
    ) {
      throw new VibeError(
        'bad_ref',
        pick(`Ветки или коммита «${base}» нет.`, `There is no branch or commit "${base}".`),
        pick('Проверьте имя: git branch --all.', 'Check the name: git branch --all.'),
      );
    }
    const max = args.max_chars ?? 12_000;
    const files: string[] = [];
    for (const line of (await gitOk(root, ['diff', '--numstat', '--relative', against, '--', '.']))
      .split('\n')
      .filter(Boolean)) {
      const [a, r, p] = line.split('\t');
      files.push(`${p} +${a} -${r}`);
    }
    let diff = await gitOk(root, [
      'diff',
      '--no-color',
      '--no-ext-diff',
      '--relative',
      against,
      '--',
      '.',
    ]);
    const untracked = (await gitOk(root, ['ls-files', '--others', '--exclude-standard', '--', '.']))
      .split('\n')
      .filter(Boolean);
    for (const f of untracked.slice(0, 50)) {
      let body: string;
      try {
        body = readFileSync(resolveInside(root, f), 'utf8');
      } catch {
        continue;
      }
      if (body.includes('\u0000')) continue;
      const lines = body.split('\n');
      files.push(`${f} +${lines.length} -0 (new)`);
      diff += `\n--- /dev/null\n+++ b/${f}\n${lines.map((l) => `+${l}`).join('\n')}`;
    }
    diff = redact(diff);
    const truncated = diff.length > max;
    if (truncated) diff = `${diff.slice(0, max)}\n… (${pick('обрезано', 'truncated')})`;
    const spec = readSpec(resolveFileInside(root, 'SPEC.md'));
    const criteria = spec?.criteria.map((c, i) => `AC${i + 1}: ${c}`) ?? [];
    return {
      base,
      files,
      diff,
      truncated,
      criteria,
      brief: pick(BRIEF.ru, BRIEF.en),
      next_step:
        files.length === 0
          ? pick('Изменений нет — ревьюировать нечего.', 'No changes, nothing to review.')
          : pick(
              'Передайте этот пакет ревьюеру со свежим контекстом (отдельный агент или новая сессия) и исправьте его находки. Если ревьюера нет — пройдите чек-лист сами по каждому критерию.',
              'Give this pack to a fresh-context reviewer (a separate agent or a new session) and fix its findings. With no reviewer, walk the checklist yourself, criterion by criterion.',
            ) +
            (criteria.length
              ? ''
              : pick(
                  ' В SPEC.md нет критериев приёмки — ревьюер будет сверять только с описанием задачи.',
                  ' SPEC.md has no acceptance criteria, so the reviewer can only compare with the task description.',
                )),
    };
  },
  summarize: (o) =>
    `${o.files.length} file(s) changed vs ${o.base}, ${o.criteria.length} criteria. ${o.next_step}`,
});
