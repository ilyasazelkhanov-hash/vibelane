// TASKS.md format: pure text functions, shared by the local server and the Cloudflare Worker.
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
