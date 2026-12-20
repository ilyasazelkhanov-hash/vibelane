import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as z from 'zod/v4';
import { VibeError } from '../errors.js';
import { pick } from '../i18n.js';
import { resolveFileInside } from '../paths.js';
import { readSpec } from '../spec.js';
import { defineTool } from '../tool.js';

export interface Task {
  id: string;
  title: string;
  check: string;
  minutes?: number;
  covers?: number[];
  done: boolean;
  evidence?: string;
}

const MARK = '<!-- vibelane:tasks v1 — managed by plan_tasks; edit by hand only in this format -->';
const TASK_RE = /^- \[( |x)\] \*\*(T\d+)\*\* (.+)$/;

export function renderTasks(tasks: Task[]): string {
  const out = ['# Tasks', '', MARK, ''];
  for (const t of tasks) {
    out.push(`- [${t.done ? 'x' : ' '}] **${t.id}** ${t.title}`);
    out.push(`  - Check: ${t.check}`);
    const meta = [
      t.minutes ? `${t.minutes} min` : '',
      t.covers?.length ? `covers AC${t.covers.join(', AC')}` : '',
    ].filter(Boolean);
    if (meta.length) out.push(`  - Plan: ${meta.join(' · ')}`);
    if (t.evidence) out.push(`  - Done: ${t.evidence}`);
    out.push('');
  }
  return out.join('\n');
}

export function parseTasks(text: string): Task[] {
  const tasks: Task[] = [];
  let cur: Task | null = null;
  for (const line of text.split(/\r?\n/)) {
    const m = TASK_RE.exec(line);
    if (m) {
      cur = { id: m[2]!, title: m[3]!.trim(), check: '', done: m[1] === 'x' };
      tasks.push(cur);
      continue;
    }
    const d = /^\s+- (Check|Plan|Done): (.*)$/.exec(line);
    if (!cur || !d) continue;
    if (d[1] === 'Check') cur.check = d[2]!.trim();
    if (d[1] === 'Done') cur.evidence = d[2]!.trim();
    if (d[1] === 'Plan') {
      const min = /(\d+) min/.exec(d[2]!);
      if (min) cur.minutes = Number(min[1]);
      const cov = [...d[2]!.matchAll(/AC(\d+)/g)].map((x) => Number(x[1]));
      if (cov.length) cur.covers = cov;
    }
  }
  return tasks;
}

const taskOut = z.object({
  id: z.string(),
  title: z.string(),
  check: z.string(),
  done: z.boolean(),
});
const output = z.object({
  action: z.enum(['write', 'read', 'complete']),
  file: z.string(),
  tasks: z.array(taskOut),
  warnings: z.array(z.string()),
  next_step: z.string(),
});

