## 1. Settings and store

- [x] 1.1 Read `OWNER_LOGIN` (required, lower-cased) and `SANDBOX_BUILD_LIFETIME_MINUTES` (default 360, 1 to 1440) in `config.ts`. Add `OWNER_LOGIN` to the required settings in `config.test.ts`, and verify with tests for "Owner not set", "A longer build lifetime" and "A bad build lifetime", keeping "A bad setting" and "A longer lifetime for previews" passing.
- [x] 1.2 Add to `store.ts`:
  - `build` to `Workflow`;
  - an `approvals` table: issue, change, comment ID, G2 commit, the build's head on the draft branch, pull request, time;
  - a `build_attempts` table with `claimBuild`, `clearBuild`, `hasBuildAttempt` and `buildAttemptsWithoutRun`;
  - `publishedChange`, reading spec runs only.

  Verify with `store.test.ts`, covering a reopened database and a build run that never sets `change`.
- [x] 1.3 Add `OWNER_LOGIN` and `SANDBOX_BUILD_LIFETIME_MINUTES` to the settings in `bridge/README.md` and to the fresh-setup steps in `deploy/spark/README.md`. Verify the README's example settings file matches `loadConfig`'s required keys.

## 2. GitHub calls

- [x] 2.1 Add to `github.ts`:
  - `branchCommit` (head SHA and tree);
  - `createEmptyCommit`;
  - `fastForward`, which uses `PATCH` with `force: false` and returns `"moved"` or `"refused"` on a 422;
  - `compare`, which pages through commits;
  - `commitFiles`, which reads every page of a commit's files and says when GitHub couldn't list them all;
  - `pathExists`;
  - `createPullRequest`, which returns `"exists"` on a 422 for an existing one;
  - `openPullRequestFrom`.

  Verify with unit tests against the fake.
- [x] 2.2 Extend the test kit's fake GitHub with refs that only fast-forward, compares, commit file lists (including renames and a cut-off list), pull requests and their error statuses. Pass the store and the owner where `harness.ts` builds `SandboxLimiter` and `Bridge`, and verify with `kit.test.ts`.

## 3. Moves

- [x] 3.1 Give `moveState` who asks (`run` or `g2`), with G2's own moves `spec-review` → `building` and `needs-design`. Verify with tests for "G2 moves the issue to building", "G2 moves the issue to needs-design" and "A build run asks for the next state", keeping "A gated step is not allowed yet", "Clarify finishes the questions" and "A spec run sends the issue back" passing.

## 4. G2 from the issue

- [x] 4.1 Add `approval.ts`:
  - recognising `/approve`: first line, case, marker, owner login and pinned account;
  - the checks (state, unfinished run, published draft, branch exists) with their plain replies;
  - finding or adding the G2 commit, fast-forward only, with the comment's link in its body;
  - routing to `needs-design` from the label or the draft's `sketches/` folder.
- [x] 4.2 Route a created comment through `/approve` before the reply path in `Bridge.process`, claiming it once. Then store the G2, move the issue, and comment what comes next. A refused fast-forward gets the "changed while it was being confirmed" reply. Pass the owner in `deploy/spark/retry-spec.ts`, which builds a `Bridge`.
- [x] 4.3 Verify with tests for:
  - "Nate approves", "Text after the command", "Someone else approves", "A different account under the owner's login", "The bridge's own comment", "Not the first line" and "The same delivery twice";
  - "Not in spec-review", "No draft published", "A run going" and "Draft branch gone";
  - "G2 commit added", "Nate already pushed the commit by hand", "The branch moved during G2" and "Approving again after a failed G2";
  - "No screens needed", "Screens needed", "Sketches without the label" and "An intake user can't start a build";
  - keeping "Someone not on the list opens an issue", "A listed username now belongs to another account", "Someone not on the list comments while waiting for information" and "Refs written" passing.
- [x] 4.4 Add `G2`, `owner`, `/approve`, `G2 commit` and `approval` to `docs/dictionary.md`. Change `draft branch` to say it gains the G2 commit and the build's commits. Describe G2 in `bridge/README.md`, including the marker guard and what changes with the Intentable GitHub App.

## 5. Starting builds

- [x] 5.1 Let `RunStarter.create` take a target other than the workflow's branch. Add the `change_name` input for `build`, and verify with tests for "Build run for issue 14", "Build run with a test branch", "Triage run for issue 42", "Test branch from configuration", "Issue text that looks like a value", "A workflow with child workflows" and "The same workflow as the CLI would send", and that `deploy/spark/check-run.ts` still type-checks.
- [x] 5.2 Add `Bridge.startBuild`: claim the attempt, then start the run at the G2 commit, keeping the delivery and comment claimed when the start fails. Add the `build` words to the start comment, and verify with tests for "Build starts after G2", "The start fails" and "A build that could not start", keeping "Run could not start", "The workflow is missing", "Fabro can't be reached" and "Start refused after the run was created" passing.
- [x] 5.3 Add the catch-up branches:
  - an unhandled `/approve` as the latest comment, in `spec-review` or any other state, before the clarify branch;
  - a handled `/approve` with no G2;
  - a G2 left in `spec-review`;
  - `building` with a G2 and no attempt;
  - the logs for an attempt with no run, and for a published build with no pull request.

  Verify with tests for "Approved while the bridge was down", "An approval on an issue waiting for information", "An approval that stopped partway", "Stopped after recording G2", "Stopped before the build started", "Build attempt already used", "Published with no pull request" and "Building by hand".
