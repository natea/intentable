---
name: dev-change-cycle
description: Run an OpenSpec change end to end on its own branch: propose, have reviewers pass the proposal, apply task group by task group, then dev-finish-change through merge. Use when the owner delegates a whole change after an explore, or asks to run the cycle.
allowed-tools: Skill, Agent, Read, Grep, Glob, Edit, Write, Bash(openspec:*), Bash(git:*), Bash(gh:*)
---

# Run a change end to end

Rules: `_workflows/openspec-git.md` (G1–G7), `openspec-handoff.md` (C1–C6),
`engineering-practice.md`, `refactoring.md`, `parallel-sessions.md` where the project
imports it, and the commit-trailer rule in the project's `CLAUDE.md`.

## Parameters

From the `## Change cycle` section of the project's `CLAUDE.md`:

| Key | Values | Absent |
|---|---|---|
| `proposal confirmation` | `owner` — the owner confirms the proposal before it is committed; `reviewers` — the reviewers' sign-off stands in for that confirmation | `owner` |
| `tree` | how a branch gets its working tree, where the project keeps one per branch | one tree, branch in place |
| the parameters of `dev-review-proposal` and `dev-finish-change` | | their defaults |

## Steps

1. **Branch** `change/<name>` from the default branch (G1), in its own tree where the project
   keeps one per branch; say which tree is in use. Read the dictionary and the specs the
   change touches before writing.
2. **Propose** with `/opsx:propose <name>`; `openspec validate <name> --strict` green. Any
   rule that changes behavior — a waiver, a fallback, an exception — is in the proposal's
   What Changes, not only in a spec.
3. **Review** with `/dev-review-proposal <name>`. Then the confirmation the `proposal
   confirmation` parameter names.
4. **Commit the proposal** — the change directory alone (G2); the body names the lenses and
   what they changed.
5. **Apply** with `/opsx:apply <name>`: one commit per task group, build and tests green first,
   the group's checkboxes ticked in its commit (G3). Where the groups cannot each be green —
   a contract change that breaks every reader until its migration lands — commit in the
   largest green units and say so. A design issue found while applying updates the artifacts
   (`/opsx:update`) before the code.
6. **Finish** with `/dev-finish-change <name>`, saying whether the invocation covers the merge and
   the deploy.

## Deciding in the owner's place

Where a step would ask the owner and the invocation said not to, answer from the repository,
the project's memory and the change's own artifacts, only when the answer is at least four in
five likely to be the owner's. Each such answer is recorded in the design as taken without
the owner, and the final report lists them with the confidence each was taken at. A question
below that bar stops the cycle at the last green commit with the question stated.
