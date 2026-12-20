import * as z from 'zod/v4';
import { pick } from '../i18n.js';
import { resolveFileInside } from '../paths.js';
import { listItems, readSpec, REQUIRED, type SectionKey } from '../spec.js';
import { defineTool } from '../tool.js';

const PLACEHOLDER = /\b(TODO|TBD|FIXME|XXX|lorem ipsum)\b|\?\?\?|<[^>\n]{2,40}>|…\s*$|\.\.\.\s*$/i;
const VAGUE =
  /\b(fast|quick|easy|simple|nice|beautiful|intuitive|user[- ]friendly|modern|good|better|secure|scalable|robust|seamless)\b|быстр|удобн|красив|простой|просто|понятн|современ|хорош|надёжн|надежн|безопасн|интуитивн/i;
const MEASURABLE =
  /\d|`[^`]+`|\b(shows?|returns?|displays?|opens?|saves?|sends?|redirects?|appears?|contains?|exits?)\b|показыва|возвраща|открыва|сохраня|отправля|появля|содерж|выводит/i;

const QUESTIONS: Record<SectionKey, [string, string]> = {
  goal: [
    'Какую одну проблему решает приложение и для чего оно нужно?',
    'What one problem does the app solve, and why is it needed?',
  ],
  users: [
    'Кто будет пользоваться приложением и что эти люди хотят сделать?',
    'Who will use the app, and what do they want to get done?',
  ],
  acceptance: [
    'Что человек должен увидеть или суметь сделать, чтобы вы сказали «работает»? Перечислите 3–7 пунктов.',
    'What must a person see or be able to do for you to say "it works"? List 3 to 7 items.',
  ],
  done: [
    'Когда работа считается законченной: какие проверки зелёные, где выложено, что показано вам?',
    'When is the work finished: which checks are green, where is it deployed, what is shown to you?',
  ],
  scope: ['', ''],
  out_of_scope: ['', ''],
};

const NAMES: Record<SectionKey, string> = {
  goal: 'Goal',
  users: 'Users',
  acceptance: 'Acceptance criteria',
  done: 'Definition of done',
  scope: 'Scope',
  out_of_scope: 'Out of scope',
};

const output = z.object({
  status: z.enum(['ready', 'needs_work', 'missing']),
  sections: z.array(z.string()),
  missing: z.array(z.string()),
  issues: z.array(z.string()),
  questions: z.array(z.string()),
  criteria: z.number(),
  next_step: z.string(),
});

export const specCheckTool = defineTool({
  name: 'spec_check',
  title: 'Spec check',
  description:
    'Check SPEC.md for goal, users, acceptance criteria and definition of done; returns gaps and questions for the person.',
  input: z.object({ path: z.string().optional().describe('Default SPEC.md') }),
  output,
  readOnly: true,
  async run(args, { root }) {
    const rel = args.path ?? 'SPEC.md';
    const file = resolveFileInside(root, rel);
    const spec = readSpec(file);
    if (!spec) {
      return {
        status: 'missing' as const,
        sections: [],
        missing: REQUIRED.map((k) => NAMES[k]),
        issues: [],
        questions: REQUIRED.map((k) => pick(...QUESTIONS[k])),
        criteria: 0,
        next_step: pick(
          `Файла ${rel} нет. Используйте навык spec: задайте человеку эти вопросы по одному и запишите ответы в ${rel}.`,
          `There is no ${rel}. Use the spec skill: ask the person these questions one at a time and write the answers to ${rel}.`,
        ),
      };
    }
    const missing = REQUIRED.filter((k) => !spec.byKey[k]);
    const issues: string[] = [];
    const questions = missing.map((k) => pick(...QUESTIONS[k]));
    for (const s of spec.sections) {
      const body = s.lines.filter((l) => l.trim()).join('\n');
      if (s.key && !body)
        issues.push(pick(`Раздел «${s.title}» пустой.`, `Section "${s.title}" is empty.`));
      const ph = s.lines.find((l) => PLACEHOLDER.test(l));
      if (ph)
        issues.push(
          pick(
            `В разделе «${s.title}» заглушка: ${ph.trim().slice(0, 80)}`,
            `Placeholder in "${s.title}": ${ph.trim().slice(0, 80)}`,
          ),
        );
    }
    if (spec.byKey.acceptance && spec.criteria.length === 0) {
      issues.push(
        pick(
          'Критерии приёмки не оформлены списком — их нельзя проверить по одному.',
          'Acceptance criteria are not a list, so they cannot be checked one by one.',
        ),
      );
    }
    for (const c of spec.criteria) {
      if (VAGUE.test(c) && !MEASURABLE.test(c)) {
        issues.push(
          pick(`Размытый критерий: «${c.slice(0, 80)}»`, `Vague criterion: "${c.slice(0, 80)}"`),
        );
        questions.push(
          pick(
            `Как проверить «${c.slice(0, 60)}»? Дайте число или видимый результат.`,
            `How do we check "${c.slice(0, 60)}"? Give a number or a visible result.`,
          ),
        );
      }
    }
    const inScope = new Set(
      spec.byKey.scope ? listItems(spec.byKey.scope.lines).map((x) => x.toLowerCase()) : [],
    );
    for (const x of spec.byKey.out_of_scope ? listItems(spec.byKey.out_of_scope.lines) : []) {
      if (inScope.has(x.toLowerCase()))
        issues.push(
          pick(
            `Противоречие: «${x}» и в рамках, и вне рамок.`,
            `Contradiction: "${x}" is both in and out of scope.`,
          ),
        );
    }
    const status =
      missing.length === 0 && issues.length === 0 ? ('ready' as const) : ('needs_work' as const);
    return {
      status,
      sections: spec.sections.filter((s) => s.key).map((s) => NAMES[s.key!]),
      missing: missing.map((k) => NAMES[k]),
      issues: issues.slice(0, 20),
      questions: questions.slice(0, 10),
      criteria: spec.criteria.length,
      next_step:
        status === 'ready'
          ? pick(
              'Спецификация готова. Следующий шаг — plan_tasks: разбейте её на задачи с проверками.',
              'The spec is ready. Next: plan_tasks, split it into tasks with checks.',
            )
          : pick(
              'Задайте человеку вопросы по одному, обновите SPEC.md и снова вызовите spec_check.',
              'Ask the person the questions one at a time, update SPEC.md and call spec_check again.',
            ),
    };
  },
  summarize: (o) =>
    `${o.status.toUpperCase()}: ${o.criteria} criteria, ${o.missing.length} missing, ${o.issues.length} issues. ${o.next_step}`,
});