- [x] 5.4 Add `deploy/spark/retry-build.ts` and `Bridge.retryBuild`, targeting the draft branch's head. Verify with tests for "Retry after a failed run", "Retry after Nate fixed the branch", "Work published but no pull request" and "Already built".
- [x] 5.5 Add `build run`, `build attempt`, `run branch` and `change_name` to `docs/dictionary.md`, and add approvals, G2s left partway and builds to `catch-up`. Describe in `bridge/README.md`:
  - the build stage and the retry command;
  - questions during a build, and what a slow answer costs;
  - the subscription's usage-limit risk.

## 6. Publishing a build

- [x] 6.1 Add `checkBuildResult` (labels empty, no state, `message`, `outcome`, `change`), and read `.intentable/pull-request.md` from the result's stage. Verify with tests for "Usable result", "Another change", "A build result with a state", "Build result names its outcome" and "No pull request summary".
- [x] 6.2 Add `builds.ts`, which checks the run branch:
  - it exists;
  - it is ahead of the run's `target_sha` with nothing behind and at least one commit;
  - each commit after the G2 commit has its files, renames included, fully listed, touches nothing protected, and has no closing keyword in its message.

  It then fast-forwards `change/<name>` and stores the head in the issue's G2 record. Verify with tests for "Work published", "No run branch", "The draft branch moved", "A workflow file changed", "A protected file changed and changed back", "Too many files to list", "A pushed commit after G2 is checked too", "A commit that would close an issue" (with the colon, cross-repository and several-reference forms), "Nothing built", "Build stopped early" and "Stopped before the first group".
- [x] 6.3 Open the pull request:
  - title, body, `Issue #N` without a closing keyword, and the cleaned summary;
  - reuse an open one from that head;
  - record it, then post the message with the pull request line.

  After the fast-forward, report a refused pull request and only log a failed comment. Verify with tests for "Build complete", "Summary with a closing keyword and a mention", "A pull request already exists", "Refs written for G2 and a build", "Link posted", "The comment fails after the branch moved", "The pull request can't be opened" and "A build run's work can't be published".
- [x] 6.4 Wire `build` results into `RunWatcher.finished`, and verify "Triage asks for more information", "Clarify finds the issue clear", "Fabro fails while reading a run's result", "A spec run's draft can't be published", "Result missing" and "Spec result names its change" still pass
- [x] 6.5 Add `deploy/spark/republish-build.ts` and `RunWatcher.republishBuild`, skipping the fast-forward when the branch already holds the run's head. Verify with tests for "Published after the token was fixed" and "Not a build run".
- [x] 6.6 Update the docs:
  - `docs/dictionary.md`: add `pull request summary`, `outcome` and `protected files`, and the build fields to `workflow result`;
  - `bridge/README.md`: describe the publish checks and what they don't stop, the pull request and the summary's cleaning, and the republish command. Add Pull requests to the token's permissions table, and replace "only creates new `change/` branches" with the fast-forward rule;
  - `deploy/spark/README.md`: add Pull requests write to the token step.

  Verify each README names Pull requests.

## 7. Build sandboxes' lifetime

- [x] 7.1 Use the build lifetime for a sandbox whose run is a recorded `build` run, both when setting the deadline and in the never-extended comparison of `neededChanges`. Verify with tests for "A build run's sandbox", "A build started by hand" and "A build sandbox's deadline is kept", keeping "A new sandbox from Fabro", "A longer idle stop is lowered", "A negative auto-delete", "A stopped sandbox", "An archived sandbox" and "A sandbox that already has its limits" passing. Document the setting in `bridge/README.md`, and add `build lifetime` to `sandbox limits` in `docs/dictionary.md`.

## 8. Plan and live check (with nycnoise's `add-build-workflow`)

- [x] 8.1 Update `docs/plan.md`:
  - close the subscription-or-API-key decision (subscription, 9 November 2026);
  - split step 5 into this change and the preview-and-G4 change;
  - say G2 is now `/approve`;
  - name the Intentable GitHub App and Fabro's GitHub sign-in as later changes.

  Verify no "open decision" in it contradicts this change.
