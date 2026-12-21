---
name: debug-rescue
description: Use when checks keep failing after two or three attempts, the app suddenly broke, you are going in circles, or the person says everything is broken. Stops the guessing, saves the state, finds the cause step by step, and rolls back to the last green checkpoint if needed.
license: MIT
metadata:
  ru: Спасение, когда всё сломалось или агент ходит по кругу. Остановиться, сохранить состояние, найти причину по шагам, при необходимости откатиться к зелёной точке.
  stage: draft
---

# Debug rescue

Goal: get back to green without making things worse. Random edits are what turn one bug into five.

## 1. Stop and save

1. Stop editing code.
2. `checkpoint` save with label `broken: <short description>`. The broken state is evidence; keep it.
3. Tell the person in one sentence: "Something broke; I am switching to careful mode and will report what I find."

## 2. Reproduce

1. `run_checks` and read the whole failing output, not just the last line. The first error is usually the real one.
2. Find the smallest way to see the failure: one test, one command, one page.
3. Write down exactly what you expected and what happened instead.

## 3. Find what changed

1. `checkpoint` list. Find the last checkpoint where checks were green (your labels help: `after T3`).
2. Compare: what files changed since then? (`review_pack` with `base: "refs/vibelane/checkpoints/<id>"`.)
3. Most breakages come from the last change. Look there first.

## 4. One hypothesis at a time

Loop, at most five rounds:

1. State one hypothesis in a sentence: "The date is parsed as UTC, so the test fails after midnight."
2. Make one small change that tests it, or add a log line, or write a failing test that shows it.
3. `run_checks`.
4. Keep the change only if it moved things in the right direction; otherwise undo it.

For errors that come from a library or framework, `docs_lookup` with the error text as the topic before changing code. Check the installed version in package.json.

## 5. When to roll back

Roll back when any of these is true:

- Five rounds did not find the cause.
- The fix would need large changes the person has not agreed to.
- The person needs a working app now.

Ask first: "I can return the project to checkpoint <id> (<label>, checks were green). Changes after it will be set aside but kept in a safety checkpoint. OK?" Then `checkpoint` restore with `confirm: true`. Run `run_checks` to confirm green.

After a rollback, redo the lost work in smaller steps with the `build-loop` skill.

## 6. Report honestly

Tell the person: what broke, the cause (or that it is still unknown), what you did, and what state the project is in now. Never claim it is fixed without a green `run_checks`.

## Signs you are going in circles

- The same error after three different fixes.
- You are changing tests to make them pass.
- You are about to "rewrite it from scratch" without asking.
- You are editing files unrelated to the failing check.

Any of these: go back to step 1.
