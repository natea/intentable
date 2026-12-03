## Context

After `add-spec-runs`, a spec run's draft sits on `change/<name>`, the run is recorded with its target commit and change, and the issue stays in `spec-review`. G2 exists only as a convention in nycnoise's `AGENTS.md`: an empty commit, "Confirm proposal <name> (G2)", pushed by hand. `labels.ts` has no move out of `spec-review` except the spec run's send-back, and `moveState` doesn't care who asks for a move. Every run targets the default branch, or the test branch in `FABRO_WORKFLOW_REF`, and the same branch supplies the workflow's files.

The bridge posts and pushes with Nate's fine-grained token, `intentable-bridge`, which has Contents and Issues write. Fabro's vault holds a separate token, `fabro-newenglandmusic`, with Contents and Pull requests write. Fabro uses it in the sandbox to clone and, when a workflow sets `[run.run_branch] push = true`, to push the run branch `fabro/run/<run-id>`. Fabro adds a checkpoint commit to that branch after each node that changed files, `fabro(<run-id>): <node> (<status>)`, and pushes after each checkpoint and before it finishes. Fabro can also open a pull request itself, but only with a GitHub App, which isn't set up yet.

Nate plans an Intentable GitHub App, so the bridge posts and opens pull requests as its own bot user, and a GitHub sign-in to Fabro for Alex and Sam (9 November 2026). Both are separate, later changes. This one must work with today's token and move over unchanged.

## Goals / Non-Goals

**Goals:**
- G2 that only Nate's GitHub account can give, from the issue, with nothing for him to run.
- The build's commits reach `change/<name>` only after the bridge has checked them, and never by rewriting a branch.
- A crash leaves either something catch-up resumes, or a log line saying what Nate should do. Never a second G2 commit, build or pull request.

**Non-Goals:**
- Checking the quality of the build. That is Nate's G4, on the pull request.
- Building an issue that needs design: G2 records it and stops at `needs-design`.
- Using Fabro's own pull requests in this change.

## Decisions

