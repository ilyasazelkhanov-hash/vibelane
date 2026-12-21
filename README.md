# vibelane

A free vibe-coding kit: an MCP server, skills and plugins that help an AI coding agent in Claude Code, OpenAI Codex and Google Antigravity take an app from idea to a working, checked and deployed result. Built for people who cannot program, too.

> **Status: stage 0 of 6.** The repository skeleton, manifests for three platforms, verified platform facts and the first skill (`design`) are in place. There is no MCP server or installer yet, so there is nothing to install.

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
| 1 | MCP core: `start`, `run_checks`, `security_scan`, `docs_lookup`, `checkpoint` | — |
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
