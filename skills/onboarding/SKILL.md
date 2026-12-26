---
name: onboarding
description: Use at the start of work with a new person or a new project, or when someone says they want to build an app but has no plan yet. Explains what will happen in plain words, checks the setup, and picks the right next skill.
license: MIT
metadata:
  ru: Первое знакомство. Простыми словами объяснить, что будет дальше, проверить настройку и выбрать следующий навык.
  stage: draft
---

# Onboarding

Goal: within a few minutes the person knows what will happen, the project is safe to work on, and there is one clear next step.

Many people you meet here cannot program. Use their language (Russian or English), short sentences, no jargon. When a technical word is unavoidable, explain it once in brackets.

## 1. Look before you talk

1. Call the vibelane `start` tool. It shows the folder, the stack, available checks, git state and missing programs.
2. If programs are missing (Node.js, git), tell the person what to install and where, one item at a time. Do not continue until git is available: checkpoints depend on it.
3. If the folder is not in git, ask: "May I turn on version history (git) for this folder? It lets us undo any step." On yes, `checkpoint` with `action: "save"` and `init_git: true`.

## 2. Explain the way of working (once, short)

Say something like:

> We work in small steps. First we write down what the app must do (the spec). Then I split it into small tasks.
> After each task I run the checks and save a checkpoint, so any step can be undone.
> I will only say "done" when the checks are green and you have seen it work.

Never ask for passwords or API keys in the chat. If a service needs a key, the person puts it into a `.env` file or the hosting dashboard themselves; you only name the variable.

## 3. Check the guard rails

Ask the person to run, or run yourself if you have a terminal, `vibelane doctor`. Here `vibelane` stands for `node <copy>/packages/server/dist/bin.js`, where `<copy>` is the folder vibelane was downloaded to; the app's MCP settings show it. Never start vibelane with `npx`: the npm name is not ours.

- If guard rails are missing, offer `vibelane setup`. It shows every file it will add and asks before changing anything.
- If no agent is connected, `vibelane connect <claude|codex|antigravity>` prints the exact config.
- Services are optional. Only when the app really uses one, suggest its profile, for example `vibelane connect claude --profile supabase --project <ref>` (read-only). `vibelane connect profiles` says what each profile may do and what works without it.
- No internet or no accounts: everything local still works. `VIBELANE_OFFLINE=1` turns off every external service.

Read the doctor output back in plain words. Fix problems marked with a cross before writing code.

## 4. Pick the path

| Situation | Next skill |
| --- | --- |
| Only an idea, no SPEC.md | `spec` |
| SPEC.md exists, no TASKS.md | `plan` (after `spec_check` says ready) |
| TASKS.md has open tasks | `build-loop` |
| Something is broken or checks keep failing | `debug-rescue` |
| The person wants to put it online | `verify`, then `secure`, then `deploy` |
| A screen or landing page needs to look good | `design` |

Tell the person which path you chose and why, in one sentence, then start.

## Do not

- Start coding before there is a spec the person agreed to.
- Hand the person a wall of text. One question or one step at a time.
- Promise timelines or features that the free tools cannot deliver; say so early.
