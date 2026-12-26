# Install vibelane (instructions for an AI agent)

You are helping a person who may not program. Speak plainly, say what will change before changing it, and ask before writing files. Never ask for API keys or passwords: vibelane needs none.

vibelane is not on npm, and the name there is not ours. Never start it with `npx` or `npm install`: that could run a stranger's code.

## 1. Check Node.js and get a copy

Run `node --version`. It must be 22 or newer. If it is missing or older, tell the person to install the LTS version from https://nodejs.org and come back.

If there is no copy of vibelane on this computer yet, ask the person where to keep it, then run there:

```
git clone https://github.com/ilyasazelkhanov-hash/vibelane
cd vibelane
npm ci --ignore-scripts
npm run build
```

Below, `vibelane` stands for `node <that folder>/packages/server/dist/bin.js`.

## 2. Connect the server to their agent

Pick the line for the app you are running in:

| App | What to do |
|---|---|
| Claude Code, OpenAI Codex, Google Antigravity | `vibelane connect <claude\|codex\|antigravity>` prints the config; add `--write` to save it (a backup is kept) |
| Cursor, VS Code | `vibelane connect <cursor\|vscode>` prints what to add by hand |
| Claude Desktop | no copy needed: the person downloads `vibelane-<version>.mcpb` from the GitHub Releases page and opens it |

The app may need a restart to see the new server.

## 3. Add guard rails to the project (optional, recommended)

In the project folder, run `vibelane setup`. It shows a plan first: an AGENTS.md section, agent hooks, git hooks for secrets and checks, `.env` in `.gitignore`, a CI workflow. Show the plan to the person and run `vibelane setup --yes` only after they agree.

## 4. Check

Run `vibelane doctor` and read the result to the person in plain words. Then call the `start` tool: it shows the project and the next step.

## Undo

`vibelane uninstall` removes what setup added and keeps files the person changed. To remove the plugin, use the app's own plugin menu.

## Remote and team servers

If the person was given an address like `https://…/mcp`, connect it as a remote MCP server: `vibelane connect <app> --url https://…/mcp`. Sign-in happens in the browser: with GitHub on the free remote server, or with a one-time invite code on a team server.

Author: Ilyas Azelkhanov. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.
