# vibelane

A free vibe-coding kit: an MCP server, skills and plugins that help an AI coding agent in Claude Code, OpenAI Codex and Google Antigravity take an app from idea to a working, checked and deployed result. Built for people who cannot program, too.

> **Status: stage 5 of 6 (in review).** New in stage 5: a bench that runs the same tasks with and without the kit on one model and grades them with hidden tests (`npm run bench`, [bench/](bench/README.md)). First run, free model, 3 runs per arm: both arms passed every hidden test; with the kit the agent used its tools at every step but spent about 2.3 times the tokens and twice the time ([results](bench/results/2026-12-21-deepseek-v4.1-flash-free.md)). The tasks were too easy to show a gain; harder ones are next. Earlier stages: integration profiles (`vibelane connect claude --profile supabase`), free tiers with fallbacks ([docs/FREE-SERVICES.md](docs/FREE-SERVICES.md)), `VIBELANE_OFFLINE=1`, twelve MCP tools including a security scan, a browser check and a deploy that refuses red checks, a starter template with sign-in and RLS ([templates](templates/README.md)), skills for the whole path from idea to deploy, and `vibelane setup / doctor / connect` ([packages/server](packages/server/README.md)). The npm package is not published yet, so the plugins do not start the server yet. Nothing to install for now.

[Русская версия](README.ru.md)

## About "free"

The kit and all its tools are free (MIT licence, no paid features, telemetry off). **Models are billed by your platform**: Claude Code needs a paid plan or an API key; free Codex and Antigravity have strict limits. The kit does not change that.

## What it will do

Seven steps on one path: spec → code navigation → fresh docs → checks → app security → deploy → cost log.

"Done" is decided by checks, not by the model's word. Deploy is blocked until checks for leaked secrets, row-level security, SAST and vulnerable dependencies pass. Every promise is backed by a CI test, and an open benchmark (with the kit vs. without, same model) will be published. No numbers appear here before a real run.

## Plan

| Stage | What | Status |
|---|---|---|
| 0 | Fact check, skeleton, manifests, CI | done |
| 1 | MCP core: `start`, `run_checks`, `security_scan`, `docs_lookup`, `checkpoint` | in review |
| 2 | Skills, hooks, CLI `setup` / `doctor` / `connect` | — |
| 3 | Security gate and deploy, templates | — |
| 4 | Free integration profiles (including `design`) | — |
| 5 | Open benchmark | — |
| 6 | Distribution, remote mode | — |

## For contributors

```
npm ci --ignore-scripts
npm run check
```

Docs: [platform facts](docs/PLATFORM-FACTS.md), [architecture](docs/ARCHITECTURE.md), [design sources](docs/DESIGN-SOURCES.md), [security](SECURITY.md).