- [x] 8.2 Nate gives `intentable-bridge` Pull requests: Read and write, and adds `OWNER_LOGIN=natea` to the bridge's settings on the Spark. Verify the bridge starts and logs its owner.
  - 9 November 2026: Nate added Pull requests: Read and write to the token. A pull request from a branch that doesn't exist got 422, not 403, so the token on the Spark may open pull requests. `OWNER_LOGIN=natea` was added to `bridge.env`, which stays mode 600. The bridge's start line now names the owner (added for this check): `intake list: natea, alex, sam; owner: natea`.
- [x] 8.3 Before deploying, check live, and stop if any check fails:
  - that the fork's `main` is protected against force-pushes and deletion, through `gh api repos/natea/newenglandmusic/rules/branches/main`. It must list both `non_fast_forward` and `deletion` (Nate's decision, 9 November 2026). Today the ruleset targets no branch, so Nate, or an agent with his go-ahead, first points it at `main`. A rule blocking direct pushes isn't required, since Nate keeps pushing to `main`;
  - that `change/add-build-workflow` carries `main`'s other workflows;
  - with `gh issue list --label state:spec-review` and `state:needs-info`, which issues could be approved, and that none is about to reach `spec-review`.

  Then, with Nate's go-ahead, deploy with `FABRO_WORKFLOW_REF=change/add-build-workflow`.
  - 9 November 2026:
    - at Nate's request, ruleset 26405745 now targets `~DEFAULT_BRANCH`, and `rules/branches/main` lists `deletion` and `non_fast_forward`, with no bypass;
    - `change/add-build-workflow` is 8 ahead of `main` and 0 behind, so it carries `main`'s other workflows;
    - #9, #11, #13 and #14 are in `spec-review`, and all four already have a spec attempt and a published draft, so catch-up starts no spec run. #15 is in `needs-info`;
    - with Nate's go-ahead, the database was backed up to `~/.intentable/bridge-before-build-runs.db`, this branch was deployed with `setup.sh` and the test setting added, and the bridge restarted. Catch-up started nothing.
- [x] 8.4 Nate comments `/approve` on issue #14. Check:
  - the G2 commit on `change/export-venues-csv`;
  - `state:building`;
  - the run's target and `change_name` in Fabro;
  - the sandbox's 360-minute deadline, still unchanged at the next check.
  - 9 November 2026, 22:01: Nate's `/approve` on #14 added `3316569` "Confirm proposal export-venues-csv (G2)" on top of the draft and moved #14 to `building`, with both comments. Build run `01M7158HF3VCMA82D8XCMZYQAP` targeted `change/export-venues-csv` at `3316569` with `change_name` `export-venues-csv`. Its sandbox got the idle stop, the delete delay and the 360-minute lifetime, and no later check changed them.
- [x] 8.5 When the run ends, check:
  - the run branch's commits, including the refactoring commit, recording any checkpoint commits Fabro added in `design.md`;
  - the fast-forward of `change/export-venues-csv`;
  - the pull request to `main`, and whether it is a draft;
  - the issue comment;
  - with `add-issue-task-tracking` deployed, that its sub-issues are created at G2 and ticked when the build is published.
  - 9 November 2026, 22:16, about 15 minutes after G2:
    - The run branch held 4 task-group commits, 1 refactoring commit and 8 checkpoint commits, `fabro(<run-id>): <node> (success)`, one per step and all empty.
    - The bridge fast-forwarded `change/export-venues-csv` to `6675cc7` and opened #16 to `main`. It isn't a draft, it names #14 without closing it, and its body holds the summary. It then posted the agent's message with the link.
    - The build's first commit carried `.claude/settings.local.json`, the agent session's saved permissions. It was removed from #16 by hand (`3d4594e`); nycnoise's `add-build-workflow` now keeps it out.
    - Task tracking wasn't checked. Deploying this branch, cut from `main`, replaced the task-tracking bridge that had been running from its own branch, so no sub-issues appeared.
- [x] 8.6 Remove the test setting only after nycnoise's `add-build-workflow` is merged and pushed to the fork's `main`, which waits for Nate's G4 and his go-ahead to push `main`
  - 9 November 2026: with Nate's G4, `add-build-workflow` and `export-venues-csv` (#16) were merged and pushed to the fork's `main` (9aa86b5), where the suite's 1620 tests pass. `FABRO_WORKFLOW_REF` was removed from `bridge.env` (a copy kept as `bridge.env.before-8.6`, both mode 600) and the bridge restarted, so builds now target `main`'s workflow.

## Workflow follow-up

- Archive `host-on-spark` and `add-spec-runs` before this change, since its deltas modify requirements they add or change (`issue-intake`, `run-status`, `label-protocol`, `sandbox-limits`, `proposal-drafts`).
- The preview, `preview-ready` and G4 are the next change. The Intentable GitHub App and Fabro's GitHub sign-in for Alex and Sam are their own changes.
