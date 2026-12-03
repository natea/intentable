## Why

Once a build's pull request is open, the bridge stops moving the issue. Issue 25 is a case in point:
- its pull request #38 opened on 11 November 2026, merged as f6fc2f1, and Render reported it live at 17:33;
- the issue still says `state:building` and is open.

On 9 November, issue 14 was closed and labelled by hand after its merge. `docs/plan.md` records Nate's decision then: after the merge, the bridge moves the issue to `state:merged` and closes it once Render has deployed the merge commit, with a comment that it's live and a link. Nothing builds that yet.

There is also no single view of where every issue is. On 11 November Nate asked: "can we set up a kanban board on github that shows columns for the different states and issue can be in? and then we need new labels for "waiting to be merged" (meaning the issue has an associated PR), "merged" and "deployed" (meaning it's confirmed to be on the live site). do we need automations to move the issue through these last 3 states?"

The author answered that a GitHub Project board can make columns only from a single-select field, not labels, so the bridge has to keep one in step. The author also said that all three states need automating, and offered one proposal for both. Nate answered "yes, please write it up."

## What Changes

- **Two new states, and `preview-ready` in its place.** `state:awaiting-merge` means the build's pull request is open and its preview is on the way. `state:preview-ready` means the pull request's preview is up for checking. `state:deployed` means the merge is confirmed live. `state:merged` keeps its label, but now means merged and not yet live. The issue goes `building` → `awaiting-merge` → `preview-ready` → `merged` → `deployed`. A pull request with no preview, such as one whose preview failed, goes from `awaiting-merge` straight to `merged`.
- **Preview ready.** A pull request's preview is made when the pull request is opened, by the preview change in the fork (`add-cloud-run-previews` or `add-preview-environments`). That change reports the preview to GitHub as a deployment of the environment `preview-pr-<number>`. On that deployment's `success`, from the `deployment_status` webhook or catch-up, the bridge moves the issue from `awaiting-merge` to `preview-ready`. It then posts the preview's address with a link to each page the build named for checking, and what to look at there. The build names those pages in its result (`preview`: `[{path, check}]`), which a small fork change adds. Until previews exist, nothing reports one, and issues go from `awaiting-merge` to `merged`.
- **Awaiting merge.** When the bridge opens the build's pull request, or finds one already open, it moves the issue from `building` to `awaiting-merge`, instead of leaving it in `building`.
- **Merged.** When the issue's recorded pull request is merged, the bridge moves the issue from `awaiting-merge` to `merged`. It learns this from GitHub's `pull_request` webhook, and from catch-up, which repeats every 5 minutes once `catch-missed-feedback` is deployed. A pull request closed without merging leaves the issue where it is, since it may wait on a preview; a reopened or new pull request from the draft branch is followed.
- **Deployed.** Render already reports each deploy of `main` to GitHub as a deployment in the environment "main - newenglandmusic", with a `success` status once live. On that status, from the `deployment_status` webhook or catch-up, the bridge checks each issue in `merged`:
  - when its merge commit is in the deployed commit, the issue moves to `deployed`;
  - the issue gets a comment that the change is live, with a link to the site;
  - the issue is closed.

  This is the comment and close Nate decided on 9 November, now under its own state.
- **Issues already past the pull request catch up.** Catch-up finds an issue in `building` whose recorded pull request is open, merged or deployed, and moves it on. So issue 25 goes to `deployed` and is closed on the first catch-up after deploy.
- **A board.** Nate's GitHub Project "Kanban board" (natea's project 6), linked to the repository, has a single-select field "State" with one option per state. Its board view is laid out by that field. Whenever the bridge moves an issue, and on catch-up, it adds the issue to the project if it isn't there and sets its State to match the label. The labels stay the source of truth. The board is a view: moving a card by hand changes no label, and the next sync puts it back.
- **Setup.** Nate's own project, "Kanban board" (project 6), is the board. A script, `deploy/spark/check-board.ts`, checks it has the State field with every option and a board view by State, and names anything missing. Nate gives the bridge's token one new permission, Deployments: Read, and makes a second, classic token with only the `project` scope, used for the board alone (`BOARD_TOKEN`; his choice on 18 November 2026). A fine-grained token can't reach a project owned by a user.

  He also adds the `pull_request` and `deployment_status` events to the repository's webhook.

