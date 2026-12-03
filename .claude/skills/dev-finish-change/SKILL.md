---
name: dev-finish-change
description: Close out an OpenSpec change on its branch: refactoring pass, archive, pull request, handoff, review rounds, merge, and the project's deploy step. Use when the owner says the change is done and asks to finish, close, ship or merge it.
allowed-tools: Skill, Agent, Read, Grep, Glob, Edit, Write, Bash(openspec:*), Bash(git:*), Bash(gh:*)
---

# Finish a change

Invoking this is the owner's confirmation of the implementation and the go-ahead for the
pull request and the merge (workflow rules G4, G5), unless the invocation says to stop with
the pull request open. Every other gate is mechanical; a red step stops here, at the last
green commit.

Rules: `_workflows/refactoring.md`, `openspec-git.md`, `openspec-handoff.md`, and
the commit-trailer rule in the project's `CLAUDE.md`.

## Parameters

From the `## Change cycle` section of the project's `CLAUDE.md`:

| Key | Values | Absent |
|---|---|---|
| `pr review` | `none`, `code-review` (the built-in skill), `copilot` (the bot reviews every PR) | `none` |
| `deploy` | the name of the project's deploy or release skill, or `none` | `none` |
| `backlog` | `issues` (GitHub issues), `file` (status and plan files) | `file` |

## Steps

1. **Refactor** the files the branch changed (`git diff <default>...HEAD --stat`), per the
   refactoring rules. R6 and R9 findings are reported, not fixed. Suite and build green; one
   commit, or none.
2. **Archive**: `openspec archive <change> -y`, gated on its exit status (`$pipestatus[1]` in
   zsh). Verify on disk that the change directory is gone and the specs merged, then
   `openspec validate --all --strict`. One commit, nothing else in it.
3. **Push and open the pull request**, description per G7. With `backlog: issues`, one
   `Closes #N` line per issue the change delivers in full; an issue delivered in part has its
   remainder filed and linked before the original is closed.
4. **Handoff** per C1–C6, now, into the project's memory. State the carried-forward items and
   the open questions to the owner.
5. **Review rounds**, per `pr review`. Process only comments the author agrees with, of
   moderate or higher severity, and say for each whether it was applied, minor, disagreed or
   stale. One commit per round, green first, pushed before the next round is requested. Stop
   when a round leaves nothing to apply.
6. **Merge** with a merge commit once the required checks are green; squashing breaks a
   stacked branch. Leave the branch; deleting it is the owner's.
7. **Deploy** by invoking the `deploy` skill, when one is named and the invocation covers
   deployment. Otherwise say what is on the default branch and not yet deployed.
8. **Close**: the project's status files say the new state; the owner gets one short table —
   each step, what was chosen without asking, what remains theirs.

## Traps

- `set -o pipefail` before any chain that pipes the suite or the build into `tail`; otherwise
  `&&` sees `tail`'s exit code and a red suite commits.
- A `Closes` line in a pull request merged into a non-default branch does not fire.
- Re-request a bot review only after the push that carries the round's commit; a request on
  the old commit is served on the old commit.
