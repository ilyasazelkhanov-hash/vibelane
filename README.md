# vibelane

A free vibe-coding kit: an MCP server, skills and plugins that help an AI coding agent in Claude Code, OpenAI Codex and Google Antigravity take an app from idea to a working, checked and deployed result. Built for people who cannot program, too.

> **Status: stage 6 of 6 (in review).** Everything is built and tested in CI, but **nothing is published yet**: the npm package, the MCP Registry entry, the Docker image and the Claude Desktop bundle appear with the first release tag. Until then, the commands below that start with `npx vibelane` work only from a checkout (`npm ci && npm run build`, then `node packages/server/dist/bin.js …`).

[Русская версия](README.ru.md)

## About "free"

The kit and all its tools are free (MIT licence, no paid features, telemetry off). **Models are billed by your platform**: Claude Code needs a paid plan or an API key; free Codex and Antigravity have strict limits. The kit does not change that.

## Install

One command per channel. All of them start the same server: `npx -y vibelane`. It needs only Node.js 22 or newer: no keys, accounts or card.

| Where | Command or button |
|---|---|
| Claude Code (plugin: server, skills, hooks) | `claude plugin marketplace add ilyasazelkhanov-hash/vibelane`, then `claude plugin install vibelane@vibelane` |
| OpenAI Codex (plugin) | `codex plugin marketplace add ilyasazelkhanov-hash/vibelane` |
| Google Antigravity (plugin) | `agy plugin install https://github.com/ilyasazelkhanov-hash/vibelane` |
| Any agent, in your project | `npx -y vibelane setup` (shows the plan and asks first) |
| Claude Desktop | download `vibelane-<version>.mcpb` from [Releases](https://github.com/ilyasazelkhanov-hash/vibelane/releases) and open it |
| VS Code | [Install in VS Code](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522vibelane%2522%252C%2522command%2522%253A%2522npx%2522%252C%2522args%2522%253A%255B%2522-y%2522%252C%2522vibelane%2522%255D%257D) |
| Cursor | [Install in Cursor](cursor://anysphere.cursor-deeplink/mcp/install?name=vibelane&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsInZpYmVsYW5lIl19) (link format only partly confirmed; if it fails: `npx -y vibelane connect cursor`) |
| Docker | `docker run -i --rm -v "$PWD:/workspace" ghcr.io/ilyasazelkhanov-hash/vibelane:latest` |
| MCP Registry | `io.github.ilyasazelkhanov-hash/vibelane` |

Check the result at any time: `npx -y vibelane doctor`.

## Three ways to run

1. **On your computer** (default): the server above. All twelve tools: checks, security scan, browser check, checkpoints, deploy.
2. **Remote, free, on Cloudflare Workers**: only light tools that need no files: spec review, task drafts, fresh docs. Sign-in with GitHub; only logins on the allow list get in. Setup: [docs/REMOTE.md](docs/REMOTE.md).
3. **Team server on your own VPS**: all tools in Docker behind HTTPS, every person in their own folder, sign-in with one-time invite codes. One command: `bash deploy/install.sh team.example.com "First Person"`. Details: [docs/TEAM-SERVER.md](docs/TEAM-SERVER.md).

## What it does

Seven steps on one path: spec → code navigation → fresh docs → checks → app security → deploy → cost log.

"Done" is decided by checks, not by the model's word. Deploy is blocked until checks for leaked secrets, row-level security, SAST and vulnerable dependencies pass. Every promise is backed by a CI test. The open benchmark ([bench/](bench/README.md)) runs the same tasks with and without the kit on one model: in the first run both passed every hidden test, and the kit cost about 2.3 times the tokens ([results](bench/results/2026-12-21-deepseek-v4.1-flash-free.md)).

## Plan

| Stage | What | Status |
|---|---|---|
| 0 | Fact check, skeleton, manifests, CI | done |
| 1 | MCP core: `start`, `run_checks`, `security_scan`, `docs_lookup`, `checkpoint` | done |
| 2 | Skills, hooks, CLI `setup` / `doctor` / `connect` | in review |
| 3 | Security gate and deploy, templates | in review |
| 4 | Free integration profiles (including `design`) | in review |
| 5 | Open benchmark | in review |
| 6 | Distribution, remote mode, team server | in review |

## For contributors

```
npm ci --ignore-scripts
npm run check
```

Releases: [docs/RELEASE.md](docs/RELEASE.md). Docs: [platform facts](docs/PLATFORM-FACTS.md), [architecture](docs/ARCHITECTURE.md), [design sources](docs/DESIGN-SOURCES.md), [security](SECURITY.md).
