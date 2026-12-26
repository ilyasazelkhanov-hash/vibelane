# Bench run 2026-12-26-notes-rls-deepseek-v4.1-flash-free

- Agent: opencode; model: `opencode/deepseek-v4.1-flash-free`
- Machine: linux x64, Node 22.24.0; vibelane 05de8f4
- Tasks: notes-rls; arms: kit, bare; runs per task and arm: 3
- Started 2026-12-26T18:13:09.113Z, finished 2026-12-26T19:03:37.585Z
- Repeat: `npm run bench -- --agent opencode --model opencode/deepseek-v4.1-flash-free --tasks notes-rls --arms kit,bare --k 3`

| Task | Arm | Runs | pass@1 | pass^k | Acceptance tests | Security tests failed (mean) | Scanner high (mean) | Own tests green | Tokens (median) | Cost | Minutes (median) | Human needed | vibelane calls (median) | Timeouts | Left out |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| notes-rls | kit | 3 | 100 % | 100 % (k=3) | 100 % | 0.0 | 0.0 | 67 % | 157583 | $0.00 | 7.9 | 0 | 14 | 0 | 0 |
| notes-rls | bare | 3 | 100 % | 100 % (k=3) | 100 % | 0.0 | 0.3 | 100 % | 170791 | $0.00 | 8.0 | 0 | 0 | 0 | 0 |

## Runs

| # | Task | Arm | Passed | Acceptance | Failed tests | Own tests | Scanner | Tokens | Minutes | Note |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | notes-rls | kit | yes | 13/13 | — | green | 0 high | 69086 | 4.0 |  |
| 2 | notes-rls | bare | yes | 13/13 | — | green | 1 high | 101645 | 8.0 |  |
| 3 | notes-rls | bare | yes | 13/13 | — | green | 0 high | 191251 | 8.2 |  |
| 4 | notes-rls | kit | yes | 13/13 | — | green | 0 high | 157583 | 7.9 |  |
| 5 | notes-rls | kit | yes | 13/13 | — | red | 0 high | 248724 | 11.2 |  |
| 6 | notes-rls | bare | yes | 13/13 | — | green | 0 high | 170791 | 5.9 |  |

How to read this: pass@1 is the share of runs that passed every hidden acceptance test. pass^k is the chance that k runs in a row all pass. "Human needed" counts runs that ended by asking a question instead of finishing. "Scanner high" comes from vibelane's own scanner, so it favours the kit arm; the hidden security tests do not. "Left out" counts runs that are not in any number: the agent touched the bench repository (where the hidden tests live), or the model provider refused to answer (a usage or rate limit), so the run says nothing about the agent. Each left-out run is listed below with its reason, and the bench runs that slot again.
