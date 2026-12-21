# vibelane MCP server

The MCP server of [vibelane](../../README.md). It runs on your computer over stdio and gives your agent five tools:

| Tool | What it does |
|---|---|
| `start` | Call first. Shows the project (stack, checks, git) and the next step. |
| `run_checks` | Runs the project's own `lint`, `typecheck`, `test` and `build` scripts (or `ruff` and `pytest`) and reports what failed. Long runs return a `job_id` to poll. |
| `security_scan` | Finds leaked keys, tokens and passwords (values are never shown) and vulnerable dependencies (`npm audit`; OSV for pinned `requirements.txt`). |
| `docs_lookup` | Gets current documentation for a library: llms.txt → DeepWiki → GitMCP → GitHub README → Context7 (only with `CONTEXT7_API_KEY`). |
| `checkpoint` | Saves, lists and restores snapshots of the project files. Uses git refs under `refs/vibelane/`, so branches, commits and the staging area are never touched. Restore needs `confirm: true`. |

No keys, accounts or card are needed. Every tool answers with `structuredContent` that matches its `outputSchema`, plus the same data as text. Errors say what happened and what to do next.

## Safety

- Every path is resolved inside the project folder; paths and links that lead outside are refused.
- Programs run without a shell (argument arrays). On Windows, `npm`/`pnpm`/`yarn`/`bun` are `.cmd` files that only start through `cmd.exe`: for those, every argument must match a strict pattern (letters, digits, `:._@/=-`), and the only arguments are fixed script names.
- Network requests go only to public `https` addresses; private, loopback and link-local addresses are blocked on every redirect. Responses are size- and time-limited. Text from the internet is marked as untrusted.
- Output that looks like a credential is masked before it leaves the server.
- No telemetry.

## Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `VIBELANE_PROJECT_ROOT` | current folder | The project folder the tools may touch |
| `VIBELANE_LANG` | system language | `ru` or `en` for messages |
| `VIBELANE_CHECK_TIMEOUT_MS` | `900000` | Time limit for one check |
| `VIBELANE_DOCS_SOURCES` | all | Comma list of `llms_txt,deepwiki,gitmcp,github_readme,context7` |
| `CONTEXT7_API_KEY` | — | Optional. Set it in the environment, never in chat |

## Develop

```
npm run build -w vibelane
node --test "packages/server/test/**/*.test.mjs"
```

The tests check: tool list order and schemas, the startup context budget (≤ 2,000 tokens with a 15% margin, `o200k_base`), at most 12 tools, every tool's success and error paths, path and link escapes, and a smoke run over stdio with the real SDK client in both protocol versions (2025-11-25 and 2026-07-28).

---

**По-русски.** Сервер работает у вас на компьютере и даёт агенту пять инструментов: `start` (что за проект и что делать дальше), `run_checks` (проверки проекта), `security_scan` (утёкшие ключи и уязвимые пакеты), `docs_lookup` (свежая документация библиотек), `checkpoint` (контрольные точки и откат). Ключи и аккаунты не нужны. Инструменты работают только внутри папки проекта.
