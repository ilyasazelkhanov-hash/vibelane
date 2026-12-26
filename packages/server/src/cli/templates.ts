// Files that `vibelane setup` adds to a user's project.

export const AGENTS_START = '<!-- vibelane:start -->';
export const AGENTS_END = '<!-- vibelane:end -->';

export const AGENTS_SECTION = `${AGENTS_START}
## How we work (vibelane)

The person you work with may not be a programmer. Explain in plain words and give one concrete next step.

1. Call the vibelane \`start\` tool first.
2. No code before a spec: \`spec_check\` on SPEC.md, ask the person the open questions one at a time.
3. Plan: \`plan_tasks\` splits the spec into small tasks, each with its own check.
4. For each task: \`code_map\` (reuse what exists), \`docs_lookup\` before using a library, a small change,
   \`run_checks\`, then \`checkpoint\` save. Mark a task done only with evidence from \`run_checks\`.
5. Before publishing: \`security_scan\`, then \`review_pack\` for a fresh-context review.
6. Never read or print \`.env\` files or keys. Secrets go to \`.env\` (git-ignored) and environment variables.
7. Ask the person before anything that is hard to undo: deleting data, force-pushing, paying, publishing.

Guard rails in this project: agent hooks, git hooks and a CI workflow, installed by \`vibelane setup\`.
\`vibelane uninstall\` removes them. Run it from the person's own copy of vibelane, never from npm.
${AGENTS_END}
`;

export const AGENTS_FILE = `# Instructions for coding agents

${AGENTS_SECTION}`;

export const GIT_HOOK_MARK = '# vibelane git hook';
export const gitHookScript = (name: string) => `#!/bin/sh
${GIT_HOOK_MARK} (installed by "vibelane setup"; remove with "vibelane uninstall")
exec node .vibelane/hooks/git-hook.mjs ${name}
`;

export const CI_MARK = '# vibelane CI workflow';
export const CI_WORKFLOW = `${CI_MARK} (installed by "vibelane setup")
name: vibelane checks
on:
  push:
  pull_request:
permissions:
  contents: read
jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 22
      - name: Secret scan
        run: node .vibelane/hooks/git-hook.mjs ci
      - name: Install packages
        if: hashFiles('package-lock.json') != ''
        run: npm ci
      - name: Lint, type check, tests, build (the scripts that exist)
        if: hashFiles('package.json') != ''
        run: node .vibelane/hooks/git-hook.mjs checks
      - name: Known vulnerabilities (high and critical)
        if: hashFiles('package-lock.json') != ''
        run: npm audit --audit-level=high --omit=dev
`;
