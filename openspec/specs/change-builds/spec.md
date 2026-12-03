# change-builds Specification

## Purpose
How the bridge builds a confirmed proposal: it starts the target repository's `build` workflow, puts the run's work on the change's draft branch, opens the pull request and tells the issue.

## Requirements

### Requirement: G2 starts one build run

When G2, or a pick after G2 (see `design-feedback`), moves an issue to `building`, the bridge SHALL start the `build` workflow for it, and comment that the agent is building the change. It SHALL make at most one build attempt for each G2, counting failed starts, whichever of the two started it. Only Nate's retry clears the attempt.

#### Scenario: Build starts after G2

- **WHEN** G2 for issue 14 moves it to `state:building`
- **THEN** the bridge starts one `build` run for issue 14 and comments that the agent is building the change

#### Scenario: The start fails

- **WHEN** the `build` run for issue 14 can't start because natea/newenglandmusic has no `build` workflow
- **THEN** issue 14 gets the comment that the agent couldn't start, stays in `state:building`, and the attempt is used

#### Scenario: Build starts after a pick

- **WHEN** a pick moves issue 11, whose G2 is recorded, from `state:needs-design` to `state:building`
- **THEN** the bridge starts one `build` run for issue 11, carrying `picked_design`, and a second pick starts no other

### Requirement: Nate can retry a build run

`deploy/spark/retry-build.ts <issue>` SHALL clear the issue's build attempt and start a new `build` run, targeting the draft branch's head when that holds the G2 commit. It SHALL refuse, starting nothing, an issue that:
- isn't in `state:building`;
- has no G2 recorded;
- has an unfinished run;
- has a draft branch whose head doesn't hold the G2 commit;
- already has a build's work on its draft branch. Then the refusal names the pull request, or points to `republish-build.ts` when there is none.

#### Scenario: Retry after a failed run

- **WHEN** issue 14 is in `state:building`, its `build` run failed, and `change/export-venues-csv` is still at the G2 commit
- **THEN** `retry-build.ts 14` starts a new `build` run for it at the G2 commit

#### Scenario: Retry after Nate fixed the branch

- **WHEN** issue 14's build wasn't published because the draft branch moved, Nate having pushed a fix after the G2 commit
- **THEN** `retry-build.ts 14` starts a new `build` run targeting the branch's new head

#### Scenario: Work published but no pull request

- **WHEN** issue 14's build was fast-forwarded onto `change/export-venues-csv` but its pull request couldn't be opened
- **THEN** `retry-build.ts 14` refuses, starts nothing, and points to `republish-build.ts` with the run's ID

#### Scenario: Already built

- **WHEN** issue 14's build already opened a pull request
- **THEN** `retry-build.ts 14` refuses and names the pull request

### Requirement: The run branch is checked before it is published

When a `build` run succeeds with a usable result and outcome `complete`, the bridge SHALL publish its run branch `fabro/run/<run-id>` only if it exists and holds the commit the run targeted, with at least one commit added after it and nothing else changed. Otherwise the draft branch SHALL stay unchanged, and the issue SHALL get a comment that the agent's work couldn't be published, for Nate to look at.

#### Scenario: No run branch

- **WHEN** a build run succeeds but `fabro/run/<run-id>` doesn't exist on the fork
- **THEN** the draft branch is unchanged, and the issue gets a comment that the agent's work couldn't be published, for Nate to look at

#### Scenario: Nothing built

- **WHEN** a build run succeeds with outcome `complete`, but its run branch has no commits after the commit it targeted
- **THEN** the draft branch is unchanged, and the issue gets the comment that the work couldn't be published

### Requirement: A build that stopped early isn't published

When a build's outcome is `stopped`, the bridge SHALL publish nothing: the draft branch stays unchanged and no pull request is opened (Nate's decision, 9 November 2026). It SHALL post the build's message, saying where and why it stopped, then a line that the build stopped before finishing and Nate will look at it, with a link to the run. The issue SHALL stay in `building`, and the attempt stays used.

#### Scenario: Build stopped early

- **WHEN** issue 14's build succeeds with outcome `stopped` after committing two of its four task groups
- **THEN** `change/export-venues-csv` is unchanged, no pull request is opened, and issue 14 gets the build's message and the line that it stopped before finishing, and stays in `state:building`

#### Scenario: Stopped before the first group

- **WHEN** a build's outcome is `stopped` and its run branch has no commits after the commit it targeted
- **THEN** the issue gets the build's message and the line that it stopped before finishing, and nothing else is checked or published

### Requirement: A build may not touch protected files

The bridge SHALL publish a build only if GitHub listed every file of every commit after the G2 commit, and none of those commits adds, changes, removes or renames a file under `.github/` or `.fabro/`, or the fork's `bin/publish-spek-page`. Otherwise the draft branch SHALL stay unchanged, and the issue SHALL get the comment that the work couldn't be published, naming the commit that failed the check.

#### Scenario: A workflow file changed

- **WHEN** a build run's commits change `.github/workflows/spek.yml`
- **THEN** the draft branch is unchanged, and the issue gets the comment that the work couldn't be published

#### Scenario: A protected file changed and changed back

- **WHEN** one of a build run's commits changes `bin/publish-spek-page` and a later one restores it
- **THEN** the draft branch is unchanged, and the issue gets the comment that the work couldn't be published

#### Scenario: Too many files to list

- **WHEN** GitHub can't list every file of one of a build run's commits
- **THEN** the draft branch is unchanged, and the issue gets the comment that the work couldn't be published

#### Scenario: A pushed commit after G2 is checked too

