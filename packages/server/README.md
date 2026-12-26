# vibelane MCP server

The MCP server of [vibelane](../../README.md). It runs on your computer over stdio and gives your agent twelve tools:

| Tool | What it does |
|---|---|
| `start` | Call first. Shows the project (stack, checks, git) and the next step. |
| `spec_check` | Checks SPEC.md for goal, users, acceptance criteria and definition of done; finds placeholders, vague criteria and contradictions; returns questions for the person. Read-only. |
| `plan_tasks` | Writes, reads and completes TASKS.md: small tasks, each with its own check. Completing a task needs evidence. Warns about criteria with no task. |
| `code_map` | Project map (folders, languages, key files) or code search (ripgrep when installed, plain Node otherwise). Read-only. |
| `review_pack` | Diff + new files + acceptance criteria + a brief for a fresh-context reviewer (spec mismatches, bugs, security; not style). Secrets masked. Read-only. |
| `run_checks` | Runs the project's own `lint`, `typecheck`, `test` and `build` scripts (or `ruff` and `pytest`) and reports what failed. Long runs return a `job_id` to poll. |
| `ui_check` | Opens a page in a headless browser (a URL, or the built site served on 127.0.0.1): console errors, accessibility problems (axe-core), a screenshot. The browser is downloaded only after the person agrees (`install: true`). |
| `security_scan` | Leaked keys, tokens and passwords in files and in built files (values are never shown); risky code (built-in rules, plus Semgrep CE if installed); row-level security read from SQL migrations: tables without it, policies that let everyone (or everyone signed in) read, add, change or delete rows of others, and views that skip the policies. A table that is public on purpose gets the line `-- vibelane:public-read <name>` in a migration (`public-insert` for forms). It cannot judge what your own SQL functions decide; vulnerable dependencies (`npm audit`; OSV for pinned `requirements.txt`). With the person's consent, `rls_probe` checks read-only whether Supabase tables can be read with the public key. |
| `docs_lookup` | Gets current documentation for a library: llms.txt → DeepWiki → GitMCP → GitHub README → Context7 (only with `CONTEXT7_API_KEY`). |
| `checkpoint` | Saves, lists and restores snapshots of the project files. Uses git refs under `refs/vibelane/`, so branches, commits and the staging area are never touched. Restore needs `confirm: true`. |
| `deploy_preview` | Publishes the built folder to Cloudflare Pages (`npx wrangler@4`) or GitHub Pages (a normal push to `gh-pages`). Runs the checks and the security scan first and refuses when they are red. The first call returns a plan and a one-time `confirm_token`; only a second call with that token, after the person's yes, publishes. |
| `cost_report` | Local journal of checks, scans, UI checks and deploys: counts, outcomes, time, and costs where a platform reports them. Read-only. |

No keys, accounts or card are needed. Every tool answers with `structuredContent` that matches its `outputSchema`, plus the same data as text. Errors say what happened and what to do next.

## Safety

- Every path is resolved inside the project folder; paths and links that lead outside are refused.
- Programs run without a shell (argument arrays). On Windows, `npm`/`pnpm`/`yarn`/`bun` are `.cmd` files that only start through `cmd.exe`: for those, every argument must match a strict pattern (letters, digits, `:._@/=-`), and the only arguments are fixed script names.
- Network requests go only to public `https` addresses; private, loopback and link-local addresses are blocked on every redirect. Responses are size- and time-limited. Text from the internet is marked as untrusted.
- Output that looks like a credential is masked before it leaves the server.
- Publishing needs green checks, a security scan without blockers, and a second call with a one-time token after the person says yes. The token is tied to the target, the folder and the exact files.
- No telemetry.

## Command line

`vibelane` below stands for `node <your copy>/packages/server/dist/bin.js`: the package is not on npm, and the name there is not ours. With no command it starts the MCP server (your agent does this). With a command:

