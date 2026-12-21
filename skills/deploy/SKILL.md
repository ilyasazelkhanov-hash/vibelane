---
name: deploy
description: Use when the person wants the app online. Checks that verify, secure and review are done, picks a free hosting option, publishes a preview with deploy_preview (which refuses when checks or the security scan are red and needs the person's yes), checks it with ui_check, and keeps a way back.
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
| Static site (HTML, or a build that outputs files) | `deploy_preview` with `cloudflare` (Cloudflare Pages) or `github_pages` |
| Frontend + serverless functions | A platform that runs functions on a free tier (by hand for now) |
| Needs a database or sign-in | A hosted database with a free tier (the `templates/notes-supabase` template shows Supabase with RLS), plus one of the above |

Rules:

- Free tier, no card, unless the person explicitly decides otherwise. Check the provider's current pricing page together with the person: free limits change.
- Prefer what the project already uses. Do not add a provider just because you know it.
- Explain what the free tier limits mean in practice (sleeping servers, monthly quotas).

## 3. Secrets and settings

1. List the environment variables the app needs (names only, from `.env.example`).
2. The person enters the values in the host's dashboard or CLI themselves. You do not see or type them.
3. Production uses its own keys where the provider supports it (not the development ones).

## 4. Preview, then production

1. Build locally (`run_checks`). The output folder (`dist`, `build`…) must contain `index.html`.
2. Call `deploy_preview` without a token. It runs the checks and `security_scan` on the project and the built folder. `refused`: read `gate`, fix, start again. Never work around it.
3. `needs_confirmation`: show the person `plan` (where, which folder, free limits, any sign-in they must do in their own terminal) and ask. Only after a clear yes, call again with the same arguments and `confirm_token`. The token works once, for 15 minutes, and only if the files did not change.
4. Open the address with `ui_check` (`url`, also with `mobile: true`) and check every acceptance criterion, including sign-in and data with the production settings.
5. Production (Cloudflare `production: true`) only after the person agrees, the same way.
5. Open the production address and repeat the main flow once.

## 5. A way back

- Note the previous working deploy (most hosts can roll back to it in one click) and the checkpoint id.
- If production breaks: roll back first, then debug with the `debug-rescue` skill.

## 6. Tell the person

The public address, where the settings and secrets live, how to roll back, what the free limits are, and what to watch (errors, usage). `cost_report` shows past deploys and checks. Keep it to a short list they can save.
