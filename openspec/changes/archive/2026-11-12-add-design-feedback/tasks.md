## 1. Store and GitHub

- [x] 1.1 Add to `store.ts` (the published draft keeps `targetSha` and gains `head` and its result's labels):
  - a `feedback` table: issue, comment ID, author, body, the revision run that answered it (null while pending);
  - a `picks` table: issue, letter, comment ID, draft head, time;
  - the run record's `revision` flag;
  - the published draft's current head and the letters its latest comment offered.

  Verify with `store.test.ts`, covering a reopened database, a replaced pick and pending feedback across a restart.
- [x] 1.2 Add `commitTree` to `github.ts`: one commit on a parent from changed and removed paths, through the git data API. Verify against the fake, including a removed file and a parent that is no longer the branch's head.
- [x] 1.3 Extend the test kit's fake GitHub with trees and blobs, and its fake pages with content that changes on publish and carries the inserted policy tag, as the Spek job's does, and verify with `kit.test.ts`.

## 2. Feedback and picks

- [x] 2.1 Add `feedback.ts`: `isPick(body, offered)` and the rule for what counts as feedback. Verify with tests for "A letter not offered", "A pick with changes" and "The approval isn't feedback".
- [x] 2.2 In `bridge.ts`, route comments on `spec-review` and `needs-design` issues to the pick or the feedback path. Verify with tests for:
  - "Feedback before G2", "Feedback after G2" and "Another intake user";
  - "Someone not on the intake list", "No draft yet" and "An issue being built";
  - "The same comment twice" and "Feedback while a revision runs".

  Keep the `proposal-confirmation` and `issue-intake` reply scenarios passing.
- [x] 2.2a Re-check that the issue still waits before starting a revision, committing one and recording a pick, and hold picks during a revision. Verify with "Pending feedback after the issue moved on", "A revision result after the issue moved on", "A pick while a revision runs" and "Feedback while the revision's comment waits".
- [x] 2.3 Catch-up: unanswered feedback on waiting issues, and pending feedback with no run going. Include the fallback for drafts published before this change. Verify with "Feedback while the bridge was down" and "Issue 26's draft from before the deploy".

## 3. The revision run

- [x] 3.1 `startRun` for a revision: target the draft branch at its head, and add the inputs `change_name`, `feedback` and `revision_scope`. Change the start comment to the revision wording. Verify with "Revision run for issue 26" in both `design-feedback` and `issue-intake`, and "The run is told it may change only the sketches", keeping the other "Runs carry the issue and target the fork" scenarios passing.
- [x] 3.2 `checkSpecResult` accepts the revision kind, and `status.ts` uses it only for a revision run of the published change with the draft's labels. Verify with "A new change instead of a revision", "A revision that drops needs-design" and "A revision result from a spec run that wasn't one" and "A revision that sends the issue back", keeping "Spec result with a state" passing.
- [x] 3.3 `DraftPublisher.publishRevision`: added, changed and removed files under the change folder, one commit, a fast-forward, and the draft's new head recorded, and the issue link line kept. Verify with:
  - "Revision committed", "A stray edit", "A renamed file" and "The branch moved", with deletions read from `old_file.name`;
  - "A revision after G2 that changes the proposal" and "A revision after G2 that changes a sketch";
  - "Refs written for a revision", keeping "Refs written" and "Refs written for G2 and a build" passing.
- [x] 3.4 The revision's comment waits until each sketch page serves the revision's text, and links thumbnails with `?v=<commit>`. When one sketch is left, it asks the one-sketch question. Verify with "Revision reported", "Pages that never update", "Old thumbnails still live", "One refined sketch" and "Several sketches left", keeping "A draft's comment waits for its pages" passing.
- [x] 3.5 After a revision's result is reported, or the run fails or is lost, start the next revision for pending feedback. Verify with the second half of "Feedback while a revision runs". Also verify that catch-up and `retry-build.ts` carry the pick for a build a pick started.

- [x] 3.6 Found in the live check (issue #26, 11 November 2026): a revision run that fails uses up its feedback. Add `Bridge.retryRevision` and `deploy/spark/retry-revision.ts <issue>`, which put the last revision run's feedback back in the queue and start a new revision. Verify with "Retry after a failed revision" and "Nothing to retry".

## 4. Picks, G2 and the build

- [x] 4.1 The pick move `needs-design` → `building` in `labels.ts`. Verify with "A pick moves the issue to building" and "A run asks to leave needs-design", keeping the other "Moves this change allows" scenarios passing.
- [x] 4.2 Record picks and say so. In `needs-design`, also move the issue and start the build at the pick's head. Clear the pick when a revision is committed. Verify with "Picked before G2", "Picked after G2", "A revision after a pick", "A second pick", "A pick after G2 starts the build" and "Build starts after a pick". Keep "An intake user can't start a build", "Build starts after G2" and "The start fails" passing.
- [x] 4.3 `approval.ts`: G2 with a pick goes to `building`. Add `picked_design` to the build run's inputs. Verify with:
  - "Design already picked", keeping "No screens needed", "Screens needed" and "Sketches without the label" passing;
  - "The build knows the pick", "Build run with a picked design", "Revised after G2, then picked" and "Catch-up after a pick's build failed to start".

## 5. Docs

- [x] 5.1 Update `docs/dictionary.md`: `build run`, `draft branch`, `change_name`, `workflow result` and `catch-up` for revisions and picks, and new entries for feedback, revision run, pick, `feedback`, `revision_scope` and `picked_design`. Verify every term in the new requirement names appears in `docs/dictionary.md`.
- [x] 5.2 Describe feedback, picks and the revision run in `bridge/README.md` and in the issue-to-preview diagram's notes (the sketch-pick diagram, `docs/diagrams/4-sketch-pick.mmd`, which is the one on main). Verify the README names the `feedback`, `revision_scope` and `picked_design` inputs as `fabro-api.ts` does.

## 6. Live check (with Nate's go-ahead to merge and redeploy)

- [x] 6.1 After nycnoise's `add-design-feedback` is merged and the bridge is redeployed: confirm that catch-up starts a revision for Nate's 11 November comment on issue #26. The revision should leave one refined sketch C, answer whether the show picker appears always, and name the site-wide header as a separate issue to file. #36 isn't in #26's thread, so the run can't know it; a comment on #26 pointing to #36, written before the deploy, would join the same revision as feedback. Its comment should ask "Reply with c to use this design".
  - Done 11 November 2026. The bridge restarted at 17:49:36 and catch-up started revision run 01M75VNMQZH86GFHN7TPNMNGGB for Nate's comment five seconds later.
  - That run failed at `check_draft`, because the agent wrote no `.intentable/draft.json`. Nate's retry 01M75WC4A0QK9RJXSK7PG8J2E0 failed at Fabro's final checkpoint on a Daytona error.
  - `retry-revision.ts 26` started 01M75YRAC9N1X3J6FEZ1HZKMCH. It left one refined sketch C, said the show picker appears only after a right swipe, named the site-wide header as its own issue, and its comment asked "Reply with c to use this design, or say what else to change."
  - Three more revisions followed from Alex's and Nate's feedback (8ceb932, 89a97ff, b09ef0a). One was lost to a moved branch, and one to a timed-out webhook; `catch-missed-feedback` covers both.
- [x] 6.2 Reply `c` on #26 and confirm that the pick is recorded and the issue stays in `spec-review`. Then, on Nate's `/approve`, confirm that the issue moves to `building` and the build carries `picked_design` `c`.
  - Done 12 November 2026 (UTC). Nate replied `c` at 00:28: the bridge recorded pick c and said building waits for `/approve`, and the issue stayed in `spec-review`. His `/approve` the same minute moved it to `state:building` and started build run 01M76JG8V89WNYT5W27KQXN2XC, whose inputs carry `picked_design: c`. It opened pull request #54.
