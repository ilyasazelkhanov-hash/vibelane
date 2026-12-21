---
name: plan
description: Use when SPEC.md is ready (spec_check says ready) and work has not started, or before a large change. Splits the spec into small tasks in TASKS.md, each with its own check, using the plan_tasks tool.
license: MIT
metadata:
  ru: План из спецификации. Маленькие задачи в TASKS.md, у каждой своя проверка; инструмент plan_tasks.
  stage: draft
---

# Plan

Goal: a TASKS.md where every task is small, ordered, and has a check that proves it is done.

## 1. Read before planning

1. `spec_check` must say `ready`. If not, go back to the `spec` skill.
2. `code_map` (no query) to see what already exists. Reuse it; do not plan to rebuild it.
3. `docs_lookup` for the main framework if you are not sure how its project layout or tests work today.

## 2. Cut the work

Rules for each task:

- 15 to 60 minutes of agent work. Bigger tasks get split.
- A vertical slice the person could see or a test could prove, not "write all models".
- `check`: a command (`npm test -- cart`) or a visible result ("the list shows 3 items after reload"). Never "looks good".
- `covers`: the acceptance criteria numbers it moves forward (AC1 is the first criterion in SPEC.md).

Order:

1. T1 is always the skeleton plus checks: the app starts, and `lint`, `test` and `build` scripts exist and pass, even if tests are trivial. Without checks, nothing later can be proven.
2. The riskiest unknown next (sign-in, payments, an external API), so surprises come early.
3. Data before screens that need it; one happy path end to end before polish.
4. Security tasks (row-level security, input validation) inside the feature tasks, not at the end.
5. Last: a task for the `verify` skill run against every acceptance criterion.

## 3. Write it

Call `plan_tasks` with `action: "write"` and the list. Read its `warnings`:

- "Acceptance criteria with no task" → add a task or ask the person whether the criterion can wait.
- A task outside 15–60 minutes → split or merge it.

If TASKS.md already has completed tasks, `plan_tasks` refuses to overwrite it. Ask the person first, then pass `replace: true`.

## 4. Show the person

Explain the plan in plain words: how many tasks, what they will see after the first two or three, and where the risky part is. For more than 10 tasks, ask for a go-ahead before starting.

Save a checkpoint, then start the `build-loop` skill.

## Example task

```
- [ ] **T3** Save a note and show it in the list
  - Check: npm test -- notes (adding a note returns it in the list); after reload the note is still there
  - Plan: 40 min · covers AC1, AC3
```
