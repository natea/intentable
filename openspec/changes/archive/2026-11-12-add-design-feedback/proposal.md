## Why

When a spec run publishes a draft with sketches, the issue gets a comment asking "Reply here with a, b or c". Nothing reads the reply. While an issue is in `spec-review`, the bridge acts on `/approve` and ignores every other comment, and in `needs-design` it acts on nothing. So feedback on a proposal or its sketches goes unanswered, and a design can't be picked.

Issue #26 on the fork shows it. On 11 November 2026 Nate replied to the Discover page's three sketches: he liked C but wanted the video playing instead of the photo, a swipe hint, a clearer way to save shows, service icons on the links, and a site-wide header. Nothing answered, and nothing could.

Nate decided on 11 November 2026:
- anyone can give design feedback, not only Nate;
- a pick with changes ("C, but…") narrows the sketches to one refined option, not three new variations;
- a request outside the issue's scope becomes its own issue (the site-wide header became issue #36);
- this change is proposed and built, then #26 is its live test.

## What Changes

- **Feedback starts a revision run.** On an issue with a published draft that waits on people, in `spec-review` before G2 or in `needs-design` before a design is picked, a comment from an intake user starts a run of the fork's `spec` workflow. That comment isn't `/approve`, isn't the bridge's own, and isn't a bare pick. The run carries the usual issue inputs, `change_name`, `feedback` (the comments it answers) and `revision_scope`: `proposal` before G2, `sketches` after it, so the agent knows what it may change. It targets the draft branch at its head, not the default branch. The fork's workflow (its own change, `add-design-feedback` in nycnoise) revises the proposal and its sketches from the feedback, has the three reviewers read it again, and writes a revision result.
- **Anyone on the intake list.** "Anyone" is read as anyone the bridge already takes input from, its intake list, not every GitHub user. The fork is public, so a stranger's comment would otherwise drive an agent. This reading was taken without Nate and is flagged in the design.
- **One revision at a time.** Feedback written while a run is going waits. When the run's result is posted, the bridge starts one more revision for every comment that came in meanwhile. Catch-up on start does the same for feedback written while the bridge was down.
- **A revision is committed on top of the draft branch.** The bridge commits the run's changes to `openspec/changes/<name>/` (added, changed and removed files) as one new commit on `change/<name>`, by fast-forward from the commit the run read. If the branch moved meanwhile, nothing is committed and the issue is told. The draft branch is still never force-updated or deleted. After G2, a revision may change only the sketches and the design's "Sketches" section. Anything else would change what Nate confirmed, so it is refused.
- **The issue is told what changed.** The bridge posts the run's message, which says what changed, answers any question in the feedback, and names any request it split off as its own issue. It adds the proposal's links and the sketches, after the updated pages are live. With one sketch left, it asks "Reply with c to use this design, or say what else to change."
- **A bare letter is the pick.** A comment from an intake user that is nothing but a letter of an offered sketch, like `c` or `C.`, records that sketch as the pick. The comment then says the design is picked and what comes next. "I like C, but…" is feedback, not a pick. A pick made while a revision is under way isn't recorded, and the issue is asked to pick again once the revision is posted. A committed revision clears the pick, since it may have changed the picked sketch.
- **The pick lets the build start.** In `needs-design`, a pick moves the issue to `building` and starts the build. Before G2, the pick is kept, and G2 then moves the issue straight to `building`. The build targets the draft branch's head when the pick was recorded, which holds the G2 commit and any revisions after it. The build also carries the input `picked_design`, the pick's letter, so it builds that sketch and not the others.
- **New move:** `needs-design` → `building`, made only by a pick, never by a run's result.

Out of scope:
- filing split-off issues automatically: the run's message names them, and a person files them;
- feedback after the issue reaches `building`;
- picking with anything other than a bare letter, such as a reaction;
- the bridge's comment linking `compare.html` (from nycnoise's `use-html-wireframes`). With one sketch left, the comparison page isn't needed.

## Capabilities

### New Capabilities

- `design-feedback`: comments on a waiting proposal start revision runs, revisions are committed on top of the draft branch and reported, and a bare letter records the picked design.

### Modified Capabilities

- `issue-intake`: "Runs carry the issue and target the fork" adds the revision run's target and inputs; "Only intake users start runs" lets an intake user's pick after G2 start the build.
- `proposal-drafts`: "The bridge creates draft branches and never rewrites one" allows the revision's fast-forward; "A spec result is checked before use" adds the revision shape.
- `proposal-confirmation`: "G2 moves the issue on" goes to `building` when a design is already picked.
- `label-protocol`: "Moves this change allows" adds `needs-design` → `building` on a pick.
- `change-builds`: "G2 starts one build run" also starts it on a pick after G2, still one attempt per G2.

## Impact

- `bridge/src/bridge.ts`: comments in `spec-review` and `needs-design`, the revision start, and catch-up.
- `bridge/src/feedback.ts` (new): what counts as feedback or a pick, and the pending feedback.
- `bridge/src/drafts.ts`: the revision result and its commit, and the one-sketch question.
- `bridge/src/status.ts`: a revision run's result.
- `bridge/src/approval.ts`: G2 with a pick recorded, and the build's target after a pick.
- `bridge/src/labels.ts`: the pick's move.
- `bridge/src/store.ts`: feedback comments, picks, and the build's base.
- `bridge/src/github.ts`: a commit of changed and removed files on top of a branch.
- `bridge/src/fabro-api.ts`: the `feedback`, `revision_scope` and `picked_design` inputs.
- Tests beside each, `bridge/README.md` and `docs/dictionary.md`.
- Depends on nycnoise's `add-design-feedback` for the workflow side, merged first. Until then, the `spec` workflow ignores `feedback` and writes a new change. The bridge refuses that result as not a revision, and tells the issue.
