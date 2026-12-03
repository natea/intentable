---
name: dev-review-proposal
description: Have three fresh-context reviewers pass an OpenSpec proposal, one lens each, revising the artifacts until all three are satisfied on one frozen revision. Use after /opsx:propose and before the proposal is confirmed or committed, or when the owner asks for a proposal review.
allowed-tools: Agent, SendMessage, Read, Grep, Glob, Edit, Write, Bash(openspec:*)
---

# Review a proposal

Three reviewers, each a fresh general-purpose subagent, read-only, one lens each. A reviewer
reads whichever revision is on disk when it starts.

## Parameters

Read from the `## Change cycle` section of the project's `CLAUDE.md`, key `review lenses`.
Absent, the defaults:

| Lens | What it checks |
|---|---|
| risk | The change traced against the real code and data: what breaks, churns or misbehaves silently; readers the task list misses; anything a dependent change needs that this one omits |
| spec fit | Every MODIFIED requirement keeps every scenario header of the current spec; delta format; vocabulary against the project dictionary; each scenario testable without restating production logic; the artifacts agree with one another; the project's design rules |
| fidelity | Every recorded decision of the owner honored or named as violated, with evidence; minimal and sufficient for the changes that depend on it; a decision taken without the owner is flagged as an open question or justified, and unflagged is blocking |

## The brief

Each reviewer receives: its lens, the change directory, the current specs, the project's
dictionary and rules, the memory file that records the owner's decisions, the code files its
lens needs, and the report format. Paths, not summaries. The author's own conclusions are
not in the brief.

## Report format

```
SATISFIED: yes|no
BLOCKING:
- <finding, file:line, what to change>
NON-BLOCKING:
- <finding, evidence>
CONFIRMED OK:
- <what was checked and holds>
```

`none` under an empty heading.

## The loop

1. Start all three at once.
2. Apply every blocking finding and the non-blocking ones the author agrees with. A
   finding not applied is reported to the owner with the reason, never dropped. Validate
   after each revision: `openspec validate <change> --strict`.
3. Once all three have reported, freeze the text and run one round with all three on the
   same revision, each told what changed since its read.
4. Stop when all three say yes on one revision. A change made after that yes is disclosed to
   the owner as post-dating it.
5. Report: the blocking findings and their fixes, the open questions, the non-blocking items
   left as they were.

## Rules

- Reviewers never edit.
- The reviewers' yes is not the owner's confirmation of the proposal (workflow rule G2)
  unless the project's `proposal confirmation` parameter says it stands in for it.
