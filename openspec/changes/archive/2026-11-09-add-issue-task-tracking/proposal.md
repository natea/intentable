## Why

Once a spec run has written a proposal, the people who reported the issue have to go looking for its progress in `tasks.md` on the Spek page, and nothing in the proposal points back to why it exists. Nate asked on 3 November 2026 for two things: the proposal, design and tasks should link back to the original GitHub issue, and the tasks should appear as sub-issues under that issue, ticked off as they are completed, so reporters can follow along on GitHub.

## What Changes

- **The draft links back to its issue.** When the bridge commits a draft, it adds one line above the first heading of `proposal.md`, `design.md` and `tasks.md`: `Issue: [#9 Create venue page and venue listing](https://github.com/natea/newenglandmusic/issues/9)`. The bridge does this, not the agent, so the link is always there and correct. OpenSpec still validates a change with this line and still parses its tasks.
- **One sub-issue per task group, once the plan is final** (Nate's decisions, 3 November 2026). When the draft branch has the G2 commit, "Confirm proposal <name> (G2)", the bridge creates a sub-issue under the parent issue for each `## N. Title` group in `tasks.md`, using GitHub's sub-issues feature. Before that there are none, so a rejected or revised draft leaves nothing to clean up. The parent then shows native progress such as "2 of 5".
  - Each sub-issue's body links the parent and the proposal, and lists the group's tasks as checkboxes.
  - One sub-issue per group, not per task: the aim is letting reporters monitor progress, not every detail, and #9's draft has 4 groups and 13 tasks.
- **Ticks follow `tasks.md`.** `tasks.md` on the `change/<name>` branch stays the source of truth. When a push reaches that branch, the bridge makes the sub-issues match it:
  - it ticks or unticks the checkboxes;
  - it closes a sub-issue when all its tasks are done, and reopens it if one is unticked;
  - it creates a sub-issue for a new group;
  - it closes one whose group was removed, as not planned.

  This is one-way. A box ticked by hand on GitHub is overwritten at the next sync.
- **Sub-issues never start runs.** The bridge posts as Nate, who is on the intake list, so without a guard each sub-issue would start a triage run, on the webhook and again in catch-up. Issues carrying the bridge marker, or recorded as sub-issues, are ignored in both, and replies on them start nothing.
- **Catch-up covers a missed push.** When the bridge starts, it syncs each confirmed draft whose issue is still open. #9's draft, `add-venue-list`, gets its sub-issues when Nate confirms it.
- **BREAKING (settings):** GitHub's webhook also has to send **Pushes**. Nate changes this, or tells an agent to. The token's Issues: Read and write and Contents: Read and write already cover the rest.
- **Ticks show when they are pushed,** so a long stretch of work with no push shows nothing, then jumps.
- **Docs:** `bridge/README.md` and `docs/dictionary.md`.

Out of scope:
- rewriting tasks into plain words (Nate's decision, 3 November 2026: they stay as written unless people find them too cryptic);
- syncing ticks from GitHub back to `tasks.md`;
- closing the parent issue, which belongs to the merge stage (G4);
- changing nycnoise's `spec` workflow, since the bridge adds the link at commit time.

Depends on `add-spec-runs`, not yet merged, which records each draft's change with its run. This branch is cut from it.

## Capabilities

### New Capabilities

- `issue-task-tracking`: how a draft links back to its issue, and how the tasks in `tasks.md` appear and stay current as sub-issues under that issue.

### Modified Capabilities

- `issue-intake`: issues the bridge created start no runs, `push` events to the fork are handled, and a push whose sync failed can be redelivered.
- `proposal-drafts` (from `add-spec-runs`): a draft's `proposal.md`, `design.md` and `tasks.md` hold the link line as well as what Fabro recorded. So this change archives after `add-spec-runs`.

## Impact

- **Code:**
  - `bridge/src/tasks.ts` (new): parsing `tasks.md` into groups;
  - `bridge/src/tracking.ts` (new): creating and updating sub-issues;
  - `bridge/src/drafts.ts`: the link line;
  - `bridge/src/bridge.ts`: the `push` event, the marker guard and catch-up;
  - `bridge/src/github.ts`: create, read and edit issues, add a sub-issue, read a file at a ref, compare commits;
  - `bridge/src/store.ts`: which sub-issue belongs to which group;
  - tests beside each.
- **Settings:** the webhook gains the Pushes event.
- **GitHub:** new issues on natea/newenglandmusic, shown as opened by `natea` until the bridge has its own identity. People watching the repository are notified of each one.
