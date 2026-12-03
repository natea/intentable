# intentable bridge

The bridge connects GitHub issues on natea/newenglandmusic to Fabro runs:
- a new issue from someone on the intake list gets `state:triage`, and starts the repo's `triage` workflow;
- their reply on an issue waiting for information starts `clarify`;
- questions a run waits on are posted to the issue, and replies become the answers;
- run results move the issue's labels and state, and the bridge comments on what happened;
- the owner's `/approve` on a published proposal is gate G2, which the bridge records on the draft branch;
- each issue is assigned to whoever holds it: the person who opened it while a question waits on them, and Nate otherwise.

Words used here are defined in [docs/dictionary.md](../docs/dictionary.md); the changes that built it are archived under `openspec/changes/archive/`. It runs on the DGX Spark: see [deploy/spark/README.md](../deploy/spark/README.md).

## Who can trigger it

Only the people on the intake list: Alex, Sam and Nate. Anyone else can open issues and comment, but the bridge ignores them, so strangers on the public repository can't start runs. GitHub only assigns a personal repository's issues to people with write access, so Alex and Sam need it to be assigned an issue when a question waits on them (Nate's decision, 3 November 2026). Until one accepts the invitation, an issue that would be theirs stays with Nate. Write access doesn't change who can start a run; that is still the list.

With write access they can also, by hand:
- change labels, which the bridge reads as an issue's state: removing `state:parked` means the next restart triages the issue, and setting `state:spec-review` starts a spec run;
- push any branch, which runs that branch's copy of any workflow triggered by a push;
- push a G2 commit, which creates sub-issues, though G2 stays Nate's by agreement;
- edit other people's comments, so `author: natea` in a run's issue thread no longer proves Nate wrote the words;
- push or merge to `main`, which deploys production, unless a rule on `main` stops them. The ruleset blocks only force-pushes and deletion; whether `main` also requires a pull request is open for Nate (`add-issue-assignment`).

The repository belongs to a personal account, where GitHub's "triage" role doesn't exist, which is why the list lives here and not in GitHub's permissions.

## Settings

The bridge reads `~/.intentable/bridge.env` when it exists, and otherwise its environment, as Render or Railway would give it. The file must be private (`chmod 600`); the bridge refuses to start if its group or others can read it.

```
GITHUB_WEBHOOK_SECRET=<a long random string; the same one goes in GitHub's webhook settings>
GITHUB_TOKEN=<a fine-grained token, see below>
INTAKE_USERS=alex,sam,natea
# the owner, whose /approve on an issue is gate G2; needn't be on the intake list
OWNER_LOGIN=natea
DAYTONA_API_KEY=<the bridge's own Daytona key, see below>
# Fabro's dev token: FABRO_DEV_TOKEN=<token>, or a file holding it (default ~/.fabro/dev-token)
FABRO_DEV_TOKEN_FILE=~/.intentable/fabro.env
# where Nate opens Fabro's web UI; every run link starts with it
RUN_LINK_BASE=https://spark.example.ts.net:8444
# optional:
# ISSUE_OWNER=natea   who holds an issue while the agent works on it or it waits on Nate
# FABRO_WORKFLOW_REF=<branch>   only for testing a workflow before it reaches main
# FABRO_SERVER=http://127.0.0.1:32276
# PORT=8790
# SANDBOX_IDLE_MINUTES=30  SANDBOX_DELETE_MINUTES=60  SANDBOX_LIFETIME_MINUTES=180
# SANDBOX_BUILD_LIFETIME_MINUTES=360   the lifetime of a build run's sandbox
```

Make a webhook secret with `openssl rand -hex 32`.

The GitHub token is the fine-grained token `intentable-bridge`, for natea/newenglandmusic only, with these repository permissions:

| Permission | Access | What the bridge does with it |
|---|---|---|
| Contents | Read and write | reads the workflows; creates `change/<name>` draft branches for proposals (`add-spec-runs`), and fast-forwards them for G2 and a build (`add-build-runs`) |
| Issues | Read and write | comments, labels and assignees; creates, edits, closes and attaches sub-issues |
| Pull requests | Read and write | opens a build's pull request, and finds one already open (`add-build-runs`) |
| Metadata | Read-only | required by GitHub, added automatically |

It is separate from the token in Fabro's vault, `fabro-newenglandmusic`, which the sandboxes use. The bridge's code creates new `change/` branches and moves an existing one only by fast-forward, for G2 and a build; it never force-updates or deletes a branch. Neither token has the Workflows permission, so GitHub refuses a push that changes `.github/workflows/`. Changing a fine-grained token's permissions keeps its value, so `GITHUB_TOKEN` doesn't change.

The Daytona key is the bridge's own, in your organization, with the scopes `write:sandboxes` and `delete:sandboxes` only. It is separate from the key in Fabro's vault.

Usernames on the list are matched without regard to case. The first time the bridge sees a listed user, it records their GitHub account ID, and from then on only that account counts, so a renamed or reclaimed username can't take their place. The IDs are in `~/.intentable/bridge.db`.

## Start it

On the Spark it runs as a systemd user service, `bridge.service`, installed by `deploy/spark/setup.sh` and started at cutover. To run it by hand somewhere else:

```bash
cd bridge && bun start
```

On start it creates any missing labels, catches up on issues and replies it missed while it was down and starts any run it created but never saw started, then listens on `127.0.0.1:8790`. It checks its runs every 10 seconds, repeats its catch-up every 5 minutes, and its Fabro server's Daytona sandboxes every two minutes. It answers only `POST /webhook` and `GET /health`.

## Its public address

GitHub needs an HTTPS address to send webhooks to. On the Spark, Tailscale Funnel sends port 8443 to the bridge, so the webhook's payload URL is `https://spark.example.ts.net:8443/webhook`. `deploy/spark/cutover.sh` turns the route on. GitHub doesn't retry deliveries it couldn't make, such as one that got no answer within its 10 seconds, but catch-up picks them up: on start, and every 5 minutes while the bridge runs. A repeat leaves an issue or comment less than 2 minutes old to its webhook, skips the task sync and the holders, and logs each "to try again" line once.

## The webhook

In natea/newenglandmusic: Settings → Webhooks.
- Payload URL: the address above
- Content type: `application/json`
- Secret: the `GITHUB_WEBHOOK_SECRET` value
- Events: "Let me select individual events", then **Issues**, **Issue comments**, **Pushes**, **Pull requests** and **Deployment statuses** only

GitHub sends a `ping` first; the bridge accepts and ignores it.

## After the pull request

When a build's pull request opens, the issue moves from `building` to `awaiting-merge`. When the pull request's preview reports a successful deployment (a GitHub deployment in the environment `preview-pr-<number>`, or `PREVIEW_ENVIRONMENT` with `{pr}` for the number), the issue moves to `preview-ready` and gets "The preview of this change is ready to check before it's merged: <address>", with a link to each page the build named in its result's `preview` and what to look at there. A pull request with no preview goes on from `awaiting-merge`. When that pull request is merged, from either state, it moves to `merged` and the bridge records the merge commit. When Render reports a deploy of `main` as succeeded (a GitHub deployment in the environment "main - newenglandmusic", or `DEPLOY_ENVIRONMENT`) and the deployed commit holds the merge, the issue moves to `deployed`, gets "This change is live on the site: <address>", and is closed. A pull request closed without merging isn't a fault, since the change may be waiting on a preview: the issue stays where it is, with no comment, and a pull request opened or reopened from the draft branch is the one followed. The `pull_request` and `deployment_status` webhooks drive this, and catch-up does too, so a missed delivery is picked up within 5 minutes; it also takes an issue already past its pull request, such as one left in `building`, as far as it has got.

## The board

With `BOARD_PROJECT` and `BOARD_TOKEN` set (natea's project 6, "Kanban board", and a classic token with only the `project` scope, used for the project alone), every move the bridge makes sets the issue's "State" field on that project, adding the issue to it first, and catch-up sets State for every open issue with a state label. The labels are the truth: a card moved by hand changes no label, and the next catch-up puts it back. A failure only logs. `deploy/spark/check-board.ts <number>` checks the project: linked to the repository, a State field with every state, and a board view with its columns by State. It never creates a project or changes the field.

## What the workflows must do

The bridge starts the `triage` and `clarify` workflows in natea/newenglandmusic's `.fabro/workflows/`, from the default branch (or `FABRO_WORKFLOW_REF`), through Fabro's API: it reads the workflow's folder, registers it, and creates a run in the `daytona` environment targeting the default branch, or the `FABRO_WORKFLOW_REF` branch when that is set, so a test branch's workflows run against its own code. A workflow it starts must:
- declare the inputs `issue_number`, `issue_title`, `issue_body`, `issue_author` and `issue_thread` (every comment so far as JSON, `[{author, body}]`), all passed as text;
- keep every file it refers to inside its own folder, and use no child workflows;
- set `on_failure="exit"` on the graph, or a failed step ends the run as a success;
- never put an issue input in a command step's `script`: Fabro substitutes inputs into scripts, and issue text there would run as shell in the sandbox;
- ask only yes-or-no, confirmation, multiple-choice or free-text questions;
- in its last step, write `.intentable/result.json`, list it in `[run.artifacts] include`, and keep `.intentable/` in `.gitignore`:

```json
{ "labels": ["type:feature", "clarity:2"], "state": "needs-info", "message": "Which page should this appear on?" }
```

`labels` are issue labels (each replaces any label of its group), `state` is a state name such as `needs-info` or `spec-review`, and `message` is posted to the issue. For now the bridge allows only the moves triage, clarify and spec make; moves through Nate's gates come later.

## Progress on the issue

A draft's `proposal.md`, `design.md` and `tasks.md` each start with a link line back to its issue.

Once a draft's own commits include "Confirm proposal <name> (G2)", the bridge creates one sub-issue per task group under the draft's issue. On each push to `change/<name>`, and when it starts, it makes them match `tasks.md`: titles, checkboxes, closed when a group's tasks are all done, reopened if one is unticked, and closed as not planned if a group is removed. It writes only what differs.

`tasks.md` is the source of truth, so a box ticked on a sub-issue is overwritten, and ticks show only when they are pushed. Sub-issues carry the bridge marker and are recorded in the store, so they never start a run, and a reply on one starts nothing.

If a sync fails, the delivery is forgotten, so it can be redelivered from GitHub's webhook settings; otherwise the next push or restart picks it up.

## Who an issue is assigned to

The Assignees box says whose turn an issue is. The issue owner, `ISSUE_OWNER` (default `natea`), holds it from triage on: when a triage or clarify run starts, including one resumed after a restart, when a result moves it to `spec-review`, when a draft is published, and when Fabro accepts an answer from the issue. It also gets the issue back whenever the agent can't go on: a run that can't start, stops or leaves no usable result, a draft that can't be published, a suggested step that is refused, an answer Fabro won't take or whose question has gone, and a question only Nate can answer in Fabro.

The submitter, the person who opened the issue, holds it while it needs their answer: when a result's `needs-info` is applied, even if the issue was already in `needs-info`, and when a run posts a question to the issue. They are assigned before the question is posted, so the notification of being assigned arrives with it. A reply that doesn't fit the question, or a poll that finds the question already posted, changes nothing.

The bridge assigns only when the holder changes, so an assignment made by hand stays until the next change. It adds the new holder first and removes the old one only if GitHub's answer lists the new one; GitHub leaves out anyone it can't assign, such as someone who hasn't accepted the invitation, and the issue then stays with its old holder and the log says so. Anyone else assigned is left alone. Changes for one issue run one at a time. A failure is only logged and never stops a run, a move or a comment; only catch-up tries again.

When the bridge starts, after its other catch-up, it gives each open issue in `triage`, `needs-info` or `spec-review` with nobody assigned its holder: the submitter if a question from an unfinished run waits on it, or if it is in `needs-info` with no run going, and the issue owner otherwise. Pull requests, sub-issues and issues in other states are left alone, so a parked issue keeps nobody. Sub-issues are never assigned, and who holds an issue from `building` on comes with that stage.

## The spec stage

When a result moves an issue to `spec-review`, the bridge starts the `spec` workflow for it, once each time the issue gets there: the attempt is recorded before the run starts, so a start that fails still uses it. Catch-up starts one for an issue in `spec-review` with no attempt recorded, and logs any attempt that has no run.

A `spec` run leaves in its last stage's artifacts `.intentable/result.json`, with `change`, `labels`, `message`, `reviewed` (`passed` or `not-passed`) and `files`, and the review summary in `.intentable/review.md`. The change's files themselves come from Fabro's record of what the run changed, which outlasts the sandbox. The bridge checks the name, the paths and the file list, and that neither `change/<name>` nor `openspec/changes/<name>/` exists yet. It then creates the branch `change/<name>` on the fork, from the commit the run read, with one commit, "Draft proposal <name>", whose body is the review summary. That push builds the change's Spek page. It labels the issue (`needs-design` at most), waits until the page and any thumbnails are live, usually about two minutes and at most 10, and then posts the run's message with a line linking straight to the change, `https://natea.github.io/newenglandmusic/changes/<name>/#/changes/<name>`, the branch and the run. If the draft has sketches, the comment shows them as linked thumbnails, with each option's rationale and risk, and asks the person to reply with a letter; nothing acts on the reply yet. The issue stays in `spec-review`. The bridge creates new `change/` branches, and moves an existing one only by fast-forward, to record G2; it never force-pushes or deletes one.

A `spec` run can instead send the issue back: `state` `needs-info`, one `clarity:` label from 1 to 3, and one question. The bridge moves the issue back to `needs-info`, commits nothing, and clears the attempt, so the issue gets a new spec run when it next reaches `spec-review`.

If the draft is refused, or reading the run's artifacts or files or writing the branch fails before the branch exists, the issue gets "The agent's draft couldn't be published. Nate will look at it." and no labels change. After the branch exists, a failed label is only logged, and a refused comment is tried again on each poll for a day.

Two commands for Nate, run on the Spark:
- `bun ~/intentable/deploy/spark/republish-draft.ts <run-id>` publishes a succeeded spec run's draft again, without a new run: for when only the publishing failed, such as GitHub refusing the write. It reports here, not on the issue; the running bridge posts the comment.
- `bun ~/intentable/deploy/spark/retry-spec.ts <issue>` clears the issue's attempt and starts a new spec run, which the running bridge watches: for when the run itself failed. It refuses an issue that isn't in `spec-review`, has a run going, or already has a published draft.

A spec run can take a few hours. While it runs, a reply on the issue starts nothing.

**Deployment order:** without `FABRO_WORKFLOW_REF`, the bridge reads `spec` from the fork's default branch, so nycnoise's `add-spec-workflow` must be on the fork's `main` first. Otherwise each issue reaching `spec-review` uses its attempt on a start failure.

## G2: confirming a proposal

The owner (`OWNER_LOGIN`, pinned to the first GitHub account seen under that login) confirms a published proposal by commenting `/approve` on its issue: the first line of the comment, in any case. Text after the first line is fine. The owner needn't be on the intake list. Anyone else's `/approve` is ignored without a reply, and an intake user's is only a reply as usual.

The bridge then checks, from GitHub and its database as they are now, that the issue is in `spec-review`, has no run going, and has a published draft whose branch still exists. If any check fails, it says why on the issue and changes nothing. Otherwise it:
1. records G2 on the draft branch: the empty commit "Confirm proposal <name> (G2)", whose body links the comment, added by fast-forward only. If the branch's own commits already include that commit, pushed by hand or by an earlier `/approve`, it is reused;
2. remembers the G2;
3. moves the issue to `building` when a design is already picked; otherwise to `needs-design` if it has that label or its draft has sketches, and otherwise to `building`; and says so on the issue.

If the branch moves while G2 is being recorded, the fast-forward is refused and Nate is asked to read it again and approve again. Each `/approve` is handled once; a redelivery does nothing.

A comment carrying the bridge marker is never an approval. That matters while the bridge posts as Nate: a run's message that began with `/approve` would otherwise come from his account. Once the planned Intentable GitHub App posts as its own bot user, the owner check alone rules that out, and the marker check stays as a second guard.

## Feedback and picks

While a draft waits on people, in `spec-review` before G2 or in `needs-design` before a pick, every comment from an intake user that isn't `/approve` is a pick or feedback:

- **A pick** is a comment that is only the letter of a sketch the latest draft comment offered, such as `c` or `C.`. Before G2 it is recorded and building waits for `/approve`; after G2 it moves the issue to `building` (the only move a pick makes) and starts the build. A later pick replaces it, and a committed revision clears it.
- **Feedback** is anything else, "C, but play the video" included. It starts a revision run: the `spec` workflow on `change/<name>` at its head, with `change_name`, `feedback` (the comments it answers, as JSON `[{author, body}]`) and `revision_scope` (`proposal` before G2, `sketches` after it) besides the five issue inputs.

One revision runs at a time. Feedback written meanwhile, or while a revision's comment waits for its pages, is kept and answered together by the next one; a pick in that time isn't recorded, and the issue is asked to pick again. Each step checks again that the draft still waits, so a revision that finishes after the issue moved on is told it came too late.

A usable revision, a result with `revision: true` for the published change with the draft's labels, is committed on top of the draft branch as one "Revise proposal <name>" commit, by fast-forward from the commit the run read. It is refused, with the reason on the issue and nothing written, when the branch moved meanwhile, a file was moved, or, after G2, anything but the sketches and the design's "Sketches" section changed. Its comment waits until each remaining sketch page serves the revision's own text, ignoring the policy tag the Spek job inserts, and links the thumbnails as `<x>.png?v=<commit>`. With one sketch left it asks "Reply with c to use this design, or say what else to change."

When a revision changes or removes a sketch or `sketches/options.json`, its commit also keeps the round it replaces: every sketch the draft offered, unchanged, as `sketches/round-<n>-<letter>.html`, with `round-<n>-options.json` and `round-<n>-feedback.md`, which quotes the comments that ended the round with their links. `<n>` counts up from 1 on each change. A run's changes to `round-*` files are left out of its commit, and kept rounds are never offered for picking. The revision's comment also waits for the kept round's thumbnails. Once it is posted, the bridge edits the comment that offered the round: its links and thumbnails point at the `round-<n>-` files, and its question becomes "**Round <n>, no longer open:** …", linking the revision's comment. An edit GitHub refuses is tried on each poll for a day.

When a revision run fails, its feedback stays answered. To try it again, Nate runs `bun ~/intentable/deploy/spark/retry-revision.ts <issue>` on the Spark: it puts that run's feedback back in the queue and starts a new revision, if the draft still waits and nothing is in progress.

When a revision isn't used because the draft branch moved while it ran, the bridge puts its feedback back in the queue and starts one new revision on the new head, saying "The draft changed while the agent worked, so the agent is revising the new draft." If that retry finds the branch moved too, the issue is asked to comment again.

Catch-up handles picks and feedback whose webhooks were missed: the comments after the latest draft comment, or for a draft published before this was recorded, after the bridge's latest comment linking the proposal page.

## The build stage

When G2 moves an issue to `building`, the bridge starts the `build` workflow for it, once for each G2: the attempt is recorded before the run starts, so a start that fails still uses it, and a redelivery of the `/approve` starts nothing. The workflow is read from the default branch, or from `FABRO_WORKFLOW_REF`, as for every run, but the run targets the change's draft branch at the G2 commit, or at the branch's head when the design was picked after G2, and carries `change_name` besides the five issue inputs, and `picked_design`, the picked sketch's letter, when a design was picked.

Catch-up takes an `/approve` that is an issue's latest comment and wasn't handled. In `spec-review` that is G2; in any other state it gets G2's refusal, never a clarify run. It finishes a G2 left in `spec-review`, starts a build for an issue in `building` with a G2 and no attempt, and logs what Nate can do about a build that stalled. An issue set to `building` by hand, with no G2, starts nothing.

`bun ~/intentable/deploy/spark/retry-build.ts <issue>` clears the attempt and starts a new build, which the running bridge watches. It targets the draft branch's head, so a fix Nate pushed after G2 is picked up, but that head must still hold the G2 commit. It refuses an issue that isn't in `building`, has no G2, has a run going, or whose build's work is already on the draft branch (it then points to `republish-build.ts`, or names the pull request).

**Publishing a build.** The `build` workflow pushes its work as the run branch `fabro/run/<run-id>` (`[run.run_branch] push = true`, with Fabro's own pull requests off) and leaves in its last stage `.intentable/result.json`, with `change`, `message` and `outcome` (`complete` or `stopped`), and the pull request summary in `.intentable/pull-request.md`. When the run succeeds:
- a `stopped` build is never published: the bridge posts its message and says it stopped before finishing;
- otherwise the bridge checks the run branch: it exists, only adds commits to the commit the run targeted, and every commit after the G2 commit has all its files listed, touches nothing under `.github/` or `.fabro/` nor `bin/publish-spek-page` (renames included), and has no closing keyword in its message;
- it fast-forwards `change/<name>` to the run branch, leaving the run branch in place;
- it opens a pull request from `change/<name>` to `main`, titled with the issue's title, whose body names the issue without closing it and holds the summary, with closing keywords' references written as plain words, `@` mentions as code, and `<!--` escaped;
- it posts the build's message with a link to the pull request. The issue stays in `building`.

Any refusal before the fast-forward changes nothing and posts "The agent's work couldn't be published. Nate will look at it.", naming the commit when one failed a check. If the pull request can't be opened after the fast-forward, the issue says the work is on the branch. `bun ~/intentable/deploy/spark/republish-build.ts <run-id>` publishes a succeeded build again, without a new run: it skips the fast-forward when the branch already holds the work.

These checks don't make the build's code safe to run: the fork's Actions run the pull request's code, and its Spek job runs scripts from the pushed branch. That is no more than the sandbox's own token already allows; the owner's G4 is the review.

**Questions during a build.** A build agent can stop on a question; it is posted to the issue like any other, and an intake user's reply answers it. While the agent waits, its sandbox is idle: Daytona stops it after 30 minutes and deletes it 60 minutes later. A reply after about 90 minutes finds no workspace, and work not yet pushed is lost. The run fails and is reported.

**Claude subscription.** Build runs use the Claude subscription token the `daytona` environment passes, not an API key (Nate's decision, 9 November 2026). A long build can hit the subscription's usage window and fail, using its attempt; it is reported as a failed run, and Nate retries once the window resets.

## Sandboxes

Fabro 0.400 creates Daytona sandboxes with no idle stop and leaves them running after a run. The bridge gives every sandbox of its own Fabro server three limits that Daytona enforces itself: stop after 30 idle minutes, delete 60 minutes after stopping, and destroy 180 minutes after the bridge first sees it, or 360 minutes for a build run it started (`SANDBOX_BUILD_LIFETIME_MINUTES`). A build started by hand isn't in the bridge's records and gets the 180 minutes. When a run it started succeeds, it deletes the run's sandbox; a failed run's sandbox stays until its limits end it, so Nate can look first. Sandboxes of other Fabro servers in your organization are left alone.

## Tests

```bash
cd bridge && bun test
```

The tests use local fakes for GitHub, Fabro and Daytona; none reaches the network.