Out of scope:
- making the preview itself, which the fork's preview change does when the pull request opens;
- a "looks right?" question or a G4 in the issue: merging the pull request is the approval;
- merging: Nate still merges the pull request himself;
- moving a card to change an issue's state. GitHub sends project item events only for projects owned by organisations, and `natea` is a user.

## Decisions at G2

Nate confirmed the proposal on 12 November 2026, answering its questions:
1. **Label names** `state:awaiting-merge` and `state:deployed`, with `state:merged` kept: "those labels look fine".
2. **`deployed` closes the issue**: "yes, deployed can close the issue." Closed issues stay on the board, in the Deployed column.
3. **The preview step goes first**, replaced by decision 6 (11 November 2026, "i choose option a) Put the preview step in front"). When previews exist, the issue goes `building` → `preview-ready` (pull request open, preview up, "looks right?") → `awaiting-merge` (approved, waiting for the merge) → `merged` → `deployed`. Until then there is no preview, and `building` goes straight to `awaiting-merge`. So `awaiting-merge` means "has a pull request" now, and narrows to "approved, waiting for the merge" once the preview change lands; that change adds the `preview-ready` → `awaiting-merge` move.
4. **A pull request closed without merging is not a fault**: "we may close a PR but not yet merge it back to main, because that makes it go live on the site. instead, it may still be sitting on a preview branch and preview URL, but not yet deployed to prod." So the issue keeps its state and gets no comment. When the pull request is reopened, or a new one is opened from the draft branch, the bridge follows it, and its merge moves the issue on.
5. **The board's columns**, in the loop's order: triage, needs-info, spec-review, needs-design, building, preview-ready, awaiting-merge, merged, deployed, parked (reordered by decision 6): "yes, those state and column order looks good." Nate made the project himself, "Kanban board" (natea's project 6), and its State field and board view now exist, so the setup script checks them rather than creating them.

6. **The preview comes with the pull request, and keeps its column** (18 November 2026). Nate: "the preview environment should be generated when a PR is submitted, so that the feature can be reviewed *before* being merged. once it has merged, it can be assumed that it's been reviewed". And, keeping `preview-ready`: "it may take awhile for the preview environment to spin up, and i want to have a column that makes it clear when the change it ready to be previewed … ideally the preview URL would also point to the URLs on the site where the change can be observed or tested." This replaces decision 3's order: `building` → `awaiting-merge` (pull request open, preview spinning up) → `preview-ready` (preview up, its address and pages posted) → `merged` → `deployed`, with no "looks right?" gate. The board's columns follow: …, building, awaiting-merge, preview-ready, merged, deployed, parked.

## Capabilities

### New Capabilities

- `change-delivery`: what happens to an issue after its pull request opens: merged, deployed, closed, from webhooks and catch-up.
- `issue-board`: the GitHub Project board whose State field follows each issue's state label.

### Modified Capabilities

- `label-protocol`: two more state labels, and the moves building → awaiting-merge → merged → deployed, made only by the bridge's own observations.
- `change-builds`: the issue moves to `awaiting-merge` once the pull request is open, instead of staying in `building`.

## Impact

- **Code:**
  - `bridge/src/labels.ts` (states, descriptions, a `delivery` mover);
  - `builds.ts` (the move when the pull request opens);
  - a new `delivery.ts` (merged and deployed);
  - a new `board.ts` (project item and State through GraphQL);
  - `bridge.ts` (the `pull_request` and `deployment_status` webhooks, catch-up);
  - `github.ts` (pull request, deployments, compare, GraphQL);
  - `config.ts` (the project number and the deploy environment's name);
  - `deploy/spark/check-board.ts`;
  - the tests' fake GitHub.
- **GitHub:**
  - the bridge's token gains Projects: Read and write and Deployments: Read;
  - the webhook gains two events;
  - one new project;
  - one comment and one close per deployed issue.
- **People:** Alex and Sam see an issue closed with a "live" comment once their change is on the site, and can follow every issue on the board.
- **Docs:**
  - `docs/plan.md` (the preview and G4 step);
  - `docs/dictionary.md` (**awaiting merge**, **deployed**, **board**);
  - `bridge/README.md`;
  - `deploy/spark/README.md` (token permissions, webhook events, check-board);
  - the issue-to-preview diagram.
