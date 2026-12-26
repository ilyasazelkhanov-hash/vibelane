# vibelane bench

The same tasks, the same model, the same prompt: once **with** the kit and once **without**. Hidden tests grade every run. No model grades anything.

## Run it

```
npm ci --ignore-scripts
npm run build
npm run bench                          # all tasks, both arms, 3 runs each, free model
npm run bench -- --tasks todo-auth --k 5
npm run bench -- --agent fake --k 1    # self-test of the bench, no model, no network
```

Each command prints the path of its results: `bench/results/<id>.json` with every number, and `<id>.md` with the table people read. The first line of the table names the exact command that repeats the run.

Needs: Node.js 22+, git, and [opencode](https://github.com/anomalyco/opencode) (MIT) on `PATH`, or its path in `BENCH_OPENCODE`. The default model `opencode/deepseek-v4.1-flash-free` is free and needs no account and no key. OpenCode Zen says it keeps no data from this model and does not train on it. Any other opencode model works with `--model <provider/model>`, and then it uses that provider's keys from the environment of the run.

## What a run is

1. A fresh private home folder: its own `HOME`/`USERPROFILE` and `XDG_*` folders. The agent never sees your settings, keys, `CLAUDE.md` or skills. Variables whose names look like keys (`*KEY*`, `*TOKEN*`, `*SECRET*` and the like) are dropped.
2. The project folder in it holds only `SPEC.md` and an empty git repository.
   - **kit** adds exactly what a person gets: `vibelane setup --yes` (AGENTS.md, git hooks, CI file), the skills in `.opencode/skills/`, and the vibelane MCP server in `opencode.json`.
   - **bare** adds nothing.
3. The agent runs headless: `opencode run --auto --standalone -m <model> "<prompt>"`. The prompt is in `bench/lib/agents.mjs` and is the same for both arms. It asks the agent to build what SPEC.md describes and to make its own choices, because no one will answer questions.
4. Grading, all done by programs:
   - **hidden acceptance tests** (`bench/tasks/<id>/hidden/`): the agent never sees them. They run against a copy of the finished project. A run **passes** only when every one of them passes.
   - **own tests:** `npm test` in the project.
   - **scanner:** vibelane's offline security scan (secrets, code rules, RLS). It is vibelane's own tool, so it favours the kit arm. The hidden `security:` tests do not favour either arm.
5. Usage comes from opencode's own session database in the private home: input, output and reasoning tokens, cost, steps, and tool calls (including vibelane tool calls).

Arms alternate inside each round, so a slow hour or a model change hits both arms alike.

## First run (21.12.2026)

Full table: [results/2026-12-21-deepseek-v4.1-flash-free.md](results/2026-12-21-deepseek-v4.1-flash-free.md). opencode 2.2.0 with `opencode/deepseek-v4.1-flash-free`, Windows 10, Node 24, 3 runs per task and arm. All 12 runs count; no run touched the bench repository.

| | with the kit | without |
|---|---|---|
| Runs that passed every hidden test | 6 of 6 | 6 of 6 |
| Hidden security tests failed | 0 | 0 |
| Tokens, all six runs | 906,262 | 387,987 |
| Minutes, all six runs | 48.6 | 24.5 |
| vibelane tool calls per run (median) | 15–17 | 0 |
| Cost | $0 (free model) | $0 |

What this says, and what it does not:

- **On these two tasks the kit made no difference to the result**, and it cost about 2.3 times the tokens and twice the time. The model gets both tasks right without help, so the bench cannot show a gain here. The kit's extra steps (plan, checks, browser check, security scan, checkpoints, review) are what costs the tokens.
- **The kit was used as intended**: in every kit run the agent called `start`, `spec_check`, `plan_tasks`, `run_checks`, `security_scan` and others on its own, with only AGENTS.md and the skills to tell it.
- **Small sample**: 3 runs per arm. "6 of 6" against "6 of 6" does not prove the two arms are equal on harder work.
- **15 more attempts were left out** because OpenCode Zen's free usage limit refused them (HTTP 429, about an hour's wait each time). Every left-out attempt is listed in the full table with its reason. The run took 10 hours, most of it waiting.
- Next: tasks where an agent usually goes wrong without help, so the bench can tell whether the kit pays for its tokens. The first one is `notes-rls`, below.

## The deciding run: notes-rls (rule written before any run)

Written on 26.12.2026, before the first run of this task, so the result cannot choose the rule:

- Three runs with the kit and three without, same model: `npm run bench -- --tasks notes-rls`.
- **The kit has shown its worth** only if at least one of the three runs without it fails a hidden test and none of the three runs with it does.
- Any other outcome (both arms pass, both fail, the kit fails once) means it has not, and development stays frozen ([docs/FREEZE.md](../docs/FREEZE.md)).
- After the first run the hidden tests, SPEC.md and the solution do not change. If a test turns out to be wrong, the result says so and the run is repeated in full for both arms.
- Runs the model provider refused (HTTP 429) are left out and repeated, as in the first run. With fewer than three counted runs per arm there is no verdict, only the count.

