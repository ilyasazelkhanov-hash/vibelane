---
name: verify
description: Use before saying that something is done, works, or is fixed, and at the end of a build. Proves each acceptance criterion with command output or a check in the browser, and reports honestly what could not be checked.
license: MIT
metadata:
  ru: Проверка перед словом «готово». Каждый критерий приёмки доказан выводом команды или проверкой в браузере; честно сказать, что не проверено.
  stage: draft
---

# Verify

Goal: "done" means proven. The person can trust your word because every claim comes with evidence.

## 1. Machine checks

1. `run_checks` with no arguments. Wait for the final status.
2. All listed checks must pass. If a check is missing (no test script, no build), that is a gap: add it or report it.
3. Note the numbers: tests passed, warnings, build output size if shown.

## 2. Every acceptance criterion

Open SPEC.md. For each criterion, pick the strongest proof available:

| Strength | Proof |
| --- | --- |
| Best | An automated test that does exactly what the criterion says, passing in `run_checks` |
| Good | You ran the app and checked it in a browser: `ui_check` (console errors, accessibility, screenshot) or a browser tool |
| Weak | You read the code and believe it works: say so, and say it is not verified |

For a web app, start the dev server (or build), call `ui_check` with its `url` or let it serve the built folder, and look at the screenshot. `ui_check` needs a browser download the first time: ask the person, then pass `install: true`. Click through the criterion as a user would. Try the sad path too: empty input, wrong value, page reload, a narrow phone-sized window.

## 3. Report

Write a short report for the person:

```
Checks: lint ✓, test ✓ (23 passed), build ✓ — run_checks, just now
AC1 Adding a note shows it in the list — ✓ test notes.spec "adds a note"; seen in browser
AC2 Notes survive a reload — ✓ seen in browser after reload
AC3 Empty note shows a hint — ✗ not working: the hint does not appear; fixing next
Not checked: Safari on iPhone (no device here)
```

Rules:

- Never write ✓ without saying how it was checked.
- Red is reported as red. Never hide a failure, skip it, or call it "minor" without the person's agreement.
- If something could not be checked (no device, no account, needs a real payment), say so plainly and suggest how the person can check it.

## 4. Definition of done

Done only when all of these hold:

- [ ] `run_checks` passed after the last change.
- [ ] Every acceptance criterion has a ✓ with a proof, or the person agreed to move it out of scope.
- [ ] `security_scan` has no high findings (see the `secure` skill).
- [ ] TASKS.md has every task completed with evidence.
- [ ] A checkpoint was saved after the final state.

Then offer the `review` skill for a fresh look, and `deploy` if the person wants it online.
