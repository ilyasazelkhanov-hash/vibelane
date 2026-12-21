---
name: spec
description: Use before writing code for a new app or a new feature, when SPEC.md is missing, or when spec_check says the spec needs work. Interviews the person one question at a time and writes a SPEC.md with checkable acceptance criteria.
license: MIT
metadata:
  ru: Спецификация до кода. Вопросы по одному, SPEC.md с проверяемыми критериями приёмки, согласие человека.
  stage: draft
---

# Spec

Goal: a short SPEC.md that the person agrees with and that a machine can check. Most failed vibe-coded apps fail here: nobody wrote down what "works" means.

## 1. Interview

Ask one question at a time. Offer two or three concrete options when the person hesitates. Keep notes, do not show a form.

1. What problem does the app solve, for whom? (Goal, Users)
2. What is the one main thing a user does? Walk through it step by step. (Main flow)
3. What must be there in the first version, and what can wait? (Scope, Out of scope)
4. What data is stored? Who may see or change it? Is there sign-in? (Data, Access)
5. Any money, personal data, or messages to real people? (Risk: these need the `secure` skill)
6. Where should it run, and is "free" a hard limit? (Constraints)
7. How will you know it works? Describe what you would click and see. (Acceptance criteria)

If an answer is vague ("fast", "nice", "simple"), ask for something visible or a number: "fast = the list appears in under 1 second on a phone".

## 2. Write SPEC.md

Use these headings (English or Russian both work with `spec_check`):

```markdown
# <App name>

## Goal
One or two sentences: the problem and who has it.

## Users
Who uses it and what they want to get done.

## Scope
- Feature in the first version

## Out of scope
- What we deliberately do not build now

## Acceptance criteria
- <Action> → <visible result>. One behaviour per line, checkable by a test or by looking.

## Definition of done
- `npm test` and `npm run build` pass (or the project's own checks).
- Each acceptance criterion was shown working in the browser.
- security_scan has no high findings.

## Constraints
- Free tier only, no card. Data: ... Sign-in: ...
```

Rules for acceptance criteria:

- Start with what the user does, end with what they see. "Clicking Save shows the note in the list."
- 3 to 10 criteria for a first version. More means the scope is too big: move items to Out of scope.
- Include one sad path: empty input, wrong password, no network.
- No implementation words (React, table, endpoint) unless the person asked for them.

## 3. Check and agree

1. Call `spec_check`. Fix every missing section and issue; ask the person the questions it returns, one at a time.
2. Repeat until `status` is `ready`.
3. Read the acceptance criteria back to the person in plain words and ask: "Is this what you want for the first version?" Do not continue without a clear yes.
4. Save a checkpoint (`checkpoint` save) so the agreed spec is kept.

Next: the `plan` skill.

## Changing the spec later

When the person asks for something new mid-build, add it to SPEC.md first (criteria included), run `spec_check`, then `plan_tasks` again. Never build features that are not in the spec.
