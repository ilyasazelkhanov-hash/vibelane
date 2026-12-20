---
name: docs-first
description: Use before writing code that uses a library, framework, SDK, API or CLI, when an error comes from one, and when upgrading versions. Reads current documentation with docs_lookup instead of relying on memory, and matches the installed version.
license: MIT
metadata:
  ru: Сначала документация. Перед кодом с библиотекой, при её ошибке и при обновлении версии читать актуальные доки через docs_lookup, а не по памяти.
  stage: draft
---

# Docs first

Goal: code that matches the library version actually installed. Model memory is often one or two major versions behind; that is where "it compiled yesterday" bugs come from.

## When

- First use of a library in this project, or a part of it you have not used here yet.
- Any error message that names a library, a config option or an API.
- Before upgrading a dependency, and after a major version bump.
- When the person asks "can it do X?" about a tool.

Skip it for the language itself and for code that only repeats calls already present in the project.

## How

1. Find the installed version: package.json (or the lockfile), pyproject.toml, requirements.txt.
2. Call `docs_lookup` with `library` (an npm name, `owner/repo`, or a docs URL) and a specific `topic` ("server actions forms", "row level security policies", "useEffect cleanup"). A narrow topic returns the relevant part, not the whole manual.
3. Read the result. Check that it is about your major version. If the docs are for a newer version than installed, either follow the older API or ask the person before upgrading.
4. Write the code from what you read. Mention the source in your summary when it decided something non-obvious.

If `found` is false: try the repository (`owner/repo`) or the docs site URL. If still nothing, say that you could not check the docs, use only the most basic, long-stable part of the API, and add a test around it.

## Sources and privacy

`docs_lookup` tries free sources first: the project's llms.txt, DeepWiki, GitMCP, the GitHub README. Context7 is used only if the person set `CONTEXT7_API_KEY` in their environment. The query leaves the machine, so never put secrets, private code or personal data into `library` or `topic`.

## Version upgrades

1. `docs_lookup` the migration or upgrade guide for the target version.
2. `checkpoint` save before upgrading.
3. Upgrade one package at a time, then `run_checks`.
4. Read deprecation warnings in the output; fix them while the context is fresh.
