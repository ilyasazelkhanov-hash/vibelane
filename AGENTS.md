# vibelane — instructions for coding agents

vibelane is a free, MIT-licensed kit (MCP server + skills + plugins) that helps an AI coding agent take an app from idea to a checked, secure deploy. It targets Claude Code, OpenAI Codex and Google Antigravity. Many users cannot program.

This file is the single source of instructions. `CLAUDE.md` only imports it. Do not create `GEMINI.md`: Antigravity reads `AGENTS.md`.

## Where things are

- `skills/<name>/SKILL.md` — shared skills for all three platforms.
- `.claude-plugin/`, `plugin.json` + `.codex-plugin/` + `.agents/plugins/`, `.antigravity-plugin/` — platform manifests. Name and version must match in all of them.
- `packages/server/` — MCP server (TypeScript, SDK v2, stdio). Source in `src/`, tests in `test/` run against the built `dist/`. Tools are defined with `defineTool` in `src/tools/`; user-facing text lives in `src/i18n.ts`.
- `packages/server/src/cli/` — the `vibelane` command (setup, doctor, connect, scan, uninstall); `src/hooks/` — agent and git hook scripts, generated into `hooks/` by `scripts/gen-platform.mjs`.
- `packages/server/src/scan/` — code, built-file and RLS checks for `security_scan`; `src/deploy/` — Cloudflare Pages and GitHub Pages; `src/ui/` — on-demand Playwright and the local site server.
- `registry/integrations.json` — integration profiles for `connect --profile` (checked by `schemas/registry.schema.json`); numbers and fallbacks in `docs/FREE-SERVICES.md`.
- `templates/` — starter apps with sign-in and RLS; each has tests that fail when RLS or the public-key rule is broken.
- `examples/reference-spec/` — the reference SPEC.md for the end-to-end test.
- `scripts/validate.mjs` — checks manifests, skills and these instructions. `schemas/` holds copies of the official manifest schemas.
- `docs/PLATFORM-FACTS.md` — verified platform facts with sources and dates. Read it before touching manifests or configs.
- `docs/DESIGN-SOURCES.md` — design assets and their licences.

## Commands

```
npm ci --ignore-scripts
npm run check        # build + lint + format check + validate + tests
npm run validate     # manifests and skills only
npm test
```

Run `npm run check` before every commit. Do not hide red results.

## Rules

1. Do not invent platform facts. If a fact is not in `docs/PLATFORM-FACTS.md` as confirmed, add it there with source and date, or make the behaviour configurable.
2. Skill frontmatter may contain only `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`. Other keys break loading on claude.ai.
3. Skill `name` matches its folder; each skill is at most 200 lines; `description` says when to use the skill.
4. Default tool list stays at 12 tools or fewer; startup context stays within 2,000 tokens (owner decision 2026-12-21): what the model sees (names, descriptions, input schemas, instructions); the whole tools/list answer stays within 4,000. Both are CI tests.
5. The server never generates content itself (no sampling). The host model does the work.
6. No `eval`, no shell strings built from user input: use `execFile` with an argument array. Every path must stay inside the project root; reject symlinks that point outside.
7. Base mode needs only Node.js 22+, no keys, no accounts, no card. Every external service has a free or local fallback.
8. Telemetry is off. It may only be turned on by the user, and only into a local file.
9. New dependency: licence must be MIT, Apache-2.0, BSD or ISC; check downloads and last release date first. Exception (owner decision 2026-12-20): MPL-2.0 is allowed only as an unmodified, on-demand dependency outside the core (today: axe-core in `ui_check`); never copy or patch MPL files. Never embed GPL/AGPL code (for example Serena, TruffleHog, spellcast3d); call such tools as external programs.
10. Never put secrets in the repo. Never ask for API keys in chat.
11. Plugin names must not start with `claude-`, `anthropic-`, `openai-`, `codex-`, `gemini-` or `google-`. Do not add a `bin/` folder at the repo root: it blocks install on claude.ai.
12. Platform config files that differ per platform (MCP configs, hooks) are generated from one source. Do not hand-edit generated copies.

## How work is done

- One stage at a time (see the project plan in the README). Each stage: branch `stage-N`, small commits, a pull request to `main` with test results.
- Messages to users: plain language, no jargon, always a concrete next step. Russian and English.
- "Done" requires evidence: the command that was run and its output.
