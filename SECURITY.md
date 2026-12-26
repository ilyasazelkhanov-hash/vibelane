# Security policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.
Use GitHub's private vulnerability reporting ("Security" tab → "Report a vulnerability") on this repository.
We reply within 7 days and publish a fix and an advisory as soon as it is ready.

## Scope

- the MCP server, CLI, hooks and skills in this repository;
- configs that the CLI generates for other services;
- the release pipeline (npm, MCP Registry, Docker image, MCPB archive).

## What we promise and what we do not

vibelane lowers risk: it checks apps for leaked secrets, missing row-level security, SAST findings and vulnerable dependencies before deploy, and it asks for confirmation before actions that write outside the project. It does not make an app or an agent "safe". Prompt injection is not solved at the model level.

Author: Ilyas Azelkhanov. Telegram: [@elazart](https://t.me/elazart), Instagram: @elazart.
