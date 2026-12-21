// Metrics over repeated runs. n runs of one task in one arm, c of them passed.

/** Binomial coefficient as a float (n is small here). */
export function choose(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

/** pass@k: chance that at least one of k runs passes (unbiased estimator, Chen et al. 2021). */
export function passAtK(n, c, k) {
  if (n < k) return null;
  return 1 - choose(n - c, k) / choose(n, k);
}

/** pass^k: chance that all k runs pass, i.e. how reliably it works (tau-bench). */
export function passHatK(n, c, k) {
  if (n < k) return null;
  return choose(c, k) / choose(n, k);
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** One row per task and arm. */
export function summarize(runs, k) {
  const groups = new Map();
  for (const r of runs) {
    const key = `${r.task}\u0000${r.arm}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map((all) => {
    // A run that touched the bench repository could have seen the hidden tests: it does not count.
    const list = all.filter((r) => !r.contaminated && !r.left_out);
    const n = list.length;
    const c = list.filter((r) => r.passed).length;
    const ok = (f) => list.map(f).filter((x) => typeof x === 'number');
    return {
      task: all[0].task,
      arm: all[0].arm,
      left_out: all.length - list.length,
      runs: n,
      passed: c,
      pass_at_1: passAtK(n, c, 1),
      pass_hat_k: n ? passHatK(n, c, Math.min(k, n)) : null,
      k: Math.min(k, n),
      acceptance_rate: mean(
        ok((r) => (r.acceptance.total ? r.acceptance.passed / r.acceptance.total : 0)),
      ),
      security_tests_failed: mean(ok((r) => r.acceptance.security_failed)),
      scanner_high: mean(ok((r) => r.scan.high)),
      own_tests_pass_rate: mean(ok((r) => (r.own_tests.passed ? 1 : 0))),
      tokens_median: median(ok((r) => r.usage.tokens_total)),
      cost_usd_total: ok((r) => r.usage.cost_usd).reduce((a, b) => a + b, 0),
      minutes_median: median(ok((r) => r.minutes)),
      interventions_total: ok((r) => r.interventions).reduce((a, b) => a + b, 0),
      kit_tool_calls_median: median(ok((r) => r.usage.kit_tool_calls)),
      timeouts: list.filter((r) => r.timed_out).length,
    };
  });
}
