## Why

Once a spec run has published a proposal, its issue stays in `spec-review` and nothing happens next. Sam's issue #14 has a reviewed proposal on `change/export-venues-csv` and no way to be built. Nate confirms a proposal at gate G2, but today that is only an empty commit he pushes by hand, and the label protocol refuses every move out of `spec-review` except a send-back. This change adds G2 to the issue and builds the change once Nate confirms it. It covers the first half of step 5 of the plan: G2 and the build run (task groups, tests, a refactoring pass) up to the pull request. The preview and G4 come in the next change (Nate's decision, 9 November 2026).

## What Changes

- **Nate confirms G2 by commenting `/approve`** (Nate's decision, 9 November 2026). The comment must:
  - be on an open issue in `spec-review` that has a published draft;
  - come from the owner's GitHub account, as the signed webhook gives it: the login set in the bridge's settings, pinned to the account ID first seen under it, as for intake users;
  - have `/approve` as its first line;
  - not carry the bridge's marker. The bridge posts as Nate for now, so this keeps an agent's relayed message from approving anything. Once the planned Intentable GitHub App posts as its own bot user, the owner check alone would rule that out, and the marker check stays as a second guard.

  A `/approve` from anyone else is ignored. One from Nate that can't be acted on gets a plain reply saying why: the issue is in another state, has no draft, its draft branch is gone, or it has a run going. An approval missed while the bridge was down is caught up when it starts.
- **The bridge records G2 on the draft branch.** It adds the empty commit `Confirm proposal <name> (G2)` on top of `change/<name>`. The commit body links the comment it came from. It only fast-forwards, and it adds no second commit if the branch already has one for this change. The commit confirms the branch as it stands at that moment.
- **G2 moves the issue on.** There are two new moves, made only by G2, never by a run's result:
  - `spec-review` → `building`;
  - `spec-review` → `needs-design`, when the issue has the `needs-design` label or its draft has sketches. The sketch is picked before anything design-related is built (Nate's decision, 2 November 2026), so for such an issue G2 is recorded, and the build waits for the picking stage, which is a later change.
- **G2 starts a build run.** The bridge starts nycnoise's `build` workflow for the issue. It is like the other runs, except:
  - its target is `change/<name>` at the G2 commit, not the default branch;
  - it carries one more input, `change_name`.

  There is one build attempt per G2, a failed start included. Catch-up starts a missing build, and finishes a G2 whose move didn't happen. `deploy/spark/retry-build.ts <issue>` lets Nate try again. It builds from the draft branch's head, so a fix Nate pushed after a refused build is picked up. It refuses once a build's work is on the branch, and points to the republish command instead.
- **The build's work lands on the draft branch.** The workflow:
  - applies the change one task group at a time, one commit each, never committing on red (rule G3);
  - then makes a refactoring pass as its own commit.

  If a group can't be made green, it stops there and says so. Fabro pushes the work as the run branch `fabro/run/<run-id>`. When the run succeeds, the bridge:
  1. checks the run branch only adds commits to `change/<name>` as it was at G2;
  2. checks no commit touches `.github/`, `.fabro/` or the script the fork's Spek job runs;
  3. fast-forwards `change/<name>` to the run branch;
  4. opens a pull request from `change/<name>` to `main`, linking the issue, the proposal page and the run, without closing the issue. The agent's summary is cleaned of closing keywords and mentions first.

  A build that stopped early isn't published at all (Nate's decision, 9 November 2026). The bridge posts its message, saying where and why it stopped, and Nate decides what next.

  Fabro's own pull requests stay off. That is the author's choice, which the GitHub App change can revisit: Fabro would open one from `fabro/run/<run-id>`, but the pull request belongs on `change/<name>`, where the change's Spek page and sub-issues already are.
- **The issue is told.** The bridge posts the run's message with a link to the pull request. The issue stays in `building`. A refused or failed publish changes nothing on the branch, and gets a comment that Nate will look at it. `deploy/spark/republish-build.ts <run>` publishes a succeeded build again without a new run.
- **Build sandboxes live longer.** A build is long, and the 180-minute lifetime could end one mid-run. The sandboxes of build runs get their own lifetime, `SANDBOX_BUILD_LIFETIME_MINUTES`, 360 by default. Other runs keep theirs.
- **Build runs use the Claude subscription** (Nate's decision, 9 November 2026). The `daytona` environment already passes `CLAUDE_CODE_OAUTH_TOKEN`, so nothing changes there.
- **BREAKING (settings):**
  - the bridge needs `OWNER_LOGIN`;
  - its GitHub token also needs Pull requests: Read and write.

  Nate changes both. Neither token gets the Workflows permission. That missing permission is what makes GitHub refuse a push that changes `.github/workflows/`. When the Intentable GitHub App replaces the bridge's token, the app gets these permissions instead, and still not Workflows.
- **Docs:** `bridge/README.md`, `deploy/spark/README.md`, `docs/dictionary.md` and `docs/plan.md`. The plan closes the subscription-or-API-key decision, and splits step 5 into this change and the preview-and-G4 change.

Out of scope:
- the sandbox preview, `preview-ready`, gate G4, merging and closing the issue: the next change;
- picking a sketch, and building an issue that waits in `needs-design`;
- revising a draft after comments, and confirming a revision;
- the `build` workflow itself, which is nycnoise's `add-build-workflow`. This change defines what the bridge sends it and reads back.

**Dependencies:**
- **Builds on `host-on-spark` and `add-spec-runs`:** both are on `main` but not yet archived. This change builds on their run target rules, spec attempts and published drafts. It archives after them, and their archives wait on open live checks.
- **Not the Intentable GitHub App** (Nate's plan, 9 November 2026): the app will post and open pull requests as its own bot user instead of Nate's account. Nothing here depends on which identity the bridge uses.
- **Works with `add-issue-task-tracking`, but doesn't need it:** the G2 commit is the signal that change waits for. Its sub-issues tick when the build is published, all at once, not group by group as the build goes.
- **Needs nycnoise's `add-build-workflow`** on the fork's `main`, or on the test branch, before an issue reaches G2.
- **Needs `main` protected against force-push and deletion** before the live check (Nate's decisions, 2 and 9 November 2026). Its ruleset targets no branch today. Nate keeps pushing to `main`, so blocking direct pushes, including the sandbox's, waits for the Intentable GitHub App.

## Capabilities

### New Capabilities

- `proposal-confirmation`: how Nate confirms a proposal from the issue (gate G2), how the bridge records it on the draft branch, and where the issue goes next.
- `change-builds`: how the bridge starts a build run for a confirmed proposal, puts its work on the draft branch, opens the pull request and tells the issue.

### Modified Capabilities

- `label-protocol`: the moves `spec-review` → `building` and `spec-review` → `needs-design` are allowed, made only by G2; a run's result still can't make them.
- `issue-intake`:
  - a build run targets the change's draft branch and carries `change_name`;
  - only the owner's G2 starts a build;
  - catch-up takes missed approvals, finishes a G2 left partway and starts a missing build.
- `run-status`:
  - a `build` run's result is applied as `change-builds` says, and the workflow result file gains the build's fields;
  - a build that can't start keeps its attempt, and isn't retried by a redelivery.
- `sandbox-limits`: build runs' sandboxes get their own lifetime setting, which the never-extended rule also uses.
- `proposal-drafts`: besides creating draft branches, the bridge fast-forwards one for G2 and a build, and still never force-updates or deletes a reference.

## Impact

- **Code:**
  - `bridge/src/bridge.ts`: the `/approve` comment, G2, starting builds, catch-up and the retry;
  - `bridge/src/approval.ts` (new): checking the approver and the issue, and recording G2;
  - `bridge/src/builds.ts` (new): checking a build result and the run branch, cleaning the summary, fast-forwarding and opening the pull request;
  - `bridge/src/github.ts`: an empty commit, a fast-forward-only ref update, comparing commits, a commit's files and creating a pull request;
  - `bridge/src/store.ts`: the `build` workflow, G2 records with the build's outcome, and build attempts;
  - `bridge/src/labels.ts`: the G2 moves, apart from run results;
  - `bridge/src/workflow.ts`: a run target other than the default branch;
  - `bridge/src/status.ts`: the build result;
  - `bridge/src/sandboxes.ts`, `config.ts`, `main.ts`: the build lifetime, `OWNER_LOGIN` and the wiring;
  - `deploy/spark/retry-build.ts` and `deploy/spark/republish-build.ts`: the two commands for Nate. `retry-spec.ts` and the test kit's harness pass the owner;
  - tests beside each.
- **Settings:** `OWNER_LOGIN`, `SANDBOX_BUILD_LIFETIME_MINUTES` (optional), and Pull requests: Read and write on the bridge's token.
- **Docs:** `bridge/README.md`, `deploy/spark/README.md`, `docs/dictionary.md` and `docs/plan.md`.
