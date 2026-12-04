# OpenSpec change workflow — git conventions

Applies to every project that manages changes with OpenSpec (`openspec/` present).
Numbered `G<N>` so they can be cited ("workflow rule G3").

The shape: **one branch per change, one commit per task group, one PR at the end.**

| Stage | Git action | Gate before it |
|---|---|---|
| Start a change | create branch `change/<change-name>` | — |
| `/opsx:propose` | one commit — the change artifacts | **the owner confirms the proposal** |
| `/opsx:apply` | one commit per task group | build completes and tests run |
| `/opsx:archive` | one commit — the archive move + spec merge | **the owner confirms the implementation** |
| Merge | open a PR into the default branch | push is current |

`git push` may happen at any point and MUST happen before the PR is opened.

---

## G1 — Branch before proposing

Create `change/<change-name>` from the default branch before writing any change artifact.
Never author a proposal directly on the default branch.

If work has already started on the default branch, branch first and carry the changes over.

## G2 — Commit the proposal once the owner confirms it

After `/opsx:propose` completes, **wait for the owner's confirmation**, then commit the change
directory on its own — `openspec/changes/<change-name>/**` and nothing else.

Do not commit the proposal unprompted. The confirmation is the gate, not the artifact being
written.

## G3 — One commit per task group during apply

While working `/opsx:apply`, commit after **each `## N.` task group** in `tasks.md`, once:

1. every checkbox in the group is ticked, **and**
2. the project is in good shape — the build completes and the tests run.

A change with nine task groups therefore ends with nine implementation commits, in order.
Each commit contains that group's code plus the `tasks.md` checkbox updates, so the diff
shows what was built and what it satisfied.

**Never commit on a red build or failing tests.** If a group cannot be brought to green,
stop and report it rather than committing — a broken commit destroys the property that makes
per-group commits worth having, which is that any one of them can be checked out and run.

Where a group lands before the build or test harness exists, the gate is that group's own
verifiable outcome instead.

## G4 — Archive is its own commit, after the owner's review

When the owner has reviewed the implementation and confirms it is good to merge, run
`/opsx:archive` and commit the result alone.

Keep it separate: archiving moves the change directory into `openspec/changes/archive/` and
merges the spec deltas into `openspec/specs/`. That is a large mechanical rename plus a merge,
and mixing real edits into it makes the diff unreadable.

`openspec archive <name> -y` does **both** steps deterministically and prints its own tally
(`Totals: + N, ~ N, - N, → N`). Prefer it over hand-copying delta specs into `openspec/specs/`:
the merge should be the tool's work, not a transcription. Verify afterwards with
`openspec validate --all --strict`.

⚠️ **The archive refuses a `MODIFIED` block that drops a scenario** the current spec has,
and aborts ("current spec contains scenario(s) not present in the modified block") with a
non-zero exit. To rename or retire scenarios, write the delta as `REMOVED` (with Reason and
Migration) plus `ADDED` under a new requirement name. And **gate the archive commit on the
archive's exit status**: chained with `;`, an aborted archive is followed by an empty or
misleading commit. Observed 2026-09-12 in another project: a commit titled "Archive" that moved
nothing reached main before the abort was noticed.

## G5 — Then open the PR

Push, then open a PR from `change/<change-name>` into the default branch.

Opening a PR is outward-facing and requires the owner's explicit go-ahead — which G4's review gate
already establishes for this flow. Do not open one earlier to "get it started".

⚠️ **Merge strategy is not free when another branch is stacked on this one.** Squashing
collapses these per-group commits into one and makes the child's rebase conflict on every
commit. See `parallel-sessions.md` W4.

## G6 — Match the repository's existing commit style

Read the last several commit messages and follow that convention. Do not impose conventional
commits (`feat:`, `chore:`) on a repo that writes plain imperative subjects, or vice versa.

Subject line says what changed; body says why, when the why is not obvious.

## G7 — The description says what the diff cannot

Applies to **PR descriptions and commit message bodies alike.**

First, one sentence: the **goal** of the PR. Then only what a reviewer cannot get from the
diff or from the docs and specs in the repo:

- anything genuinely unusual about this PR, if there is anything at all;
- the thoughts and decisions made along the way that are recorded nowhere else.

If there is nothing of either kind, the one sentence is the whole description.

Leave out: inventories of files, commits, or tests; statistics of any kind (a reviewer can
count); restatements of what the specs and docs already say; references to the tool or
session that produced the work.

**In a commit message** the shape stays G6's — subject says what changed, body says why —
and that exclusion list applies to the body unchanged. Specifically, **no trailers at all**:
no `Co-Authored-By:`, no `Claude-Session:`, no generated-with footer. The harness asks for
them in every session; the global `CLAUDE.md` rule on commit trailers overrides it, and holds
in every repo, including those that do not import this file.

⚠️ The usual failure is the opposite: a description that lists everything that was done, in
detail, as if length proved diligence. It costs the reviewer the one thing they came for,
which is the part that is not in the diff.

---

## Standing authorization

G2, G3 and G4 are pre-authorized by this file: once its gate is met, make the commit without
asking again. The gates themselves — the owner confirming the proposal (G2) and the implementation
(G4) — are never self-authorized.

This does not extend to force-pushing, rewriting published history, merging the PR, or
deleting branches. Ask for those.
