## Context

After `add-spec-runs`, the bridge commits a spec run's draft to `change/<name>` and records `change` with the run, which gives the mapping from change to issue. `tasks.md` is ticked on that branch as a change is applied, today by hand and later by the build workflow. The webhook sends `issues` and `issue_comment` only.

Checked on natea/newenglandmusic on 3 November 2026:
- `GET /issues/9/sub_issues` answers, and an issue carries `sub_issues_summary`, so sub-issues are available and progress is native.
- A change with a link line above the first heading of `proposal.md`, `design.md` and `tasks.md` passes `openspec validate --strict`, and its tasks still parse (13 for `add-venue-list`).

## Goals / Non-Goals

**Goals:**
- From any proposal artifact, one click reaches the issue.
- A reporter can follow progress on the issue, without opening `tasks.md`.

**Non-Goals:**
- Plain-language tasks, syncing back from GitHub, and closing the parent issue.

## Decisions

**The bridge adds the link at commit time.** The bridge knows the issue for certain, while an agent can forget it or get it wrong. It also keeps this change inside intentable. The agents and reviewers don't see the line, which is fine because it carries no requirement. The title comes from the issue, which anyone on the intake list wrote, so it is cleaned with `safeText`, cut at 120 characters. If nothing is left the line links the number alone. A draft's file with no heading gets the line at its top, and a draft with no `design.md` gets none added.

