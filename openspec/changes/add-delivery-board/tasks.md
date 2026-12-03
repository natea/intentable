## 1. States and moves

- [x] 1.1 In `bridge/src/labels.ts`:
  - add `awaiting-merge` and `deployed` with their descriptions;
  - add the `delivery` mover's moves;
  - give `moveState` an optional `onMoved` hook.

  Verify with every scenario of "State labels" and "Moves this change allows".

## 2. Delivery

- [x] 2.1 `store.ts`: `approvals` gains `merge_sha` with `ALTER TABLE`, with methods to find the issue by pull request and to record each. Verify with a store made by today's schema, and a reopen.
- [x] 2.2 `github.ts`, with routes in the tests' fake GitHub:
  - `pullRequest(n)`;
  - `deployments(environment)` with their statuses;
  - `compare(base, head)`;
  - `closeIssue(n)`.

  Verify each request in `github.test.ts`.
- [x] 2.3 `builds.ts`: move to `awaiting-merge` once the pull request is recorded. Verify with "Link posted", "The comment fails after the branch moved" and "The pull request can't be opened".
- [x] 2.4 `delivery.ts`, and the `pull_request` and `deployment_status` routes in `bridge.ts`. Verify with every scenario of:
  - "A merged pull request moves its issue to merged";
  - "A pull request closed unmerged leaves the issue waiting";
  - "A confirmed deploy moves its issues to deployed and closes them";
  - "Deploys are read from GitHub's deployments".
- [x] 2.5 Catch-up: issues in `building`, `awaiting-merge`, `merged`, and `deployed` but still open. Verify with "Issue 25 after deploy", "An issue built by hand" and "The merge webhook missed".

## 3. The board

- [x] 3.1 `config.ts`: optional `BOARD_PROJECT` and `DEPLOY_ENVIRONMENT`. Verify in `config.test.ts`.
- [x] 3.2 `board.ts`, wired through `moveState`'s hook and catch-up, with a fake GraphQL endpoint in the test kit. Verify with every scenario of "The board follows the state labels", "Catch-up corrects the board" and "No project, no board".
- [x] 3.3 `deploy/spark/check-board.ts`. Verify "Nate's project" and "A missing option" against the fake GraphQL endpoint, then run it on project 6.
  - 12 November 2026: run on project 6 with Nate's token, it printed "project 6 is ready".

## 4. Docs

- [x] 4.1 Update:
  - `docs/plan.md`: the preview and G4 step, and what is built;
  - `docs/dictionary.md`: **awaiting merge**, **deployed**, **board**, and **merged**'s new meaning;
  - `bridge/README.md`;
  - `deploy/spark/README.md`: token permissions, webhook events, `check-board.ts`, `BOARD_PROJECT`;
  - the issue-to-preview diagram.
  - Done 12 November 2026; the state diagram on main is `docs/diagrams/3-states.mmd` (the issue-to-preview diagram isn't committed), so that is the one updated.

  Verify every quoted message is the code's text.

## 5. The preview step (Nate, 18 November 2026)

- [x] 5.1 Reorder the states (`awaiting-merge` before `preview-ready`), allow `awaiting-merge` → `preview-ready` and `preview-ready` → `merged` for `delivery`, and have `check-board.ts` report options out of order. Verify with the move tests and "Columns out of order".
- [x] 5.2 `delivery.ts`: a successful deployment of `PREVIEW_ENVIRONMENT` (default `preview-pr-{pr}`) moves an issue in `awaiting-merge` to `preview-ready` with the preview's comment; catch-up reads the environment too. Verify with every scenario of "A ready preview moves its issue to preview-ready".
- [x] 5.3 `builds.ts`: read the result's optional `preview` pages and record them with the pull request; the preview's comment links them. Verify with "Pages named by the build", "No pages named" and "A link elsewhere", and "Pages to check are recorded".
- [x] 5.4 Docs: the plan, the dictionary, `bridge/README.md`, `deploy/spark/README.md` and the state diagram.
- [x] 5.5a `BOARD_TOKEN`: the board's own classic `project`-only token, as a second client for `Board` and for `check-board.ts`. Verify with "The board's own token" and "A project without its token", and in `config.test.ts`.
- [ ] 5.5 In nycnoise: the build workflow writes `preview` pages (the agent lists them in `.intentable/build.json`, `finish` copies them into the result). A small change for Nate's G2 and G4.
- [ ] 5.6 Nate drags the State field's options in project 6 into the new order (`check-board.ts 6` lists it).

## 6. Live check

- [ ] 6.1 With Nate's G4 and go-ahead, merge and deploy. Then confirm:
  - issue 25 goes to `deployed` and is closed with the live comment;
  - the board shows every open issue in its state's column.
- [ ] 6.2 On the next build, confirm `awaiting-merge` when the pull request opens, `preview-ready` with the links once a preview exists, `merged` when Nate merges, and `deployed` with the comment and close once Render reports it.
