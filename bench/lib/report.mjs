// Results as JSON (everything) and a Markdown table (the summary people read).

const pct = (x) => (x === null || x === undefined ? '—' : `${Math.round(x * 100)} %`);
const num = (x, d = 0) => (x === null || x === undefined ? '—' : Number(x).toFixed(d));

export function markdown(result) {
  const { meta, summary, runs } = result;
  const lines = [
    `# Bench run ${meta.id}`,
    '',
    `- Agent: ${meta.agent}; model: \`${meta.model}\``,
    `- Machine: ${meta.os}, Node ${meta.node}; vibelane ${meta.vibelane_commit}`,
    `- Tasks: ${meta.tasks.join(', ')}; arms: ${meta.arms.join(', ')}; runs per task and arm: ${meta.k}`,
    `- Started ${meta.started}, finished ${meta.finished ?? 'not yet'}`,
    ...((meta.sessions ?? []).some((s) => s.started !== meta.started)
      ? [
          `- Continued with --resume: ${meta.sessions.map((s) => `${s.started} → ${s.finished ?? 'not finished'} (vibelane ${s.vibelane_commit})`).join('; ')}`,
        ]
      : []),
    `- Repeat: \`${meta.command}\``,
    '',
    '| Task | Arm | Runs | pass@1 | pass^k | Acceptance tests | Security tests failed (mean) | Scanner high (mean) | Own tests green | Tokens (median) | Cost | Minutes (median) | Human needed | vibelane calls (median) | Timeouts | Left out |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const s of summary)
    lines.push(
      `| ${s.task} | ${s.arm} | ${s.runs} | ${pct(s.pass_at_1)} | ${pct(s.pass_hat_k)} (k=${s.k}) | ${pct(s.acceptance_rate)} | ${num(s.security_tests_failed, 1)} | ${num(s.scanner_high, 1)} | ${pct(s.own_tests_pass_rate)} | ${num(s.tokens_median)} | $${num(s.cost_usd_total, 2)} | ${num(s.minutes_median, 1)} | ${s.interventions_total} | ${num(s.kit_tool_calls_median)} | ${s.timeouts} | ${s.left_out} |`,
    );
  lines.push(
    '',
    '## Runs',
    '',
    '| # | Task | Arm | Passed | Acceptance | Failed tests | Own tests | Scanner | Tokens | Minutes | Note |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
  );
  runs.forEach((r, i) =>
    lines.push(
      `| ${i + 1} | ${r.task} | ${r.arm} | ${r.passed ? 'yes' : 'no'} | ${r.acceptance.passed}/${r.acceptance.total} | ${r.acceptance.failed.join('; ').replace(/\|/g, '/') || '—'} | ${r.own_tests.passed ? 'green' : r.own_tests.ran ? 'red' : 'none'} | ${r.scan.high} high | ${num(r.usage.tokens_total)} | ${num(r.minutes, 1)} | ${r.note ?? ''} |`,
    ),
  );
  lines.push(
    '',
    'How to read this: pass@1 is the share of runs that passed every hidden acceptance test. pass^k is the chance that k runs in a row all pass. "Human needed" counts runs that ended by asking a question instead of finishing. "Scanner high" comes from vibelane\'s own scanner, so it favours the kit arm; the hidden security tests do not. "Left out" counts runs that are not in any number: the agent touched the bench repository (where the hidden tests live), or the model provider refused to answer (a usage or rate limit), so the run says nothing about the agent. Each left-out run is listed below with its reason, and the bench runs that slot again.',
    '',
  );
  return lines.join('\n');
}
