## Context

`BuildPublisher` (`bridge/src/builds.ts`) does three things:
- fast-forwards the draft branch to the build;
- opens the pull request, or finds the open one, and records its number with `store.setPullRequest` on the issue's `approvals` row;
- posts the build's message.

The issue stays in `building`. `labels.ts` lists eight states, `merged` among them, unused. `moveState(github, issue, to, by)` checks the move against the mover's table and swaps the labels. `ensureLabels` creates missing labels on start.

The repository's webhook sends `issues`, `issue_comment` and `push`. Render's GitHub integration creates a deployment in environment "main - newenglandmusic" for each deploy of `main`, with an `in_progress` status, then `success` and `environment_url` https://newenglandmusic.onrender.com. Deployment f6fc2f1 (#38's merge) succeeded at 17:33 on 11 November. `github-pages` deployments come from the Spek job.

`catch-missed-feedback`, built and awaiting G4, makes catch-up repeat every 5 minutes. This change relies on it, but doesn't need it: without it, catch-up runs on start only.

`natea` is a user account, so the project is a user project. GitHub's Projects API is GraphQL only. A fine-grained token reaches a user's projects through the account permission "Projects". GitHub sends `projects_v2_item` webhooks only for organisation projects.

## Goals / Non-Goals

**Goals:**
- an issue's state follows its pull request to the live site, without anyone touching labels;
- the issue closes, with a "live" comment, only when Render confirms the deploy;
- one board shows every issue by state.

**Non-Goals:**
- the preview and G4 in the issue;
- moving issues from the board;
- issues whose change wasn't built by the bridge.

## Decisions

**States and moves.**
- `STATES` gains `awaiting-merge` and `deployed`, in the loop's order: …, `building`, `awaiting-merge`, `preview-ready`, `merged`, `deployed`, `parked` (decision 6).
- A new mover, `delivery`, may move `building` → `awaiting-merge`, `awaiting-merge` → `preview-ready` or `merged`, `preview-ready` → `merged` and `merged` → `deployed`.
- A run's result can't make these moves, since `ALLOWED` doesn't list them.
- Catch-up chains moves one step at a time, so each step is checked.

**Awaiting merge.** In `BuildPublisher.publish`, after `setPullRequest`, `moveState(..., "awaiting-merge", "delivery")`. A failure is logged, like the comment's. Catch-up fixes it later.

**Merged.** `approvals` gains `merge_sha`. A new `Delivery` class in `delivery.ts` has `pullRequestClosed(number, merged, mergeSha)`:
1. It finds the issue whose `approvals.pull_request` is that number.
2. If merged, it records `merge_sha` and moves the issue to `merged`.
3. If not, it does nothing: the change may be waiting on a preview.

A `pull_request` `opened` or `reopened` from an issue's draft branch, `change/<name>` with an `approvals` row for that change, records that pull request with `setPullRequest`. So a pull request Nate opens again is the one followed. Catch-up does the same: when the recorded pull request is closed unmerged, it asks GitHub for an open pull request from the draft branch (`openPullRequestFrom`, which already exists).

`bridge.ts` routes `pull_request` `closed` to it. Catch-up reads the pull request (`GET /pulls/<n>`: `merged`, `merge_commit_sha`, `state`) for issues in `building` or `awaiting-merge` with one recorded.

**Preview ready.** `Delivery.deployed(environment, deployment)` first asks whether the environment is a preview: the setting `PREVIEW_ENVIRONMENT`, default `preview-pr-{pr}`, matched with its `{pr}` read as the number. For a preview, it finds the issue by `approvals.pull_request` and calls `advance` with the deploy. In `advance`, an issue in `awaiting-merge` whose pull request is open and not merged:
1. takes the reported preview deploy, or reads the environment's latest successful one (`latestDeployment`, as for production);
2. moves to `preview-ready`;
3. gets `DELIVERY_REPLIES.preview(url, paths)`: the address, "Where to look:" with a link per recorded page, and "Merging the pull request puts the change on the live site."

The move happens once, so a redeploy posts nothing. A merge moves the issue from `preview-ready` as from `awaiting-merge`. The environment's name is a setting because the two fork proposals name it differently: Cloud Run's workflow reports `preview-pr-<n>`, and Render names its own.

**Pages to check.** `checkBuildResult` reads an optional `preview` from the result: up to 8 entries, each a site path (from `/`, not `//`, no spaces, at most 200 characters) and a `check` made safe with `safeText` (at most 120 characters). Bad entries are dropped, never failing the result. `BuildPublisher.publish` records them with the pull request (`approvals.preview_paths`). The fork's build workflow writes them: the agent lists them in `.intentable/build.json`, and `finish` copies them into the result, in a small fork change.