| Command | What it does |
|---|---|
| `vibelane setup [--yes] [--platform claude,codex,antigravity]` | Shows the plan, asks, then adds: a vibelane section in AGENTS.md, agent hooks for the three platforms, git `pre-commit` (secret scan) and `pre-push` (lint, type check) hooks in pure Node, `.env` in `.gitignore`, and a CI workflow. Never replaces a hook it did not write. |
| `vibelane doctor` | Plain-language check of Node, git, `.env` safety, checks, guard rails and agent connection; each problem comes with what to do. |
| `vibelane connect <claude\|codex\|antigravity\|cursor\|vscode\|all>` | Prints the config that starts this copy. `--write` merges it into the client's file and keeps a backup (Claude Code, Codex, Antigravity only). `--scope user\|project`, `--url https://…` for a remote server. |
| `vibelane connect profiles` | Lists integration profiles (Supabase read-only, Neon, Sentry, PostHog, Stripe sandbox, shadcn, compat): what each may do and what works without it. |
| `vibelane connect <client> --profile supabase [--project <ref>] [--write]` | Adds the provider's own MCP server next to vibelane. vibelane does not proxy it and never sees a key: you sign in with the provider in the browser. See [docs/FREE-SERVICES.md](../../docs/FREE-SERVICES.md). |
| `vibelane scan` | `security_scan` from the terminal (without the network probe); exit code 1 when publishing should be blocked. |
| `vibelane uninstall [--yes]` | Removes what setup added; keeps files you changed. |

Messages follow the system language or `--lang ru|en`. All CLI text is in `src/cli/messages.ts`.

## Guard rails (hooks)

- **Agent hooks** (Claude Code, Codex, Antigravity): block reading `.env` and key files, `~/.ssh`, `git push --force`, `rm -rf` outside the project, installing packages from links or files, and `curl … | sh`. An action the hook cannot check (broken or empty input, a crash, no answer in 10 s) is refused, not let through. After a file is written, a quick secret scan runs. When the agent wants to stop after changing code without green `run_checks`, it is sent back (at most three times in a row, and only in projects where the vibelane server is used).
- **Git hooks**: `pre-commit` scans staged files for secrets; `pre-push` runs `lint` and `typecheck` if they exist.
- **CI**: secret scan, the project's checks, `npm audit --audit-level=high`.

Hook scripts are generated from `src/hooks/` into `hooks/scripts/` (the plugin) and `.vibelane/hooks/` (a project after setup). The server keeps a small state file per project in `~/.vibelane/state/`, outside the project.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `VIBELANE_PROJECT_ROOT` | current folder | The project folder the tools may touch |
| `VIBELANE_LANG` | system language | `ru` or `en` for messages |
| `VIBELANE_CHECK_TIMEOUT_MS` | `900000` | Time limit for one check |
| `VIBELANE_DOCS_SOURCES` | all | Comma list of `llms_txt,deepwiki,gitmcp,github_readme,context7` |
| `CONTEXT7_API_KEY` | — | Optional. Set it in the environment, never in chat |
| `VIBELANE_STATE_DIR` | `~/.vibelane/state` | Where the hooks and the server keep per-project state and the run journal |
| `VIBELANE_JOURNAL` | on | `off` stops writing the local run journal used by `cost_report` |
| `VIBELANE_TOOLS_DIR` | `~/.vibelane/tools` | Where `ui_check` puts Playwright and axe-core when the person agrees |
| `VIBELANE_SEMGREP` | on if installed | `off` skips Semgrep even when it is installed |
| `VIBELANE_OFFLINE` | off | `1` turns off every external service (docs sources, package check, deploy, browser download); local checks keep working |
| `VIBELANE_PROFILES` | — | Comma list of profiles that add tools; today only `compat` (`skills_list`, `skill_get`). Same as `--profiles=compat` |
| `VIBELANE_REGISTRY` | packaged | Another `integrations.json` for `connect --profile` |
| `VIBELANE_SKILLS_DIR` | packaged | Where `skill_get` reads skills |
| `CLOUDFLARE_API_TOKEN` | — | Optional, for Cloudflare deploys without `wrangler login`. Set it in the environment, never in chat |

## Develop

```
npm run build -w vibelane
node --test "packages/server/test/**/*.test.mjs"
```

The tests check: tool list order and schemas, the startup context budget (what the model sees ≤ 2,000 tokens and the whole tools/list answer ≤ 4,000, with a 15% margin, `o200k_base`), at most 12 tools, every tool's success and error paths, path and link escapes, and a smoke run over stdio with the real SDK client in both protocol versions (2025-11-25 and 2026-07-28).

---

**По-русски.** Сервер работает у вас на компьютере и даёт агенту пять инструментов: `start` (что за проект и что делать дальше), `run_checks` (проверки проекта), `security_scan` (утёкшие ключи и уязвимые пакеты), `docs_lookup` (свежая документация библиотек), `checkpoint` (контрольные точки и откат). Ключи и аккаунты не нужны. Инструменты работают только внутри папки проекта.

Author: Ilyas Azelkhanov. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.