**`/approve` as G2** (Nate's decision, 9 November 2026). The webhook already sends comments, signed, with the author's login and account ID, so the check costs nothing new. Alternatives:
- A label Nate adds: needs a timeline lookup to see who added it, and is easy to add by mistake.
- The G2 commit as the trigger: Nate would need a git client. The bridge also can't tell who pushed it, because Fabro's vault token can push too (`add-issue-task-tracking`'s design says nothing about building may rest on it).

The owner is a new setting, `OWNER_LOGIN`, separate from the intake list, so G2 never follows from someone being on the list. It is pinned to the first account ID seen under it, in the same `intake_accounts` table, so one login has one pinned account. The comment must have `/approve` as its first line and no marker. The marker matters while the bridge posts as Nate: a run's message that begins with `/approve` would otherwise come from Nate's account. With the GitHub App, the author check alone is enough, but the marker check stays.

`/approve` is routed before the reply path, both on the webhook and in catch-up. So an owner's `/approve` on an issue in `needs-info` gets the plain refusal, and is never taken as a clarify reply.

**Checks before G2.** These all come from GitHub or the store as they are now, never from the webhook's copy of the issue:
- the issue is in `spec-review`;
- no run is unfinished. This is checked before the draft, so a spec run still writing gets the "run going" reply;
- `store.publishedChange(issue)` names a draft;
- `change/<name>` exists.

A refusal posts a plain reason, which only Nate will see, since only his comments get this far.

**Recording G2: an empty commit, fast-forward only.**
1. The bridge first checks the branch's own commits, `compare/<draft's target_sha>...change/<name>`, paging. If one has exactly the first line `Confirm proposal <name> (G2)`, the bridge uses it. This is the same rule `add-issue-task-tracking` reads.
2. Otherwise it creates a commit through the Git Data API, with the head's tree and the head as its only parent, and the comment's link in the body.
3. It moves the ref with `PATCH /git/refs/heads/change/<name>` and `force: false`. GitHub refuses that unless it is a fast-forward, so a push in between fails safely and Nate approves again.

The `proposal-drafts` requirement on references is modified to say so: the bridge creates draft branches, and fast-forwards one only for G2 and a build.

**Order of steps, and what a crash leaves.**
1. Claim the comment (`handled_comments`), so a redelivery or catch-up doesn't repeat it.
2. Check, and record G2 on the branch.
3. Store G2 in a new `approvals` row: issue, change, comment ID, G2 commit, time.
4. Move the issue.
5. Claim the build attempt (`build_attempts`), then start the run.

What each crash leaves:
- **After step 3:** catch-up finds the issue in `spec-review` with a G2 recorded, and carries on from step 4.
- **After step 4:** catch-up finds `building` with G2 and no attempt, and starts the build.
- **After step 1 or 2 but before step 3:** the comment is claimed but nothing is recorded. Catch-up logs that Nate should approve again. A second `/approve` reuses a G2 commit already pushed. A failure in step 2 gets the same advice as a reply.

**G2 moves apart from run moves.** `moveState` gains who asks: a run, or G2. Runs keep today's table. G2 has its own: `spec-review` → `building` or `needs-design`. So a run result that names `building` is still refused, as the existing scenario says. The alternative, adding the moves to the shared table, would let any agent build without Nate.

**`needs-design` from the label or the sketches.** `publishDraft` only logs a failure to add `needs-design`. So G2 also checks the draft branch for `openspec/changes/<name>/sketches/`, and routes to `needs-design` if either is there. If the pick step is dropped later, G2's move table loses `needs-design`, and this check goes with it.

**The build run's target is the draft branch.** `RunStarter.create` takes an optional target. The workflow's files still come from the default branch or the test branch. The run targets `change/<name>` at the G2 commit, or at the branch's head for a retry. That is what Fabro clones, so the agent starts from the confirmed proposal, and the run branch grows from it. The target is recorded as the run's `target_sha`, which the publish check uses. The inputs gain `change_name`, so the workflow needn't guess which change folder to apply.

**How the work reaches `change/<name>`: Fabro's run branch, then a checked fast-forward.** The `build` workflow sets `[run.run_branch] push = true` and leaves `[run.pull_request]` off. When the run succeeds, the bridge:
1. compares `target_sha...fabro/run/<run-id>`: it must be `ahead`, with nothing behind and at least one commit;
2. reads each commit after the G2 commit (`GET /commits/<sha>`, every page of files). It refuses if any file, or a rename's `previous_filename`, is under `.github/` or `.fabro/`, or is `bin/publish-spek-page`; if any message has a closing keyword followed by an issue reference, in any of the forms GitHub accepts (any case, a colon after the keyword, `#N`, `owner/repo#N`, an issue address, several references after one keyword); or if GitHub can't list a commit's files in full.
   - The check is per commit, not the net diff, so a change and its revert are both caught. The compare API lists only 300 files, without paging.
   - It starts from the G2 commit, not the run's target. So on a retry from a later head, the commits pushed after G2 are checked too.
   - Commit messages matter as much as the summary: G3 keeps the per-group commits, and a "Fixes #3" in one would close #3 when G4 merges.
3. updates `change/<name>` to the run branch's head with `force: false`;
4. stores that head in the issue's `approvals` row;
5. leaves the run branch in place.

A build run's row never gets `change` set. `publishedChange` reads spec runs only, so `add-issue-task-tracking`'s compare base stays the draft's target, not the G2 commit.

Alternatives:
- Committing from Fabro's record of the run's files, like drafts: a build changes and deletes files, which the draft path refuses on purpose, and the group-by-group commits G3 asks for would be lost.
- Having the sandbox push `change/<name>` itself: the work would land before anything checked it.
- Fabro's pull request: it would come from `fabro/run/<run-id>`, but the change's Spek page and sub-issues follow `change/<name>`. That is the author's reason, and the GitHub App change may revisit it.

**What the path check does and doesn't stop.** Neither token has the Workflows permission, so GitHub already refuses a push that changes `.github/workflows/`. The check refuses the same before the fast-forward, and adds `.fabro/` and the Spek script. That script runs from the pushed commit with a write token on every push to `change/**` that touches `openspec/**`, and a build's ticked `tasks.md` does.

The check doesn't make the rest safe:
- the fork's `django.yml` runs the pull request's own code on `pull_request`;
- the agent's code can call any script the Spek job calls besides that one.

So agent-written code can run in Actions with the repository's token. That is no more than the sandbox's vault token already allows the agent. It is why `main` must be protected before the live check (below).

**The pull request is the bridge's.** `POST /pulls` from `change/<name>` to the default branch:
- titled with the issue's title;
- its body holds the build's `.intentable/pull-request.md`, cut to a safe length, "Issue #N" without a closing keyword (closing belongs to G4), the proposal page and the run.

The summary was written by an agent from intake users' text, and the pull request is posted as Nate. So the bridge makes these inert before posting:
- closing keywords (close, fix, resolve and their forms) followed by `#N`, `owner/repo#N` or an issue address;
- `@` mentions;
- `<!--`.

This is the same kind of cleaning as `safeText`, kept to Markdown so the summary still reads.

A 422 for an existing pull request is resolved by listing open pull requests from that head, then recording and linking that one. The pull request's number goes in the issue's `approvals` row. The bridge's token gains Pull requests: Read and write. With the GitHub App, the app holds that instead.

**Errors before and after the branch moves**, as for drafts. Before the fast-forward, any refusal or failure changes nothing and posts "the agent's work couldn't be published". After it, the work is on the branch:
- a failed pull request posts that the work is on `change/<name>` but the pull request couldn't be opened, and `republish-build.ts` can open it later;
- a failed final comment is only logged.

`republish-build.ts` skips the fast-forward when the branch already holds the run's head, so a push Nate made after the first publish doesn't block it.

**Retry follows the branch** (author's decision). `retry-build.ts` targets `change/<name>`'s head, as long as that holds the G2 commit and no build's work is on it. That keeps "the draft branch moved" from looping. If Nate pushes a fix after G2 and the build is refused, his retry builds from his fix: the retry is his own act. The sandbox's vault token can push the branch too, so whatever is on it after G2 is checked like the build's own commits (above). A retry builds whatever the branch holds at that moment, which Nate should know when he retries. Once a build's recorded head is on the branch, retry refuses and points to `republish-build.ts`, since a new build from the G2 commit could never fast-forward past it.

**The build result.** It keeps the shared shape: `labels` empty, `state` null, `message`. It adds `change`, which must equal the G2's change, and `outcome`. A state or labels make it unusable, so a build can't move its own issue. The summary is a separate artifact, like the spec run's `review.md`, so a long text can't break the JSON.

**Outcome, not test results, because of rule G3.** G3 says never to commit on red, and to stop and report instead. So the agent never pushes a failing group. Its outcome is:
- `complete`: every task group and the refactoring pass are committed, each green;
- `stopped`: it reached a group it couldn't make pass, committed nothing for it, and stopped.

A stopped build is never published (Nate's decision, 9 November 2026): the bridge posts its message and leaves the draft branch alone, before any of the other checks. Its green groups stay on `fabro/run/<run-id>` for Nate to look at. A retry starts again from the draft branch, not from where the stopped build got to.

**Build sandboxes' lifetime.** `SandboxLimiter` already reads each sandbox's run ID from its label, and runs are recorded before they start. It looks the run up in the store, and a `build` run gets `SANDBOX_BUILD_LIFETIME_MINUTES` (default 360) instead of the lifetime. The same value is used in the never-extended comparison, so the next check doesn't lower a build's 360-minute deadline back to 180. A build Nate starts by hand isn't in the store and gets the ordinary lifetime.

**Claude subscription** (Nate's decision, 9 November 2026). Nothing in the bridge chooses it: nycnoise's `daytona` environment passes `CLAUDE_CODE_OAUTH_TOKEN` and blanks `ANTHROPIC_API_KEY`. The README and `docs/plan.md` record the decision, and the README its risk (below).

**Questions during a build.** A build agent can stop on a human gate. The question relay already posts it to the issue and takes the reply from an intake user, so Sam could answer one about his own feature. The bridge doesn't change, but a slow answer costs the build. While the agent waits, the sandbox is idle, so Daytona stops it after 30 minutes and deletes it 60 minutes later. A reply after about 90 minutes then finds no workspace, and work not yet pushed is lost. The run fails and is reported. The README says so.

**The contract with nycnoise's `add-build-workflow`:**
- **Inputs:** the five issue inputs and `change_name`.
- **Target:** `change/<name>`.
- **Branches and pull requests:** `run_branch.push = true` and `pull_request.enabled = false`.
- **Commits:**
  - one per task group, with its boxes ticked in `tasks.md`, never on red (G3), and no changes under `.github/` or `.fabro/`, or to `bin/publish-spek-page`;
  - then a refactoring pass as its own commit, before the result. The workflow carries its own copy of intentable's refactoring rules, since the fork has no `_workflows/`;
  - no merge commits (the bridge doesn't check this; a merge from `main` would bring in commits the path check then refuses), and no closing keywords in commit messages.
- **Tests:** run in the sandbox, including Postgres.
- **Last step:** writes `.intentable/result.json` (`outcome`, `change`, `message`) and `.intentable/pull-request.md`, both collected as artifacts.
- **Self-contained:** only `.fabro/workflows/build/` comes from the workflow's branch. The rest of the checkout is the draft branch, cut from `main` when the spec ran. For #14 that predates `add-build-workflow`, so the workflow brings its own scripts and setup.

**Author's decisions** (not Nate's; each can change at G2):
- `/approve` matched in any case, on the first line only;
- one build attempt per G2, a failed start included;
- the run targets the G2 commit, and a retry targets the branch's head;
- the 360-minute build lifetime;
- the protected paths: `.github/`, `.fabro/` and `bin/publish-spek-page`, and no closing keywords in commit messages;
- `needs-design` taken from the sketches as well as the label;
- leaving intake users able to answer a build's questions;
- Fabro's own pull requests left off.

## Risks / Trade-offs

- **[Checkpoint commits]** Fabro adds `fabro(<run-id>): …` commits, with trailers, for any node that left changes. They reach `change/<name>` and the pull request. → The agent commits each group before its node ends, so most checkpoints have nothing to add. The live check records what actually appears. Rule G7 (trailers) isn't adopted yet. If the noise matters, Nate can choose at G4 how to merge. Squashing would hide them, but it would also lose the per-group commits G3 asks for, and G5 warns against squashing stacked branches.
- **[Sub-issues tick all at once]** With `add-issue-task-tracking`, ticks follow pushes to `change/<name>`. During a build only `fabro/run/<run-id>` gets pushes, so reporters see no progress until the build is published, then every tick at once. → Accepted for now. Fast-forwarding after each group would publish unchecked work. Following the run branch is for the task-tracking change to decide.
- **[Subscription usage limits]** A long build can hit the subscription's usage window, fail, and use its attempt. → It is reported as a failed run. Nate retries with `retry-build.ts` once the window resets. If it happens often, the build workflow can switch its environment to an API key without a bridge change.
- **[A build longer than its lifetime]** Daytona destroys the sandbox at 360 minutes, mid-run. → It is reported as a failed run. The setting can go up to 1440 minutes.
- **[The sandbox can push `main`]** The sandbox's token acts as Nate, so no ruleset can stop it pushing `main` without also stopping Nate, who still pushes and merges there. Render deploys `main`, and agent code can also run in Actions (above). → For now, `main` is protected against force-push and deletion only. The fork's ruleset targets nothing today, so pointing it at `main` is checked before the live check (task 8.3). Nate watches the live check, and the bridge never pushes `main`. A rule blocking direct pushes, with only Nate allowed past it, waits for the Intentable GitHub App, which gives Fabro an identity of its own (Nate's decision, 9 November 2026).
- **[Nate's identity, for now]** Until the GitHub App, G2 commits, pull requests and comments all show as natea. → The G2 commit's body links the comment that gave it, and the marker check keeps the bridge's own comments out.
- **[A G2 that names a revised proposal]** `/approve` confirms the branch's head at that moment, even if a revision landed seconds before. → The G2 commit names the comment. Revising drafts is out of scope. Only Nate and the sandbox's vault token can push to the branch, and publishing checks every commit after G2.
- **[Only the latest comment is caught up]** Catch-up takes an `/approve` only when it is the issue's latest comment, the same rule clarify replies follow. An `/approve` followed by another comment while the bridge was down is missed. → Nate approves again. That is cheap, and it is visible: the issue stays in `spec-review`.
- **[The test window]** While `FABRO_WORKFLOW_REF` points at `change/add-build-workflow`, every run reads its workflow there. A spec run in that window cuts its draft from it, and that draft's pull request later carries the test branch's commits. → Task 8.3 checks no other issue is near `spec-review` before deploying, and the window stays short.
- **[A lost database]** G2s and build attempts live in `bridge.db`. → As for spec attempts, a move off the Spark must carry it over. Without it, catch-up starts nothing for `building` issues, because it needs a G2 record, so the loss fails safe.

## Migration Plan

1. Nate gives `intentable-bridge` Pull requests: Read and write, and adds `OWNER_LOGIN=natea` to `~/.intentable/bridge.env`.
2. nycnoise's `add-build-workflow` is pushed as `change/add-build-workflow`. Before deploying:
   - the fork's `main` must be protected, checked live;
   - the test branch must carry `main`'s other workflows;
   - no other issue may be about to reach `spec-review`.

   Then deploy the bridge with `FABRO_WORKFLOW_REF=change/add-build-workflow`.
3. Live check on issue #14: Nate comments `/approve`. Check:
   - the G2 commit;
   - the move to `building`;
   - the run's target;
   - the run branch's commits;
   - the fast-forward;
   - the pull request;
   - the comment;
   - the sandbox's 360-minute deadline.
4. Remove the test setting once `add-build-workflow` is on the fork's `main`.

Rollback: to pause builds without stopping the bridge, Nate removes the `build` workflow from the branch the bridge reads, so starts fail and are reported. Nothing this change writes needs undoing: commits only add, and a pull request can be closed.
