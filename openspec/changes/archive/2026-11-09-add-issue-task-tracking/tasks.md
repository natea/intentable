## 1. Sub-issues never start runs

- [x] 1.1 Check the bridge marker on an issue's body, and whether it is a recorded sub-issue, first in the `issues` webhook, the `issue_comment` webhook and catch-up
- [x] 1.2 Add tests for "A sub-issue is opened", "Catch-up meets a sub-issue", "A comment on a sub-issue", "A sub-issue with its marker removed", "A push" and "An ordinary issue"; keep the existing tests for "Redelivered event", "Redelivery after a failed start", "Another repository", "Ping", "Comment on a closed issue" and "Other actions and pull requests" passing

## 2. The link back

- [x] 2.1 Add the link line, with the title cleaned, to `proposal.md`, `design.md` and `tasks.md` when committing a draft
- [x] 2.2 Add tests for "Link line added", "Title with Markdown in it", "A title with nothing left", "A draft with no design" and "Republished draft"; update the exact-content assertions in `bridge/test/drafts.test.ts`; keep "Draft committed", "Summary from the result's stage", "Only the change's folder", "Text while the sandbox lives" and "Text from the stored diff" passing

## 3. Reading tasks and syncing

- [x] 3.1 Add `bridge/src/tasks.ts`, which parses groups and tasks
- [x] 3.2 Add to `GitHub`: read a file at a ref, list a folder one level deep, compare commits with paging, create, read and edit an issue, add a sub-issue, with 404 a failure on the writes and "missing" on the reads; extend the fake to match
- [x] 3.3 Add the `task_issues` table and `bridge/src/tracking.ts`, with `syncDraft`: look for the G2 commit, build each sub-issue's title and body with its own cleaner for task text, then create, attach, update, close, reopen, and write only differences, one group at a time, in a per-change queue that a rejected sync doesn't block, with group numbers as text; add a store lookup of published drafts
- [x] 3.4 Call the sync on `push` to a published draft's branch, forgetting the delivery on failure, and in catch-up, outside its issue loop
- [x] 3.5 Add tests for "Groups and tasks", "Indented lines", "A checkbox that doesn't match", "Another heading", "A group with no tasks", "Nothing to read", "Sub-issues created", "A draft not yet confirmed", "G2 far down the branch", "A group title with nothing left", "Title and body", "Agent text in a body", "Other task text stays as written", "Redelivery after a failed sync", "Two pushes at once", "Created once", "Attaching fails", "A task is ticked", "A group is finished", "A task is unticked", "Groups change", "A group is renamed", "A push that leaves tasks.md alone", "Tasks moved to the archive", "A sub-issue deleted by hand", "Another branch", "A box ticked by hand", "Nothing changed for a group", "Push while the bridge was down", "Confirmed while the bridge was down" and "GitHub refuses a sync"

## 4. Docs and settings

- [x] 4.1 Add `task group`, `sub-issue`, `link line`, `sync`, `confirmed draft` and `G2 commit` to `docs/dictionary.md`, and update `bridge marker` (also on issue bodies), `catch-up` (syncs) and `draft branch` (later commits)
- [x] 4.2 Describe the link line and sub-issues in `bridge/README.md`, add **Pushes** to its webhook events, and update the token table's Issues row

## 5. Live check

- [x] 5.1 With Nate's go-ahead, deploy, and Nate, or an agent at his word, adds **Pushes** to the webhook; check that no sub-issue appears for `add-venue-list` before its G2
- [x] 5.2 Add the link lines to `add-venue-list` and `add-about-page` in "Draft" commits, and check they show and click on the Spek page
- [ ] 5.3 At Nate's G2 on `add-venue-list`, check its 4 sub-issues appear under issue 9, that no triage run starts, that a real tick from building updates its sub-issue on the next push, that the token could attach, and that a second sync with no change makes no writes; check whether a `not_planned` sub-issue counts in the parent's progress and, if it does, tell Nate so the decision can be revisited
  - 9 November 2026, with `main` (8fa5ce9) deployed: catch-up gave #14, whose `export-venues-csv` is confirmed and built, its 4 sub-issues, #17 to #20, with no triage run and no labels on any. The token attached them. #14 shows 3 of 4: #19 stays open on task 3.1, Nate's check by hand. A second catch-up, after a restart, changed none of them.
  - Later that evening, ticking 3.1 on `change/export-venues-csv` (c377c8e) closed #19 as completed on the push, and #14 showed 4 of 4.
  - Still to check when the change was archived on 9 November 2026: the `not_planned` question, which needs a removed group. It is a follow-up below.

## Workflow follow-up

- Archived on 9 November 2026 with 5.3's last check open. The first time a confirmed draft loses a task group, check whether the `not_planned` sub-issue counts in the parent's progress. If it does, tell Nate, so the decision to close removed groups as not planned can be revisited.
- 9 November 2026, tested on throwaway issues #21 to #23 in natea/newenglandmusic (marked so the bridge ignores them): GitHub counts a sub-issue closed as not planned as completed. One done and one not planned showed 2 of 2, 100%. Nate was told; the decision is his. The test issues can be deleted.