export const planTasksTool = defineTool({
  name: 'plan_tasks',
  title: 'Plan tasks',
  description:
    'Write, read or complete TASKS.md: small tasks, each with its own check. Completing a task needs evidence.',
  input: z.object({
    action: z.enum(['write', 'read', 'complete']),
    tasks: z
      .array(
        z.object({
          title: z.string().min(3).max(200),
          check: z.string().min(3).max(300),
          minutes: z.number().int().optional(),
          covers: z.array(z.number().int()).optional(),
        }),
      )
      .max(60)
      .optional()
      .describe('check: command or visible result; covers: AC numbers'),
    id: z.string().optional(),
    evidence: z.string().max(500).optional().describe('complete: command + result'),
    replace: z.boolean().optional(),
    path: z.string().optional(),
  }),
  output,
  readOnly: false,
  async run(args, { root }) {
    const rel = args.path ?? 'TASKS.md';
    const file = resolveFileInside(root, rel);
    const existing = existsSync(file) ? parseTasks(readFileSync(file, 'utf8')) : [];
    const warnings: string[] = [];
    const view = (tasks: Task[]) =>
      tasks.map(({ id, title, check, done }) => ({ id, title, check, done }));

    if (args.action === 'read') {
      const next = existing.find((t) => !t.done);
      return {
        action: 'read' as const,
        file: rel,
        tasks: view(existing),
        warnings,
        next_step:
          existing.length === 0
            ? pick(
                'Задач нет. Составьте план: plan_tasks с action="write".',
                'No tasks. Make a plan: plan_tasks with action="write".',
              )
            : next
              ? pick(
                  `Следующая задача: ${next.id} «${next.title}». Проверка: ${next.check}`,
                  `Next task: ${next.id} "${next.title}". Check: ${next.check}`,
                )
              : pick(
                  'Все задачи выполнены. Соберите ревью: review_pack.',
                  'All tasks are done. Prepare a review: review_pack.',
                ),
      };
    }

    if (args.action === 'complete') {
      const task = existing.find((t) => t.id === args.id);
      if (!task)
        throw new VibeError(
          'unknown_task',
          pick(
            `Задачи «${args.id ?? ''}» нет в ${rel}.`,
            `Task "${args.id ?? ''}" is not in ${rel}.`,
          ),
          pick('Вызовите plan_tasks с action="read".', 'Call plan_tasks with action="read".'),
        );
      if (!args.evidence || args.evidence.trim().length < 10) {
        throw new VibeError(
          'evidence_required',
          pick(
            'Без доказательства задачу закрыть нельзя.',
            'A task cannot be closed without evidence.',
          ),
          pick(
            'Передайте evidence: команду и её результат, например «run_checks: test passed».',
            'Pass evidence: the command and its result, e.g. "run_checks: test passed".',
          ),
        );
      }
      task.done = true;
      task.evidence = `${args.evidence.trim().replace(/\s+/g, ' ')} (${new Date().toISOString().slice(0, 10)})`;
      writeFileSync(file, renderTasks(existing));
      const next = existing.find((t) => !t.done);
      return {
        action: 'complete' as const,
        file: rel,
        tasks: view(existing),
        warnings,
        next_step: next
          ? pick(
              `Сохраните checkpoint, затем задача ${next.id}: «${next.title}».`,
              `Save a checkpoint, then task ${next.id}: "${next.title}".`,
            )
          : pick(
              'Все задачи выполнены. Сохраните checkpoint и соберите review_pack.',
              'All tasks are done. Save a checkpoint and run review_pack.',
            ),
      };
    }

    // write
    if (!args.tasks?.length)
      throw new VibeError(
        'no_tasks',
        pick('Список задач пуст.', 'The task list is empty.'),
        pick(
          'Передайте tasks: у каждой title и check.',
          'Pass tasks, each with a title and a check.',
        ),
      );
    if (existing.some((t) => t.done) && !args.replace) {
      throw new VibeError(
        'tasks_in_progress',
        pick(`В ${rel} уже есть выполненные задачи.`, `${rel} already has completed tasks.`),
        pick(
          'Чтобы заменить план, спросите человека и передайте replace=true.',
          'To replace the plan, ask the person and pass replace=true.',
        ),
      );
    }
    const tasks: Task[] = args.tasks.map((t, i) => ({
      ...t,
      id: `T${i + 1}`,
      title: t.title.replace(/\s+/g, ' ').trim(),
      check: t.check.replace(/\s+/g, ' ').trim(),
      done: false,
    }));
    for (const t of tasks) {
      if (t.minutes !== undefined && (t.minutes < 15 || t.minutes > 60))
        warnings.push(
          pick(
            `${t.id}: ${t.minutes} мин — делите задачи на 15–60 минут.`,
            `${t.id}: ${t.minutes} min; keep tasks to 15–60 minutes.`,
          ),
        );
    }
    const spec = readSpec(resolveFileInside(root, 'SPEC.md'));
    if (spec?.criteria.length) {
      const covered = new Set(tasks.flatMap((t) => t.covers ?? []));
      const lost = spec.criteria.map((_, i) => i + 1).filter((n) => !covered.has(n));
      if (lost.length)
        warnings.push(
          pick(
            `Критерии приёмки без задачи: AC${lost.join(', AC')}.`,
            `Acceptance criteria with no task: AC${lost.join(', AC')}.`,
          ),
        );
    }
    writeFileSync(file, renderTasks(tasks));
    return {
      action: 'write' as const,
      file: rel,
      tasks: view(tasks),
      warnings,
      next_step: pick(
        `План записан в ${rel}. Начните с T1 по навыку build-loop.`,
        `The plan is in ${rel}. Start with T1 using the build-loop skill.`,
      ),
    };
  },
  summarize: (o) =>
    `${o.file}: ${o.tasks.filter((t) => t.done).length}/${o.tasks.length} done. ${o.warnings.join(' ')} ${o.next_step}`,
});
