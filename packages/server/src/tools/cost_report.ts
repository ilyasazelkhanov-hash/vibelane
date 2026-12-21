import * as z from 'zod/v4';
import { pick } from '../i18n.js';
import { readJournal, type JournalEntry } from '../journal.js';
import { defineTool } from '../tool.js';

const output = z.object({
  days: z.number(),
  entries: z.number(),
  summary: z.array(z.string()).describe('kind: runs (outcomes), time'),
  recent_deploys: z.array(z.string()),
  cost: z.string(),
  next_step: z.string(),
});

const duration = (ms: number) =>
  ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60_000).toFixed(1)} min`;

export function summarizeJournal(entries: JournalEntry[]): string[] {
  const kinds = new Map<string, JournalEntry[]>();
  for (const e of entries) kinds.set(e.kind, [...(kinds.get(e.kind) ?? []), e]);
  return [...kinds.entries()].map(([kind, list]) => {
    const outcomes = new Map<string, number>();
    for (const e of list) outcomes.set(e.status, (outcomes.get(e.status) ?? 0) + 1);
    const time = list.reduce((a, e) => a + (e.duration_ms ?? 0), 0);
    const parts = [...outcomes].map(([s, n]) => `${s} ${n}`).join(', ');
    return `${kind}: ${list.length} (${parts}), ${duration(time)}`;
  });
}

export const costReportTool = defineTool({
  name: 'cost_report',
  title: 'Cost report',
  description:
    'Local journal of checks, scans, UI checks and deploys: counts, outcomes, time, and costs where a platform reports them.',
  input: z.object({
    days: z.number().int().min(1).max(365).optional().describe('Default 30'),
  }),
  output,
  readOnly: true,
  async run(args, { root }) {
    const days = args.days ?? 30;
    const entries = readJournal(root, Date.now() - days * 86_400_000);
    const priced = entries.filter((e) => typeof e.cost_usd === 'number');
    const total = priced.reduce((a, e) => a + (e.cost_usd ?? 0), 0);
    return {
      days,
      entries: entries.length,
      summary: summarizeJournal(entries),
      recent_deploys: entries
        .filter((e) => e.kind === 'deploy')
        .slice(-5)
        .map(
          (e) =>
            `${new Date(e.at).toISOString().slice(0, 16).replace('T', ' ')} ${e.status}${e.detail ? ` ${e.detail}` : ''}`,
        ),
      cost: priced.length
        ? `$${total.toFixed(2)} (${priced.length} ${pick('записей с ценой', 'priced entries')})`
        : pick(
            'Платных расходов не записано: используются бесплатные тарифы.',
            'No paid usage recorded: free tiers only.',
          ),
      next_step: entries.length
        ? pick(
            'Покажите человеку сводку простыми словами.',
            'Show the person the summary in plain words.',
          )
        : process.env.VIBELANE_JOURNAL === 'off'
          ? pick(
              'Журнал выключен (VIBELANE_JOURNAL=off).',
              'The journal is off (VIBELANE_JOURNAL=off).',
            )
          : pick(
              'Записей пока нет: они появятся после run_checks, security_scan или deploy_preview.',
              'No entries yet: they appear after run_checks, security_scan or deploy_preview.',
            ),
    };
  },
  summarize: (o) => `${o.entries} entries in ${o.days} days. ${o.summary.join('; ')}. ${o.cost}`,
});