**One sub-issue per group** (Nate's decision, 3 November 2026: per task "will flood the tracker", and the aim is letting reporters monitor progress). The group's tasks still appear as boxes inside it.

**Created at G2** (Nate's decision, 3 November 2026: sub-issues aren't necessary until the plan is final and ready to build). The bridge has no G2 stage yet, but G2 already has a record: the empty commit `Confirm proposal <name> (G2)` that nycnoise's `AGENTS.md` requires on the branch. So the sync first looks for it, and writes nothing without it.
- It looks only at the draft's own commits, `compare/<target_sha>...change/<name>`, paging past 250, because a branch lists about 1,000 commits of the repository's history, and that history holds other changes' G2 commits. The first line of a commit's message must match exactly, for this change's name.
- Once a change has `task_issues` rows, it is confirmed and the lookup is skipped.
- Taking a commit subject as G2 is the author's decision, not Nate's. Only write access can push one: Nate's account and Fabro's vault token, and Alex and Sam once they have the write access `add-issue-assignment` gives them. With a shared identity the bridge can't tell who pushed it, and G2 stays Nate's by agreement, not by a rule. The harm is sub-issues appearing early, so this is good enough here. Nothing about building may rest on this check.

**Tasks stay as written** (Nate's decision, 3 November 2026), and are reworded only if people find them too cryptic.

**`tasks.md` is the source of truth, one way.** Nate's ticks already live there, and two-way sync would need conflict rules and a commit from the bridge for each tick, which the create-only branch rule forbids. A box ticked on GitHub is overwritten at the next sync, and each body says so in one line, with a note that questions go on the parent issue, since a reply on a sub-issue starts nothing. Ticks show when they are pushed, so a long stretch of work with no push shows nothing and then jumps. The build workflow should push per task group.

**The sync.** `syncDraft(change, issue)`:
1. checks for the G2 commit, as above;
2. reads `openspec/changes/<change>/tasks.md` at `change/<change>`, falling back to the archive folder named exactly `<date>-<change>`, so the last ticks arrive even if they came in the same push as the archive commit. A one-level listing finds the folder, and the exact name stops another change whose name ends the same way from matching;
3. parses the groups;
4. compares with the store's `task_issues` (change, group number, issue number, issue ID) and each sub-issue as GitHub has it: title, body, state and `state_reason`, and `parent_issue_url`;
5. writes only the differences, one group at a time, so a refusal on one (a hand-deleted sub-issue answers 404 or 410) doesn't stop the others.

It keys on the group number, so a renamed group edits its sub-issue's title. The mapping is stored right after the issue is created and before it is attached, and an issue with no `parent_issue_url` is attached on the next sync, so a failed attach can't create a duplicate. The new write methods treat a 404 as a failure, which the existing `call` doesn't.

**One sync per change at a time.** Deliveries are handled concurrently and the bridge serves during catch-up, so two pushes in the seconds a sync takes would both see "no row for group 1" and both create it, or an older read could overwrite newer ticks. `tracking.ts` keeps a per-change queue: a sync asked for during one runs once after it, and reads fresh.

**A failed sync is retried.** If the sync fails, in whole or for any group, the delivery is forgotten so a redelivery works, and the failure is logged. Otherwise the next push or restart picks it up. A rejected sync doesn't block the queue.

**Parsing.** Groups are `## N. Title`; tasks are `- [ ] N.M text` and `- [x] N.M text`, keeping indented lines. Any heading ends a group and a task: archived files have `## 4b.` with `- [x] 4b.1`, and `## Workflow follow-up` with plain bullets. `4b` counts as a group number, so group numbers are stored as text. A checkbox line that doesn't match is logged. A group with no tasks is never closed as done, or `## N.` with nothing parsed would look complete. Missing or groupless `tasks.md` changes nothing, so a moved file can't close every sub-issue.

**Bodies and titles.** Task text comes from an agent reading issue text, and posts as `natea`, so a body is cleaned line by line: no `@name`, no `#N`, no addresses, no `<!--`. It is its own cleaner, not `safeText`, which would turn `venue_list.py` into `venue list.py` and drop `<slug>`; everything else stays as written, so Nate's "tasks as written" holds apart from those four. A group's title is cleaned with `safeText` too, cut at 120 characters, and becomes `Group <N>` if nothing is left. A sub-issue's title leads with the group's title, then the change name, since reporters read it: `The list (add-venue-list)`.

**Attaching.** `POST /issues/<parent>/sub_issues` takes the sub-issue's numeric `id`, not its number, so the store keeps both. GitHub's docs state this field. A live task checks that the token can attach and whether a `not_planned` sub-issue counts in the parent's progress.

**Push events.** The handler goes through the same signature check and delivery claim as today. It acts only when `ref` is `refs/heads/change/<name>` and the store has a published draft with that change. It doesn't look at the payload's file lists, which are capped; since unchanged groups cause no writes, it simply syncs. The bridge's own draft commit stops at the G2 check and writes nothing, and the G2 commit, which is empty and changes no file, is what starts the first sync.

**The trap.** The bridge posts as `natea`, who is on the intake list. A new sub-issue would otherwise start triage through `issues` `opened`, and again through catch-up, which treats any open issue with no state label from an intake user as new. Each triage could reach `spec-review` and start a spec run, a loop that spends Max usage and opens more issues. So `hasMarker(issue.body)`, or a row in `task_issues`, is checked first on both paths, and on `issue_comment`, before anything else. The marker is the existing `<!-- intentable-bridge -->`. An issue's author can edit its body too. A person adding the marker only stops the bridge acting on their own issue, which is safe. If someone removes it from a sub-issue, the `task_issues` check still stops a run, so the guard checks both.

**Rate.** Issue creation can trip GitHub's secondary rate limit if done in a burst. Creating about 5 issues one after another is well under it. Anything GitHub refuses is logged and retried at the next sync.

**Testing.** Bun tests with the existing fake `GitHub`, extended with issue creation, reads and edits, sub-issues, file reads, folder listings and compare, and fixture `tasks.md` text. No real GitHub is touched. The live check is a manual task with Nate's go-ahead.

## Risks / Trade-offs

- **[Notifications]** Each sub-issue notifies people watching the repository, and all of them show as opened by `natea` until the bridge has its own identity. → One per group, and only real changes are written.
- **[A triage loop]** The worst failure here. → The guard (the marker and the recorded sub-issues), on all three paths, with tests for each, and the guard ships before any sub-issue can be created.
- **[Reporters read technical tasks]** Tasks are written for builders, not for Alex or Sam, for example "Add `bin/check-intentable-reviews`". → Group titles give the overview, and they are reworded later if people complain.
- **[The plan changes after G2]** → Removed groups close as not planned, and new ones get a sub-issue.
- **[Merged branch]** After archive the change's `tasks.md` moves, which the fallback reads. If the branch is deleted, the sync finds no file, logs it and changes nothing. A last sync and closing the parent belong to the G4 stage.
- **[Hand-made sub-issues]** One attached by hand counts in the parent's progress, and the guard doesn't cover it, on purpose: Nate's test issue 12 went through triage. He has since deleted it.

## Migration Plan

1. Deploy the guard and the sync together. `add-venue-list` gets its sub-issues when Nate confirms it.
2. Nate, or an agent at his word, adds **Pushes** to the repository webhook.
3. `add-venue-list` and `add-about-page` get their link lines in a further "Draft" commit on each branch, by hand, since they were committed before this change.

**A trap found in the live check (3 November 2026).** `change/add-venue-list` was older than the thumbnail code, so pushing its link line republished its sketches with no thumbnails, and issue 9's comment lost its images until main was merged into the branch. `change/add-about-page` still has the older workflow: it makes thumbnails, but a further push to it renders them in the job that holds the write token, until main is merged in. New drafts don't have this problem.

## Open Questions

None. Nate answered on 3 November 2026: one sub-issue per group, created at G2, tasks as written. These are the author's decisions, not Nate's: taking the commit subject as G2, removing mentions, issue numbers, addresses and `<!--` from task text, cleaning group titles with `safeText`, closing a sub-issue when its tasks are done and reopening it if one is unticked (so the parent's progress is true), and closing a removed group's as not planned (so nothing is lost and it stays out of the way).