**Deployed.** `Delivery.deployed(sha, url)`, for each open issue in `merged` with a `merge_sha`:
1. `GET /compare/<merge_sha>...<sha>`. The merge is in the deploy when `status` is `ahead` or `identical`.
2. Move the issue to `deployed`.
3. Post "This change is live on the site: <url>".
4. Close the issue (`PATCH /issues/<n>` `state: closed`, `state_reason: completed`).

`bridge.ts` routes `deployment_status` with `state: success` and the configured environment to it. In catch-up, for issues in `merged`, the bridge reads the environment's deployments (`GET /deployments?environment=…`), newest first. It takes the first whose latest status is `success`, then calls `deployed` with its sha. That's a few calls per catch-up, and only while some issue is in `merged`.

The comment, move and close are ordered so a repeat is harmless:
- the move first, so a second pass finds the issue no longer in `merged`;
- then the comment and the close, each logged on failure;
- a close that failed is retried by catch-up for issues in `deployed` that are still open.

**The board.** `board.ts` holds a `Board` with `sync(issue, state)`:
1. It reads the issue's node ID.
2. It adds it to the project with `addProjectV2ItemById`, which returns the existing item if it's already there.
3. It sets State with `updateProjectV2ItemFieldValue`, using the option whose name is the state.

The project's node ID, the State field's ID and its options are read once by number and cached. `moveState` takes an optional `onMoved` hook, through which `Board.sync` runs, so every mover updates the board without each caller knowing. Catch-up calls `sync` for each open issue with a state. That's two GraphQL calls per issue, a few dozen every 5 minutes, well inside GraphQL's 5,000 points an hour. Every failure is logged and swallowed.

Settings, in `config.ts`, both optional:
- `BOARD_PROJECT`, the project number; without it there is no board;
- `BOARD_TOKEN`, a classic token with only the `project` scope, used for the project's GraphQL calls alone (Nate's choice, 18 November 2026): a fine-grained token's Projects permission covers only projects an organisation owns, and project 6 is natea's. `Board` takes it as a second client, `projects`; reading issues stays with the bridge's own token;
- `DEPLOY_ENVIRONMENT`, defaulting to "main - newenglandmusic".

**Setup.** Nate made the project himself on 12 November 2026: "Kanban board", natea's project 6. Its State field (option IDs read by name) and board view by State were added then. `deploy/spark/check-board.ts <number>` checks it with the bridge's token and GraphQL:
1. the project exists, and is linked to the repository, linking it if not;
2. a single-select field "State" has every state, reporting any that's missing. It doesn't add them: `updateProjectV2Field` replaces the whole option list, and the values set with the old options could be lost, so Nate adds an option in the project's settings;
3. a board view is laid out by State, reported if not, since the API can't set a view's layout.

It never creates a project.

**Webhook events.** Adding `pull_request` and `deployment_status` to the hook is a settings change Nate makes. `deploy/spark/README.md` says where. Catch-up covers the gap until then.

## Risks / Trade-offs

- [The deploy was Render's, but the site is broken] → `deployed` means Render reported success for a commit containing the merge, as Nate defined it: "confirmed to be on the live site". A smoke check of the page is a later change.
- [Render stops reporting deployments to GitHub] → issues stay in `merged`, visibly. The log notes when an issue has been in `merged` for a day.
- [A merge commit not in `main`'s history, such as a squash Nate redoes] → `compare` says `diverged`, and the issue stays in `merged` for Nate.
- [The board drifts from the labels between catch-ups] → the labels are the truth, and the board is set on each move and every catch-up.
- [Cards dragged by hand are put back] → the board is a view. The README says to change state by label.
- [New token permissions] → Projects and Deployments read are narrow. Nate adds them.
- [Closing issues as `natea`] → like every bridge action, until the GitHub App.

## Migration Plan

1. Nate gives the bridge's token "Deployments: Read", makes the classic `project`-only token and puts it in the bridge's settings as `BOARD_TOKEN`. Run `check-board.ts 6`, and put `BOARD_PROJECT=6` there too.
2. Merge, deploy. `ensureLabels` creates the two labels, and the store adds `merge_sha` with `ALTER TABLE`.
3. Nate adds the webhook's two events.
4. The first catch-up moves issue 25 through to `deployed` and closes it, and fills the board.
5. Rollback: redeploy the previous commit. The new labels stay, unused, and issues in the new states are left as they are. Today's bridge reads `awaiting-merge` and `deployed` as states it doesn't act on.