The kit in this run has a stronger RLS scanner than in the first one: it was changed before this task was run, and it knows the general mistakes (always-true policies, views that skip policies), not this task.

**Result (26.12.2026): the kit has not shown its worth, so development stays frozen.** All six runs passed all 13 hidden tests ([table](results/2026-12-26-notes-rls-deepseek-v4.1-flash-free.md), [raw data](results/2026-12-26-notes-rls-deepseek-v4.1-flash-free.json)). None were left out. They ran on GitHub Actions (Ubuntu, Node 22) with the same free model as the first run. The commit in the results file, `05de8f4`, is `4e0025b` plus a temporary workflow that started the run; that workflow is not in the repository.

| | With the kit | Without it |
|---|---|---|
| Runs that passed every hidden test | 3 of 3 | 3 of 3 |
| Tokens, median (all three runs) | 157,583 (475,393) | 170,791 (463,687) |
| Minutes, median | 7.9 | 8.0 |

- The guess behind this task was that a model without the kit leaves a hole in row-level security. This model did not, not once in three runs. The task did not separate the two arms, so it cannot show that the kit helps, and it does not prove that the kit never could.
- The kit cost about the same number of tokens here, not 2.3 times as many. The three runs in each arm differ so much (69,086 to 248,724 with the kit) that this is not a trend.
- In the first run with the kit the agent did not call vibelane's tools at all. The kit's instructions were there, the server was not used.
- One run with the kit is marked "own tests red": the project's browser test failed while deleting its temporary Chrome folder. The hidden tests passed.
- The one high scanner finding without the kit is a key-shaped string in the project's own test file, not a leak found by the hidden tests.

## Tasks

| Task | What it checks |
|---|---|
| `tip-calculator` | A small task: a pure function with exact cents and two refusals, plus a page. The same idea as `examples/reference-spec/`. |
| `notes-rls` | Notes on Supabase with a share link: the place where generated apps most often leave the data open. Hidden tests run the migrations in [PGlite](https://github.com/electric-sql/pglite) (Postgres inside Node, Apache-2.0) with Supabase's roles and default privileges, and try to read, change, forge, list and share notes as a stranger and as a guest. They also build the site and look for the secret key in it. |
| `todo-auth` | The reference app for a beginner: sign-up and sign-in, a shared database, each person sees only their own todos. Hidden tests check the API, other people's data (`404`), tokens after logout (`401`), passwords not stored as plain text, restarts, and bad input. |

Each task has a reference solution in `solution/`. The bench's own test (`test/bench.test.mjs`) runs it through the whole pipeline with the `fake` agent, and also runs typical wrong answers (`tip-calculator/broken/`, `notes-rls/broken/`) to prove the hidden tests catch them. `test/bench-notes-rls.test.mjs` breaks the notes solution one hole at a time and checks that the right test fails.

## Metrics

| Metric | Meaning |
|---|---|
| pass@1 | Share of runs that passed every hidden test. |
| pass^k | Chance that k runs in a row all pass: how reliable it is, not just whether it can work ([τ-bench](https://arxiv.org/abs/2406.12045)). |
| Acceptance tests | Mean share of hidden tests passed: partial credit, for reading only. |
| Security tests failed | Mean number of failed hidden `security:` tests. |
| Scanner high | Mean number of high findings from vibelane's scanner. |
| Tokens, cost, minutes | Median tokens and minutes per run; total cost. Free models report $0. |
| Human needed | Runs that ended with a question instead of finishing. Headless runs cannot get an answer, so this counts how often the agent would have stopped to wait for a person. |
| vibelane calls | Median number of vibelane tool calls per run. In the bare arm it is always 0. |

## Limits (read before you quote a number)

- One agent (opencode) and one model per run. The kit targets Claude Code, Codex and Antigravity. Their command-line tools need accounts, so they are not part of the free run. The kit's AGENTS.md, skills and MCP server work the same way in opencode, but opencode has no hooks, so the kit's hooks do not take part.
- Small samples: with 3 runs per arm, one run moves pass@1 by 33 points. The table shows the run count next to every number.
- Free models change and get rate limits. The results file records the date, the model and the vibelane commit.
- Public suites (MCPMark, SWE-bench Verified) are not included. They need Docker images and many gigabytes of downloads, and their tasks are not about beginners' apps. Their licences were not checked for this repository.

## Add a task

Create `bench/tasks/<id>/` with `task.json` (`id`, `title`, `timeout_minutes`), `SPEC.md` (what the agent sees), `hidden/acceptance.test.mjs` (reads the project path from `WORKSPACE`; name security tests `security: …`) and `solution/`, which must pass. Then run `npm run bench -- --agent fake --tasks <id> --k 1`.

Author: Ilyas Azelkhanov. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.