- **WHEN** a retried build targets a head with a commit after the G2 commit that changed `.fabro/workflows/build/workflow.toml`
- **THEN** the draft branch is unchanged, and the issue gets the comment that the work couldn't be published

### Requirement: Build commits close no issues

The bridge SHALL publish a build only if no commit after the G2 commit has a message with a closing keyword followed by an issue reference, so merging the pull request closes no issue. Otherwise the draft branch SHALL stay unchanged, and the issue SHALL get the comment that the work couldn't be published.

#### Scenario: A commit that would close an issue

- **WHEN** one of a build's task-group commits has the message "Add the export button\n\nFixes #3"
- **THEN** the draft branch is unchanged, and the issue gets the comment that the work couldn't be published

### Requirement: The draft branch is fast-forwarded to the build

After the checks, the bridge SHALL move `change/<name>` to the run branch's head, by fast-forward only, and SHALL remember that head with the issue's G2. It SHALL never force-update, rewrite or delete `change/<name>` or the run branch. A fast-forward GitHub refuses SHALL change nothing else, and the issue SHALL get the comment that the work couldn't be published.

#### Scenario: Work published

- **WHEN** issue 14's build run succeeds, and `fabro/run/<run-id>` is the G2 commit plus four task-group commits and a refactoring commit
- **THEN** `change/export-venues-csv` is fast-forwarded to the run branch's head

#### Scenario: The draft branch moved

- **WHEN** Nate pushed a commit to `change/export-venues-csv` after G2 and the build run then succeeds
- **THEN** the fast-forward isn't made, nothing else changes, and the issue gets the comment that the work couldn't be published

### Requirement: A pull request is opened for the change

After the draft branch holds the build's work, the bridge SHALL open a pull request from `change/<name>` to the default branch, titled with the issue's title, whose body links the issue without a closing keyword, the proposal page and the run, and holds the build's pull request summary when the build left one. The bridge SHALL remember the pull request opened for the issue.

#### Scenario: Build complete

- **WHEN** issue 14's build is published and its outcome is `complete`
- **THEN** a pull request from `change/export-venues-csv` to `main` is opened, ready for review, naming issue #14 without closing it

#### Scenario: A pull request already exists

- **WHEN** GitHub already has an open pull request from `change/export-venues-csv`
- **THEN** the bridge opens no other, and records and links that one

### Requirement: The pull request summary is made safe

Before the summary goes into the pull request's body, the bridge SHALL make inert every closing keyword followed by an issue reference, every `@` mention and every `<!--`, so merging closes no issue and the body notifies no one.

#### Scenario: Summary with a closing keyword and a mention

- **WHEN** a build's summary contains "Fixes #3" and "thanks @alex"
- **THEN** the pull request's body shows both as text that closes no issue when merged and notifies no one

### Requirement: The issue is told where the build is

Once the pull request is open, the bridge SHALL post the build's message on the issue, followed by a line linking the pull request and the run. The issue SHALL stay in `building`. If the pull request can't be opened after the draft branch has moved, the bridge SHALL comment that the work is on the draft branch but the pull request couldn't be opened, for Nate to look at. Any other failure after the draft branch has moved SHALL be logged, not reported as unpublished.

#### Scenario: Link posted

- **WHEN** issue 14's pull request is opened
- **THEN** issue 14 gets the build's message and a link to the pull request, and stays in `state:building`

#### Scenario: The comment fails after the branch moved

- **WHEN** the draft branch was fast-forwarded and the pull request opened, but GitHub refuses the comment
- **THEN** the bridge logs it and doesn't say the work couldn't be published

#### Scenario: The pull request can't be opened

- **WHEN** the draft branch was fast-forwarded but GitHub refuses to open the pull request
- **THEN** the issue gets a comment that the work is on `change/export-venues-csv` but the pull request couldn't be opened, for Nate to look at

### Requirement: A build can be published again by hand

`deploy/spark/republish-build.ts <run>` SHALL publish a succeeded build run's work again from its result and run branch, under the same checks, without a new run. When the draft branch already holds the run branch's head, it SHALL make no fast-forward and go on to the pull request. It SHALL refuse a run that isn't a recorded, succeeded build run, and an issue that already has its pull request.

#### Scenario: Published after the token was fixed

- **WHEN** a build run's pull request couldn't be opened because the token lacked Pull requests write, and Nate has since fixed the token
- **THEN** `republish-build.ts <run>` makes no second fast-forward, opens the pull request and posts the link

#### Scenario: Not a build run

- **WHEN** Nate runs `republish-build.ts` with a spec run's ID
- **THEN** it refuses and changes nothing

### Requirement: A build result is checked before use

A `build` run's result SHALL hold:
- `message`: text for the issue;
- `outcome`: `complete` when every task group and the refactoring pass were committed, or `stopped` when the agent stopped at a group it couldn't make pass, which is never published;
- `change`: the name of the change built;
- no state and no labels.

The bridge SHALL treat any other result, or one whose `change` isn't the change of the issue's G2, as unusable, and SHALL comment that the agent gave no result it could use.

#### Scenario: Usable result

- **WHEN** a build run's result is `{"labels": [], "state": null, "message": "…", "outcome": "complete", "change": "export-venues-csv"}` for issue 14
- **THEN** the bridge publishes the build

#### Scenario: Another change

- **WHEN** issue 14's build result names `add-venue-hours`
- **THEN** nothing is published, and the issue gets the comment that the agent gave no usable result

#### Scenario: A build result with a state

- **WHEN** a build run's result names the state `preview-ready`
- **THEN** nothing is published, and the issue gets the comment that the agent gave no usable result
