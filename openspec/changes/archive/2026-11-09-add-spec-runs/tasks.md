## 1. Store and run starts

- [x] 1.1 Add `spec` to `Workflow`, the `spec_attempts` table with `claimSpec(issue)`, and the nullable `target_sha` and `change` columns with their migration
- [x] 1.2 Return `{ runId, target }` from `RunStarter.create`, record the target with the run, and update `deploy/spark/check-run.ts`
- [x] 1.3 Add `Bridge.startSpec`, the `onSpecReview` hook from `RunWatcher.apply` and the catch-up branch, and add the `spec` words to the start comment
- [x] 1.4 Add `deploy/spark/retry-spec.ts`, and the catch-up log for spec attempts with no run
- [x] 1.5 Add tests for "Clarify writes it up", "Back to spec-review after a question", "Retry after a failed run", "Nothing to retry", "A move refused", "Already tried", "Written up while the bridge was down", "Issue with a run going" and "Spec attempt already recorded"

## 2. Publishing the draft

- [x] 2.0 Allow the move `spec-review` → `needs-info`, apply a `needs-info` spec result like any result, and clear the issue's spec attempt; add tests for "A spec run sends the issue back" and "Back for a question", and keep "Clarify finishes the questions" and "A gated step is not allowed yet" passing
- [x] 2.1 Read `change`, `reviewed` and `files` from the result, and refuse a spec result with a state, another label, no change, or a bad `reviewed` or `files`
- [x] 2.2 Read the proposal files from Fabro's record of the run's files, and check the name, the paths, the count, the match with `files`, and that the review summary is present in the result's stage
- [x] 2.3 Add `GitHub.createBranchWithFiles` (Git Data API, create only, raw statuses) and the fake's refs, contents, trees, commits and error statuses
- [x] 2.4 Commit the draft, record `change`, then apply the labels and post the message with the links line; report a refusal or failure before the branch exists as "couldn't be published"; after it, log a failed label and retry a refused comment
- [x] 2.5 Add `deploy/spark/republish-draft.ts`, and hold the draft's comment until its pages are live, with tests for "Comment after the thumbnails", "Pages that never appear" and "The wait survives a restart"
- [x] 2.6 Add tests for "Draft committed", "Summary from the result's stage", "Only the change's folder", "Text while the sandbox lives", "Text from the stored diff", "Branch already exists", "Unsafe name", "Change folder already at the base", "Unsafe path", "No files or too many", "A file missing", "Fabro fails while reading the result", "No commit recorded for the run", "GitHub refuses the write", "Labelling fails", "The comment is refused, then accepted", "A refusal that never clears", "The question fails to post", "Refs written", "Link posted", "Reviewers not satisfied", "Needs design", "Sketches linked", "Sketch labels from the options", "Why and risk for each sketch", "Why and risk are cleaned", "Other sketch names", "Spec result with a state", "Change recorded", "A spec run's draft can't be published", "Published after the token was fixed", "Not a spec run", "Already published", "Fabro fails while reading a run's result" and "Spec result names its change"; keep the existing tests for "Triage asks for more information", "Clarify finds the issue clear" and "Result missing" passing

## 3. Docs and settings

- [x] 3.1 Add `spec run`, `spec attempt`, `draft branch`, `proposal page`, `review summary`, `proposal files`, `sketch` and `thumbnail` to `docs/dictionary.md`, and add `change`, `reviewed` and `files` to `workflow result`
- [x] 3.2 Describe in `bridge/README.md` the spec stage, the token's Contents write, the retry and republish commands, replies during a spec run, and the deployment order

## 4. Live check (with nycnoise's `add-spec-workflow`)

- [x] 4.1 Nate gives the token Contents: Read and write on natea/newenglandmusic, and adds a ruleset on `main` blocking force-push and deletion (Nate set the ruleset on 2 November 2026, but it targeted no branches, so it protected nothing, as `add-issue-assignment` found; since 9 November 2026 it targets the default branch, `~DEFAULT_BRANCH`, with no bypass, at Nate's request during `add-build-runs`. Nate's answer, 9 November 2026, for `add-issue-assignment`: option C. `main` also requires a pull request with one approval, approvals dismissed on a new push, and code-owner review, with a `CODEOWNERS` file naming Nate, in a second ruleset that repository admins bypass, so Nate still merges directly.)
- [x] 4.2 With Nate's go-ahead, deploy with `FABRO_WORKFLOW_REF` set to `change/add-spec-workflow`, so catch-up starts the spec run for issue #9; first check with `gh issue list --label state:spec-review` that #9 is the only issue in `spec-review`, since catch-up starts one for each
- [x] 4.3 Check the draft branch, its single commit, its Spek page (which includes the test branch's unmerged change, and is kept) and the issue comment
- [x] 4.5 Check the final comment on a real run: issue #11, `add-about-page`, published by the bridge itself, with thumbnails from the Spek job and the comment about two minutes after the branch
- [ ] 4.6 Check a real send-back to `needs-info`, which hasn't happened on a live run yet
  - 9 November 2026: still not seen live when the change was archived. The tests cover it ("A spec run sends the issue back", "Back for a question"). Check the first real send-back's comment and labels.
- [x] 4.4 Remove the test setting only after nycnoise's `add-spec-workflow` is merged and pushed to the fork's `main`, which waits for Nate's G4 and his go-ahead to push `main`

## Workflow follow-up

- Archived on 9 November 2026 with 4.6 open: check the first real send-back to `needs-info` on a live run.
