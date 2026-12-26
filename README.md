# vibelane

A free vibe-coding kit: an MCP server, skills and plugins that help an AI coding agent in Claude Code, OpenAI Codex and Google Antigravity take an app from idea to a working, checked and deployed result. Built for people who cannot program, too.

Author: Ilyas Azelkhanov. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.

> **Status: version 0.1.1, development paused** (what is done, what is left and when to come back: [docs/FREEZE.md](docs/FREEZE.md)). vibelane is **not on npm**. If you meet a package with this name there, it is not ours: do not run it.

[Русская версия](README.ru.md)

## About "free"

The kit and all its tools are free (MIT licence, no paid features, telemetry off). **Models are billed by your platform**: Claude Code needs a paid plan or an API key; free Codex and Antigravity have strict limits. The kit does not change that.

## Install

You need git and Node.js 22 or newer: no keys, accounts or card. Get a copy once and keep the folder:

```
git clone https://github.com/ilyasazelkhanov-hash/vibelane
cd vibelane
npm ci --ignore-scripts
npm run build
```

Every command below is `node <folder>/packages/server/dist/bin.js …`, where `<folder>` is that copy. Run it in your project's folder.

| What | Command |
|---|---|
| Guard rails in your project: AGENTS.md, agent and git hooks, CI | `node <folder>/packages/server/dist/bin.js setup` (shows the plan and asks first) |
| Connect the server to Claude Code, Codex or Antigravity | `node <folder>/packages/server/dist/bin.js connect claude --write` (or `codex`, `antigravity`) |
| Connect it to VS Code or Cursor | `node <folder>/packages/server/dist/bin.js connect vscode` (or `cursor`) prints what to add |
| Check the result at any time | `node <folder>/packages/server/dist/bin.js doctor` |

Skills and hooks can also come as a plugin. A plugin does not start the server: use `connect` for that.

| Where | Command |
|---|---|
| Claude Code | `claude plugin marketplace add ilyasazelkhanov-hash/vibelane`, then `claude plugin install vibelane@vibelane` |
| OpenAI Codex | `codex plugin marketplace add ilyasazelkhanov-hash/vibelane` |
| Google Antigravity | `agy plugin install https://github.com/ilyasazelkhanov-hash/vibelane` |

Two ways to run the server without a copy:

| Where | How |
|---|---|
| Claude Desktop | download `vibelane-<version>.mcpb` from [Releases](https://github.com/ilyasazelkhanov-hash/vibelane/releases) and open it |
| Docker | `docker run -i --rm -v "$PWD:/workspace" ghcr.io/ilyasazelkhanov-hash/vibelane:latest` |

## Three ways to run

1. **On your computer** (default): the server above. All twelve tools: checks, security scan, browser check, checkpoints, deploy.
2. **Remote, free, on Cloudflare Workers**: only light tools that need no files: spec review, task drafts, fresh docs. Sign-in with GitHub; only logins on the allow list get in. Setup: [docs/REMOTE.md](docs/REMOTE.md).
3. **Team server on your own VPS**: all tools in Docker behind HTTPS, every person in their own folder, sign-in with one-time invite codes. One command: `bash deploy/install.sh team.example.com "First Person"`. Details: [docs/TEAM-SERVER.md](docs/TEAM-SERVER.md).

## What it does

Seven steps on one path: spec → code navigation → fresh docs → checks → app security → deploy → cost log.

"Done" is decided by checks, not by the model's word. Deploy is blocked until checks for leaked secrets, row-level security, SAST and vulnerable dependencies pass. Every promise is backed by a CI test. The open benchmark ([bench/](bench/README.md)) runs the same tasks with and without the kit on one model: in the first run both passed every hidden test, and the kit cost about 2.3 times the tokens ([results](bench/results/2026-12-21-deepseek-v4.1-flash-free.md)); in the second, on a harder Supabase task, both passed again at about the same token cost ([results](bench/results/2026-12-26-notes-rls-deepseek-v4.1-flash-free.md)). The benefit is not proven, so development is [paused](docs/FREEZE.md).

## Plan

| Stage | What | Status |
|---|---|---|
| 0 | Fact check, skeleton, manifests, CI | done |
| 1 | MCP core: `start`, `run_checks`, `security_scan`, `docs_lookup`, `checkpoint` | done |
| 2 | Skills, hooks, CLI `setup` / `doctor` / `connect` | done |
| 3 | Security gate and deploy, templates | done |
| 4 | Free integration profiles (including `design`) | done |
| 5 | Open benchmark | done |
| 6 | Distribution, remote mode, team server | done |

## For contributors

```
npm ci --ignore-scripts
npm run check
```

Releases: [docs/RELEASE.md](docs/RELEASE.md). Docs: [platform facts](docs/PLATFORM-FACTS.md), [architecture](docs/ARCHITECTURE.md), [design sources](docs/DESIGN-SOURCES.md), [security](SECURITY.md).
