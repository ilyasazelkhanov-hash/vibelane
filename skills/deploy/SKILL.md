---
name: deploy
description: Use when the person wants the app online. Checks that verify, secure and review are done, picks a free hosting option, has the person set secrets in the host's dashboard, deploys a preview first, checks it against the acceptance criteria, and keeps a way back.
license: MIT
metadata:
  ru: Выкладка в интернет. Сначала verify, secure, review; бесплатный хостинг; секреты задаёт человек в панели хостинга; сначала превью, проверка по критериям, путь назад.
  stage: draft
---

# Deploy

Goal: the app is online, works at its public address exactly as it did locally, and the person knows how to roll back.

Publishing is outward-facing and hard to undo. Ask the person before each publishing step, and never publish without their clear yes.

## 1. Preconditions

All must hold. If one does not, do that skill first:

- [ ] `verify`: checks green, every acceptance criterion proven.
- [ ] `secure`: `security_scan` verdict is not `blocked`; secrets only in environment variables.
- [ ] `review`: high findings fixed.
- [ ] A checkpoint of the exact state you are about to publish.
- [ ] The code is pushed to a git host the person controls, if the hosting option deploys from git.

## 2. Choose where

Match the app to the simplest free option that fits:

| App | Typical free option |
| --- | --- |
| Static site (HTML, or a build that outputs files) | A static hosting service with a free tier |
| Frontend + serverless functions | A platform that runs functions on a free tier |
| Needs a database or sign-in | A hosted database service with a free tier, plus one of the above |

Rules:

- Free tier, no card, unless the person explicitly decides otherwise. Check the provider's current pricing page together with the person: free limits change.
- Prefer what the project already uses. Do not add a provider just because you know it.
- Explain what the free tier limits mean in practice (sleeping servers, monthly quotas).

## 3. Secrets and settings

1. List the environment variables the app needs (names only, from `.env.example`).
2. The person enters the values in the host's dashboard or CLI themselves. You do not see or type them.
3. Production uses its own keys where the provider supports it (not the development ones).

## 4. Preview, then production

1. Build locally once more (`run_checks`). The build command and output folder must match what the host expects.
2. Deploy a preview (most hosts create one per branch or per deploy). Share the preview link with the person.
3. Check the preview against every acceptance criterion, in a real browser, including a phone-sized window. Check that sign-in and data work with the production settings.
4. Only after the person agrees: promote or deploy to production.
5. Open the production address and repeat the main flow once.

## 5. A way back

- Note the previous working deploy (most hosts can roll back to it in one click) and the checkpoint id.
- If production breaks: roll back first, then debug with the `debug-rescue` skill.

## 6. Tell the person

The public address, where the settings and secrets live, how to roll back, what the free limits are, and what to watch (errors, usage). Keep it to a short list they can save.
