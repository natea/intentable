## Context

A spec run ends with a draft on `change/<name>` and a comment on the issue: the message, the proposal's links, and for `needs-design` three sketches with "Reply here with a, b or c." From then on, the bridge's webhook handler (`bridge.ts` `process`) sends `/approve` to G2. Every other comment reaches `onReply`, which acts only while a question waits or the issue is in `needs-info`. Catch-up does the same. So in `spec-review` and `needs-design`, comments are dropped, and there's no state or record for a picked design. After G2 on a sketched draft, the issue sits in `needs-design` for good (`approval.ts`: "building waits for that").

The pieces a revision needs mostly exist:
- `startRun` can already target a draft branch, which builds do (`fabro.create(..., { branch, sha })`).
- `DraftPublisher` reads a run's files from Fabro, keeps only the change folder, and writes a branch.
- `approval.ts` can fast-forward a draft branch (`fastForward`, `force: false`).
- The draft comment already waits for the Spek pages and is retried until GitHub accepts it.

The fork's side is nycnoise's `add-design-feedback`: the `spec` workflow learns a revision mode, with the same three reviewers and checks, and writes `revision: true` in its result.

## Goals / Non-Goals

**Goals:**
- Anyone on the intake list can answer a draft with feedback, and get a revised draft and an answer on the issue.
- A pick with changes narrows the sketches to one refined option (Nate's decision, 11 November 2026). A bare letter picks it.
- A picked design lets the build start, before or after G2.
- G2 keeps its meaning. After G2, feedback can change only the sketches.

**Non-Goals:**
- Filing split-off issues automatically (taken without Nate). The bridge could file them, but they would appear under Nate's account, the bridge's shared identity, as requests he never wrote. #26's split-off, #36, is already filed. The run's message names the request, and a person files it. Listed under Open Questions.
- Feedback once a build has started.
- Picking by reaction, by label, or by any text other than a bare letter.

## Decisions

### 1. Feedback is any other comment from an intake user on a waiting draft

On an issue in `spec-review` with a published draft and no G2, or in `needs-design` with no pick, the bridge handles each comment it would otherwise drop:
- a bare letter is a pick (decision 6);
- anything else is feedback.

`/approve` is checked first, as now. No command or keyword is needed: Nate's #26 comment is the shape people actually write. A comment that is only a thank-you also starts a revision. The run can make no changes and say so. That costs one run, which is cheaper than a rule that misreads real feedback.

### 2. "Anyone" means anyone on the intake list (taken without Nate)

Nate said "anyone can give design feedback". The bridge reads that as anyone on its intake list, as for triage and clarify, and not as every GitHub user. The fork is public, so an open rule would let any stranger's comment drive an agent run and edit a proposal. Confidence: about 9 in 10 that Nate meant his collaborators (Alex, Sam), not strangers. It is listed under Open Questions, and widening it later is one check.

### 3. A revision runs the `spec` workflow on the draft branch

`startRun` gains a revision target, like a build's: `change/<name>` at its head now. It also gains three inputs:
- `change_name`;
- `feedback`, the comments answered, as JSON `[{author, body}]`;
- `revision_scope`: `proposal` before G2, `sketches` after it. That tells the agent what decision 7 will let through, so feedback after G2 that asks for more gets an answer instead of a refused revision. The issue thread is also passed, as always, so the agent sees the whole conversation. `feedback` says which comments to act on.

It runs the `spec` workflow, not a new one, so the reviewers, checks and sketch rules stay in one place. nycnoise decides how its graph routes a revision. Before that change is merged, the workflow ignores `feedback` and writes a brand-new change. That result isn't a revision, so the bridge refuses it (decision 5) and says so on the issue.

The run's start comment says "The agent is revising the proposal from the feedback (spec)." instead of "writing this up". The run record notes it is a revision, so `status.ts` knows which result to expect.

### 4. Pending feedback, one revision at a time

A new `feedback` table holds pending comment IDs per issue, each with the revision run that answered it (null until one does). The rules:
- A comment is claimed once, through `claimComment` as now.
- While the issue has an unfinished run, the comment is stored and nothing starts.
- When `status.ts` finishes reporting a run's result for an issue that has pending feedback, or reports the run failed or lost, it starts one revision with all of them, oldest first, if the issue still waits.
- Catch-up looks at waiting issues: comments after the bridge's last draft comment that are from intake users and unclaimed become feedback. It then starts a revision for any issue with pending feedback and no run going.

Each step checks again that the issue still waits (`spec-review` with no G2, or `needs-design` with no pick): before a revision starts, before its result is committed, and before a pick is recorded. G2 or a pick may have moved it meanwhile.

A pick is held while a run is unfinished, or while a revision's comment waits for its pages. "Held" means not recorded, and the issue is told to pick again once the revision is posted. Without that, a pick during a revision would start a build whose branch the revision then moves, and BuildPublisher's fast-forward would be refused.

Feedback a revision used up stays answered when that revision is refused or stops: the issue gets the refusal's comment, and anyone can comment again. Feedback comes before the question relay. On a waiting issue, `onReply`'s `openQuestion` check runs only in `needs-info`, so a leftover question can't swallow feedback.

Drafts published before this change, #26 among them, have no recorded draft comment or offered letters. For those, the draft comment is the latest bridge comment linking the change's proposal page. The offered letters come from the one-letter files in the branch's `sketches/`.

Combining the pending comments means two people's notes are answered together. Otherwise each would get a revision that undoes the other's.

### 5. The revision result

`checkSpecResult` accepts a third kind: `{ revision: true, change, labels, message, reviewed, files }`. The bridge uses it only when all of these hold:
- the run was started as a revision;
- `change` is the published change;
- the labels equal the draft's, from the published draft's stored result (stored from now on; for older drafts, re-read from Fabro by the stored run ID, as `readResult` does, or, if Fabro no longer has that run, taken from the issue's `needs-design` label).

A revision that gives `state: needs-info` is refused, not applied, so it can't send the issue back and clear its spec attempt.

`files` lists the change folder's files after the revision, as for a draft. Any other result posts "The agent's revision couldn't be used. Nate will look at it." and changes nothing.

### 6. The pick

A pick is a comment whose whole body, trimmed, is one letter with an optional `.` or `!`, in either case, and the letter is one of the sketches the latest draft comment offered. The latest comment is recorded, so the bridge knows what it offered. "c" picks C. "I like C, but…" is feedback. A letter that wasn't offered is feedback too, so the agent can say it isn't one.

The pick is stored on the issue as `{ letter, commentId, head }`, where `head` is the draft branch's head at the time. A later pick replaces it until a build starts. A committed revision clears it, since the revision may have redone or removed the picked sketch, and its comment asks again. Then the bridge acts on the state:
- **In `spec-review`:** it confirms the pick on the issue ("Design C is picked. Building waits for Nate's `/approve`.").
- **In `needs-design`:** it moves the issue to `building` (the new pick move in `labels.ts`), says so, and starts the build at `head`.

A pick is mechanical, so the bridge handles it itself, with no agent run. Its text is all the bridge needs.

Nate may later drop the pick step (2 November 2026). If he does, G2 moves a sketched draft straight to `building`, as it does now with a pick recorded, and the build gets an empty `picked_design`. The picks table and the `needs-design` → `building` move then go unused.

### 7. Committing a revision

`DraftPublisher` gains `publishRevision`. It reads the run's file record, as `publish` does, but accepts `added`, `modified` and `deleted` files. A deleted file's path is in `old_file.name`, since its `new_file.name` is empty. A modified file needs its `contents`: a degraded record without them is refused, because its patch can't be rebuilt without the base. A renamed file is refused, and the comment says the revision moved a file. Fabro pairs a deleted and an added file as a rename at 50% similarity, so moving a spec folder is refused this way. Only paths under `openspec/changes/<name>/` are kept. Each must pass `proposalPath`, and none may be binary, sensitive or truncated. The listed `files` must equal the folder's files after the changes.

It then builds one commit with GitHub's git data API:
- a tree on the run's target commit's tree, with changed blobs set and removed paths set to `sha: null`;
- a commit whose parent is the run's target.

It fast-forwards `change/<name>` to that commit. If the head isn't the run's target, or the fast-forward is refused, nothing is written, and the issue is told the draft changed while the agent worked. The published-draft record keeps its first base, `targetSha`, which the tracker uses to find the G2 commit, and stores the current head in a new field. G2 reads the head it fast-forwards from, so `/approve` confirms the draft as it stands at that moment, including a revision that someone else's feedback started. The G2 comment links the commit it recorded, so Nate can see what he confirmed.

After G2, a revision may change only:
- files under `sketches/`;
- `design.md`, provided the change is inside its "Sketches" section. The bridge checks that by comparing the file with the "Sketches" section cut out, before and after.

Anything else is refused, and nothing is committed.

### 8. The revision's comment waits for new pages

The draft comment waits until its URLs return 200. After a revision, those URLs are already live with the old pages. So for each remaining sketch, the wait fetches `sketches/<x>.html` and waits until it serves the revision's own text, which the bridge has. The comparison removes the Content-Security-Policy `<meta>` that `publish-spek-page` inserts after the doctype of every sketch. A revision with no sketches waits only for the proposal page to answer, which it already does, so its comment goes out at once; its links still work. `Last-Modified` would not do: Pages jobs for other branches are queued (`spek.yml`), and one could republish old content with a newer date. The thumbnail is linked as `<x>.png?v=<commit>`, so GitHub's image proxy doesn't show the old one. The 10-minute fallback stays. The comment's body is built as the draft comment's is. When one sketch is left, the closing question becomes "Reply with c to use this design, or say what else to change." The narrowing is Nate's decision of 11 November 2026, and the wording is the author's.

### 9. The build after a pick

`approval.ts`'s `proceed` checks for a pick:
- **G2 with a pick already recorded:** the issue goes to `building`, and the build targets the G2 commit, which sits on top of every revision.
- **A pick in `needs-design` (after G2):** the build targets the pick's `head`.

Either way the build run carries `picked_design`, the pick's letter, since the branch may still hold the sketches not picked. nycnoise's build prompt uses it. That head holds the G2 commit, plus only revisions that changed the sketches, so the existing build checks still hold. They are: no change under `.github/` or `.fabro/` after G2, and no closing keywords. `retry-build.ts` keeps its "head holds the G2 commit" rule. `startBuild` defaults to the pick's stored head, not `approval.g2Sha`, when a pick moved the issue. So `catchUpBuild` and `retry-build.ts` carry `picked_design` and target that head too.

The revision commit keeps the issue link line that `issue-task-tracking` adds to the proposal, design and tasks. `publishRevision` adds the line only where it is missing, since the sandbox's files already carry it.

## Risks / Trade-offs

- **A revision per comment.** Every comment from an intake user on a waiting draft costs a full spec run with three reviewers. Pending comments are combined, which bounds it to one run at a time per issue.
- **A slow Pages job.** If the revision's pages never appear, the comment falls back to the 10-minute wait, with no thumbnails. That is degraded but correct.
- **A refused revision can't be republished.** The sandbox is deleted once the run is read, so a modified file's contents are gone. Someone comments again instead. This is a known gap.
- **Earlier comments' links go dead.** `publish-spek-page` rewrites the change's sketches folder, so the first comment's A and B links and thumbnails stop working once a revision removes them. The latest comment is the one to read.
- **Before nycnoise's side is merged**, feedback starts a run that the bridge refuses. Merge order: nycnoise's `add-design-feedback` first, then this one.

## Migration Plan

- Merge nycnoise's `add-design-feedback`, then this change, and redeploy the bridge.
- For issue #26, Nate's comment of 11 November predates the deploy. Catch-up treats it as unanswered feedback on start, which is the live check (task 6.1).

## Open Questions

- **Filing split-off issues.** Should the bridge file them itself, under Nate's account, rather than a person (Non-Goals)?

- **Who may give feedback.** Is anyone on the intake list right (decision 2), or did Nate mean any GitHub user?
- **A pick from someone other than Nate.** Should a pick by Alex or Sam start a build after G2 without Nate? Today it does: "anyone can give design feedback", and the build stops at the pull request anyway.
