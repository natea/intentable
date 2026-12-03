## Purpose

Carry an issue from its build's open pull request to the live site: preview-ready when its preview is up, merged when the pull request is, then deployed and closed once Render reports the merge commit live.

## ADDED Requirements

### Requirement: A merged pull request moves its issue to merged

When the pull request the bridge recorded for an issue is merged, the bridge SHALL move the issue from `awaiting-merge` to `merged`, and SHALL record the merge commit. It SHALL learn this from GitHub's `pull_request` `closed` webhook, and from catch-up reading the recorded pull request. A pull request the bridge didn't record SHALL change nothing.

#### Scenario: Nate merges the pull request

- **WHEN** Nate merges pull request #38, recorded for issue 25 in `state:awaiting-merge`
- **THEN** issue 25 moves to `state:merged`, with merge commit f6fc2f1 recorded, and gets no comment

#### Scenario: A pull request the bridge didn't open

- **WHEN** Nate merges pull request #37, which no issue's build opened
- **THEN** no issue changes

#### Scenario: The merge webhook missed

- **WHEN** the `pull_request` webhook for #38's merge never arrives
- **THEN** catch-up finds #38 merged and moves issue 25 to `state:merged`

### Requirement: A ready preview moves its issue to preview-ready

When the preview environment of an issue's recorded pull request (`preview-pr-<number>`, unless the settings name another) reports a successful deployment, the bridge SHALL move the issue from `awaiting-merge` to `preview-ready` and post the preview's comment once. It SHALL learn this from the `deployment_status` webhook and from catch-up. A failed deployment, or a preview of an unrecorded pull request, SHALL change nothing.

#### Scenario: The preview comes up

- **WHEN** issue 25 is in `state:awaiting-merge` with pull request #38, and `preview-pr-38` reports a successful deployment at its address
- **THEN** issue 25 moves to `state:preview-ready`, and gets a comment that its preview is ready to check before it's merged, with the address

#### Scenario: A preview that failed

- **WHEN** `preview-pr-38` reports a failed deployment
- **THEN** issue 25 stays in `state:awaiting-merge`

#### Scenario: Another pull request's preview

- **WHEN** `preview-pr-99` reports a successful deployment, and no issue has pull request #99 recorded
- **THEN** no issue moves and nothing is posted

#### Scenario: A redeploy of a ready preview

- **WHEN** a push redeploys `preview-pr-38` while issue 25 is in `state:preview-ready`
- **THEN** no second comment is posted

#### Scenario: The preview's webhook missed

- **WHEN** `preview-pr-38` has a successful deployment that the bridge's webhook missed
- **THEN** catch-up moves issue 25 to `state:preview-ready` and posts the comment

#### Scenario: Merged from preview-ready

- **WHEN** pull request #38 is merged while issue 25 is in `state:preview-ready`
- **THEN** issue 25 moves to `state:merged`

#### Scenario: Merged with no preview

- **WHEN** pull request #38 is merged while issue 25 is still in `state:awaiting-merge`
- **THEN** issue 25 moves to `state:merged`

### Requirement: The preview's comment links the pages to check

A build run's result MAY name pages for checking its preview, as `preview`: a list of at most 8 `{path, check}`, each a path on the site from its root and a short description of what to look at there. The bridge SHALL record them with the pull request. The preview's comment SHALL link each one inside the preview, with its description. Entries that aren't a plain site path with a description SHALL be left out, and a result without them SHALL still be used.

#### Scenario: Pages named by the build

- **WHEN** the build of issue 25 names `/discover/` with "the Start button over the thumbnail", and its preview comes up at `https://preview-pr-38-abc.a.run.app`
- **THEN** the preview's comment links "the Start button over the thumbnail" to `https://preview-pr-38-abc.a.run.app/discover/`

#### Scenario: No pages named

- **WHEN** the build names no pages
- **THEN** the preview's comment gives only the preview's address

#### Scenario: A link elsewhere

- **WHEN** the build names `https://evil.example/` as a page
- **THEN** that entry is left out and the rest of the result is used

### Requirement: A pull request closed unmerged leaves the issue waiting

When the recorded pull request is closed without being merged, the issue SHALL keep its state, with no comment, since the change may wait on a preview before it goes live. When that pull request is reopened, or another is opened from the issue's draft branch, the bridge SHALL record the open one, and its merge SHALL move the issue on.

#### Scenario: Closed without merging

- **WHEN** Nate closes pull request #38 without merging it
- **THEN** issue 25 stays in `state:awaiting-merge` and gets no comment

#### Scenario: A new pull request from the draft branch

- **WHEN** #38 was closed unmerged, and Nate opens #60 from `change/enrich-artists-daily` and merges it
- **THEN** the bridge records #60 for issue 25, and issue 25 moves to `state:merged`

### Requirement: A confirmed deploy moves its issues to deployed and closes them

When a deployment in the site's environment succeeds, the bridge SHALL check each open issue in `merged`. When the issue's merge commit is the deployed commit or one of its ancestors, the bridge SHALL move the issue to `deployed`, comment that the change is live with a link to the deployment's address, and close the issue.

#### Scenario: Render deploys the merge

- **WHEN** Render's deployment of 8877aa3 succeeds, and f6fc2f1, issue 25's merge commit, is an ancestor of 8877aa3
- **THEN** issue 25 moves to `state:deployed`, gets a comment that the change is live at https://newenglandmusic.onrender.com, and is closed

#### Scenario: A deploy from before the merge

- **WHEN** a deployment of a commit that doesn't contain issue 25's merge commit succeeds
- **THEN** issue 25 stays in `state:merged`

#### Scenario: A deploy that failed

- **WHEN** a deployment's status is `failure`
- **THEN** no issue changes

#### Scenario: Another environment

- **WHEN** a `github-pages` deployment succeeds
- **THEN** no issue changes

### Requirement: Deploys are read from GitHub's deployments

A deploy SHALL count as succeeded when GitHub reports a deployment in the site's environment, "main - newenglandmusic" by default, with status `success`. The bridge SHALL learn of it from the `deployment_status` webhook, and from catch-up reading the environment's latest successful deployment.

#### Scenario: A deploy whose webhook was missed

- **WHEN** the `deployment_status` webhook for Render's deploy of 8877aa3 never arrives
- **THEN** catch-up reads 8877aa3 as the latest successful deployment, and issue 25 moves to `state:deployed`

### Requirement: Catch-up takes an issue past its pull request

Catch-up SHALL take an open issue whose recorded pull request exists as far as it has got:
- from `building`, to `awaiting-merge` while the pull request is open;
- on to `preview-ready`, with the preview's comment, once the pull request's preview environment has a successful deployment;
- on to `merged` once it is merged, from `awaiting-merge` or `preview-ready`;
- on to `deployed`, with the comment and close, once the environment's latest successful deployment contains the merge commit.

#### Scenario: Issue 25 after deploy

- **WHEN** this change is deployed and issue 25 is in `state:building`, with pull request #38 merged and deployed
- **THEN** catch-up moves issue 25 through to `state:deployed`, comments that it's live, and closes it

#### Scenario: An issue built by hand

- **WHEN** an issue is in `state:building` with no pull request recorded
- **THEN** catch-up doesn't move it
