# Notes with sign-in (Supabase)

**English** · [Русский](#русский)

A small notes app: people sign in with email and password, and each person sees only their own
notes. It has no dependencies and no build tools: plain HTML, CSS and JavaScript.

Who can see what is enforced in the database by **row-level security** (RLS), in
`supabase/migrations/0001_notes.sql`. The browser only gets the public (publishable) key.

Status: draft. The checks and the deploy gate were tested; a run against a live Supabase project was not.

## Start

1. Create a free project at [supabase.com](https://supabase.com).
2. Open the SQL editor in Supabase, paste `supabase/migrations/0001_notes.sql`, and run it.
3. Copy `.env.example` to `.env`. Fill in `SUPABASE_URL` and the **publishable** key
   (Project Settings → API Keys). Never use the secret key here.
4. `npm run build`, then `npm test`.
5. Ask your agent to publish: it calls `deploy_preview`, which runs the checks and the security scan
   first and asks you before publishing.

## What keeps it safe

- `alter table … enable row level security` plus policies that compare `auth.uid()` with `user_id`.
- `scripts/build.mjs` stops if a secret key is put where the public key belongs.
- `tests/` fail if a table loses RLS, if the browser code mentions a secret key, or if notes are
  inserted as HTML.
- vibelane's `security_scan` and `deploy_preview` refuse to publish a version without RLS or with a
  secret in the code.

---

## Русский

Небольшое приложение для заметок: вход по почте и паролю, каждый видит только свои заметки. Без
зависимостей и сборщиков: обычные HTML, CSS и JavaScript.

Кто что видит, решает база данных через **row-level security** (RLS) в
`supabase/migrations/0001_notes.sql`. Браузер получает только публичный ключ.

Статус: черновик. Проверки и ворота перед публикацией протестированы; запуск на настоящем проекте Supabase — нет.

## Как начать

1. Создайте бесплатный проект на [supabase.com](https://supabase.com).
2. Откройте SQL editor в Supabase, вставьте `supabase/migrations/0001_notes.sql` и выполните.
3. Скопируйте `.env.example` в `.env`. Впишите `SUPABASE_URL` и **публичный** ключ (publishable,
   Project Settings → API Keys). Секретный ключ сюда не вставляйте никогда.
4. `npm run build`, затем `npm test`.
5. Попросите агента опубликовать: он вызовет `deploy_preview`, который сначала запустит проверки и
   сканер безопасности, а перед публикацией спросит вас.
