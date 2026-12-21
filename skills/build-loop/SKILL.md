---
name: build-loop
description: Use when implementing tasks from TASKS.md, one at a time. Runs the loop find existing code, read docs, save a checkpoint, make a small change, run checks, record evidence, until each task is green.
license: MIT
metadata:
  ru: Цикл разработки по TASKS.md. Найти готовое, прочитать документацию, checkpoint, маленькое изменение, run_checks, доказательство.
  stage: draft
---

# Build loop

Goal: every task ends with green checks and a recorded proof. Small steps, each one reversible.

## The loop (one task at a time)

1. **Pick.** `plan_tasks` with `action: "read"`. Take the first open task. Re-read its check and the acceptance criteria it covers.
2. **Find.** `code_map` with a query for the thing you are about to write (a component name, a route, a helper). If something close exists, extend it.
3. **Read.** For any library call you are not certain about, `docs_lookup` with the library and a topic. Follow the version in package.json, not memory.
4. **Save.** `checkpoint` with `action: "save"` and a short label (`before T3`).
5. **Change.** The smallest change that makes the task's check pass. Add or update a test for the behaviour. No unrelated refactors, renames or formatting sweeps.
6. **Check.** `run_checks`. If it returns `running`, call it again with the `job_id` until it finishes.
7. **Red?** Read the failing output tail. Fix the cause, not the test. Re-run. After three failed attempts on the same error, stop and switch to the `debug-rescue` skill.
8. **Prove.** When green and the task's own check is met, `plan_tasks` with `action: "complete"`, the task `id`, and `evidence`: the command and its result, for example `run_checks: lint, test (14 passed), build — passed`.
9. **Save again.** `checkpoint` save (`after T3`).
10. **Tell.** One or two plain sentences to the person: what now works, what is next. For visible changes, say how they can see it.

## Rules

- Never mark a task done without green `run_checks` after the last change. The Stop hook will send you back if you try.
- Never weaken or delete a test to make it pass. If a test is wrong, say why and ask.
- Never add a dependency without a reason. Check its licence and that it is maintained; prefer what the project already uses.
- Secrets go to `.env` (listed in `.gitignore`) and are read from environment variables. Never print or read `.env`.
- Stay inside the task. New ideas go to the person as suggestions, then to SPEC.md and TASKS.md if they agree.
- If the task turns out bigger than planned, stop, split it with `plan_tasks`, and tell the person.

## When all tasks are done

Run the `verify` skill against every acceptance criterion, then `review` and `secure` before any deploy.
