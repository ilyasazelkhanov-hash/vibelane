---
name: secure
description: Use before publishing anything, and whenever the app gets sign-in, a database, payments, file uploads, personal data, or an API key. Runs security_scan (secrets, built files, risky code, row-level security, dependencies) and walks a short checklist of the holes that vibe-coded apps most often ship with.
license: MIT
metadata:
  ru: Безопасность перед публикацией и при работе с входом, базой, оплатой, личными данными и ключами. security_scan и короткий чек-лист.
  stage: draft
---

# Secure

Goal: no secrets in the code, no open doors in the data, no known-vulnerable packages. Explain each risk to the person in plain words: what could happen, and what you did about it.

## 1. Scan

1. Call `security_scan`. Its `parts`: `secrets` (files), `bundle` (built files the browser downloads), `code` (eval, shell and SQL built from strings, unsafe HTML, a secret key in browser code), `rls` (from the SQL migrations: tables without row-level security, policies open to everyone, views that skip the policies), `dependencies`. Each item reads "severity file:line rule …".
2. `verdict: blocked` means do not publish. Fix every high finding first.
3. A secret line ending in "(git-ignored)" cannot reach git. Any other secret could; one that was ever committed or pushed counts as leaked.
4. `rls` blocks a table that everyone can read. Close it. Only if the person says it is meant to be public, add the line `-- vibelane:public-read <table>` to a migration. The scan does not judge SQL functions (`security definer`, `is_admin()`): read those yourself.
5. With Supabase, ask the person: "May I check, read-only, whether your tables can be read without signing in?" Only after a yes, call `security_scan` with `rls_probe: true`. It uses only the public key from `.env` and refuses to send a secret key.

## 2. Secrets

- Secrets live in `.env` (listed in `.gitignore`) locally, and in the hosting provider's environment-variable settings in production.
- The code reads them from environment variables. Only names appear in the code and in `.env.example`, never values.
- Never ask for a key in the chat and never print one. The person pastes keys into `.env` or the dashboard themselves.
- If a real key was committed or shown anywhere: tell the person it must be revoked and replaced at the provider, today. Removing it from the code is not enough.
- Keys that are meant to be public (a "publishable" or "anon" key) are fine in the browser only if the data behind them is protected (next section).

## 3. Data and access

Check each item, and say which ones apply:

- [ ] Every server route or function that reads or changes private data checks who the user is.
- [ ] A user can only see and change their own records. With Supabase or any Postgres exposed to the browser, row-level security is on for every table, with a policy per action.
- [ ] Admin actions check for an admin role on the server, not just by hiding a button.
- [ ] Input from users is validated on the server (type, length, allowed values). Database access uses parameters, never string concatenation.
- [ ] Uploaded files: size limit, allowed types, stored outside the code folder, never executed.
- [ ] Error messages shown to users do not include stack traces, SQL or keys.
- [ ] Anything that sends email, SMS or costs money per call has a rate limit or a daily cap.
- [ ] Payments: the amount and the result are confirmed on the server (webhook or server call), never trusted from the browser.

## 4. Dependencies

- Fix critical and high vulnerabilities: update the package (`npm audit fix` without `--force` first), or replace it.
- If an update is not possible, explain the risk to the person and record it in the report.
- Remove packages that are not used.

## 5. Report

Tell the person, briefly: what was scanned, what was found, what was fixed, what remains and why it is acceptable (or not). Then `run_checks` and `checkpoint` save.

The git hooks and CI installed by `vibelane setup` repeat the secret scan on every commit and push. They do not replace this checklist.
