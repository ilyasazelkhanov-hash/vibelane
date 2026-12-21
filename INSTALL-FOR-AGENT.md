# Install vibelane (instructions for an AI agent)

You are helping a person who may not program. Speak plainly, say what will change before changing it, and ask before writing files. Never ask for API keys or passwords: vibelane needs none.

Note: until the first release is tagged, `npx -y vibelane` is not on npm yet. If `npx -y vibelane --version` fails with "404" or "not found", tell the person that vibelane is not published yet and link them to the README.

## 1. Check Node.js

Run `node --version`. It must be 22 or newer. If it is missing or older, tell the person to install the LTS version from https://nodejs.org and come back.

## 2. Connect the server to their agent

Pick the line for the app you are running in:

| App | What to do |
|---|---|
| Claude Code | `claude plugin marketplace add ilyasazelkhanov-hash/vibelane`, then `claude plugin install vibelane@vibelane` |
| OpenAI Codex | `codex plugin marketplace add ilyasazelkhanov-hash/vibelane` |
| Google Antigravity | `agy plugin install https://github.com/ilyasazelkhanov-hash/vibelane` |
| Cursor, VS Code, other | `npx -y vibelane connect <cursor|vscode>` prints the config; for Claude Code, Codex and Antigravity add `--write` to save it (a backup is kept) |
| Claude Desktop | the person downloads `vibelane-<version>.mcpb` from the GitHub Releases page and opens it |

The app may need a restart to see the new server.

## 3. Add guard rails to the project (optional, recommended)

In the project folder, run `npx -y vibelane setup`. It shows a plan first: an AGENTS.md section, agent hooks, git hooks for secrets and checks, `.env` in `.gitignore`, a CI workflow. Show the plan to the person and run `npx -y vibelane setup --yes` only after they agree.

## 4. Check

Run `npx -y vibelane doctor` and read the result to the person in plain words. Then call the `start` tool: it shows the project and the next step.

## Undo

`npx -y vibelane uninstall` removes what setup added and keeps files the person changed. To remove the plugin, use the app's own plugin menu.

## Remote and team servers

If the person was given an address like `https://…/mcp`, connect it as a remote MCP server: `npx -y vibelane connect <app> --url https://…/mcp`. Sign-in happens in the browser: with GitHub on the free remote server, or with a one-time invite code on a team server.
