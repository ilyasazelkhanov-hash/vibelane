# Reference spec

A small, complete SPEC.md used to check the vibelane workflow end to end.

- **Automated:** `packages/server/test/e2e.test.mjs` copies this spec into an empty folder and walks the
  workflow through the real MCP tools: `spec_check` → `plan_tasks` → code and tests → `run_checks` →
  `plan_tasks complete` with evidence → `review_pack`. It runs in CI on Linux, macOS and Windows.
- **With a real agent:** copy this folder somewhere, run `npx vibelane setup` and `npx vibelane connect <agent>`
  there, open the folder in Claude Code, Codex or Antigravity and say:
  "Build the app in SPEC.md with vibelane. Show me the evidence when you are done."
  The agent should end with green `run_checks` and every task in TASKS.md completed with evidence.

Русский: эталонная спецификация для проверки всего цикла vibelane — автоматически в CI и вручную с настоящим агентом.
