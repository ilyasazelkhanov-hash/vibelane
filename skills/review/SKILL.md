---
name: review
description: Use when a feature or the whole first version is finished, before merging or publishing. Builds a review pack with review_pack and gets a reviewer with fresh context to look for spec mismatches, bugs and security holes, not style.
license: MIT
metadata:
  ru: Ревью свежим взглядом. review_pack, отдельный ревьюер ищет несоответствие спецификации, ошибки и дыры, а не стиль.
  stage: draft
---

# Review

Goal: someone who did not write the code checks it against the spec. The author (you) is the worst reviewer of your own work: you see what you meant, not what you wrote.

## 1. Build the pack

1. Make sure `run_checks` is green first. Reviewing red code wastes the reviewer.
2. Call `review_pack`. By default it compares with the last commit (`HEAD`); pass `base` (for example `main`) to review a whole branch.
3. The pack has the changed files with line counts, the diff (secrets masked), the acceptance criteria from SPEC.md, and a brief for the reviewer.

If `truncated` is true, the diff is too big for one review: review per area (pass a narrower `base`, or split by task).

## 2. Get a fresh reviewer

In order of preference:

1. A separate agent or sub-agent that starts with no context except the pack (for example a sub-agent in Claude Code, a new Codex session, a different model).
2. A new chat session with only the pack pasted in.
3. If neither is possible: you, but in a separate pass. Re-read SPEC.md first, then go criterion by criterion through the diff, as if someone else wrote it.

Give the reviewer the `brief` from the pack word for word. It asks for: behaviour that does not match a criterion, bugs and unhandled cases, security holes. It tells the reviewer to skip style.

## 3. Triage findings

For each finding:

| Severity | Action |
| --- | --- |
| high (wrong behaviour, data loss, security hole) | Fix now, add a test that would have caught it |
| medium (edge case, unclear error, missing check) | Fix now if small; otherwise add a task to TASKS.md and tell the person |
| low / style | Note it; do not spend the person's time on it |

If you disagree with a finding, say why in one sentence and let the person decide. Do not argue the reviewer down silently.

## 4. Close the loop

1. Fix, then `run_checks` again.
2. If any high finding was fixed, run `review_pack` again for the changed part.
3. Tell the person in plain words: how many findings, what was fixed, what was left and why.
4. `checkpoint` save.

Next: `secure` (if not done yet) and `deploy`.
