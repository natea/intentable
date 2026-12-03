## MODIFIED Requirements

### Requirement: Runs carry the issue and target the fork

Every run the bridge starts SHALL:
- use the workflow in natea/newenglandmusic's `.fabro/workflows/<workflow>/`, from the default branch or from a test branch set in its settings, read through GitHub's API;
- run in the `daytona` environment;
- name natea/newenglandmusic as its target, never nycnoise/nycnoise: on the default branch, or the test branch set in its settings when there is one; a `build` run instead targets its change's draft branch `change/<name>` at the commit that records G2, whichever branch its workflow was read from;
- carry the inputs `issue_number`, `issue_title`, `issue_body`, `issue_author` and `issue_thread`, each as text: the number, the title, body and author exactly as on GitHub, and every comment so far as JSON; a `build` run also carries `change_name`, the name of the change it builds;
- carry the label `issue=<number>`.

The bridge SHALL start it through the Fabro server's API, by registering the workflow version, creating the run and starting it. A workflow that uses child workflows SHALL be refused, with the reason in the bridge's log.

#### Scenario: Triage run for issue 42

- **WHEN** the bridge starts `triage` for issue 42
- **THEN** the run Fabro creates uses the files of natea/newenglandmusic's `.fabro/workflows/triage/` on the default branch, environment `daytona`, target natea/newenglandmusic, the five inputs from issue 42 and the label `issue=42`

#### Scenario: Test branch from configuration

- **WHEN** `FABRO_WORKFLOW_REF` is set to `try-triage` and the bridge starts `triage` for issue 42
- **THEN** the workflow files are read from natea/newenglandmusic at `try-triage`, and the run's target is `try-triage` at its head commit

#### Scenario: Build run for issue 14

- **WHEN** the bridge starts `build` for issue 14, whose G2 is recorded by commit `abc123` on `change/export-venues-csv`
- **THEN** the workflow files come from the default branch, the run's target is `change/export-venues-csv` at `abc123`, and its inputs are the five from issue 14 and `change_name` `export-venues-csv`

#### Scenario: Build run with a test branch

- **WHEN** `FABRO_WORKFLOW_REF` is set to `change/add-build-workflow` and the bridge starts `build` for issue 14
- **THEN** the workflow files are read from `change/add-build-workflow`, and the run's target is still `change/export-venues-csv` at its G2 commit

#### Scenario: Issue text that looks like a value

- **WHEN** issue 42's title is `2026-11-01` and it has no comments
- **THEN** the run's `issue_title` input is the text `2026-11-01` and its `issue_thread` input is the text `[]`

#### Scenario: A workflow with child workflows

- **WHEN** natea/newenglandmusic's `triage` workflow refers to a child workflow
- **THEN** the bridge starts no run, and reports it as a run that could not start

#### Scenario: The same workflow as the CLI would send

- **WHEN** the bridge registers natea/newenglandmusic's `hello` workflow
- **THEN** Fabro gives it the same workflow version ID that `fabro run natea/newenglandmusic:hello` registers

### Requirement: Only intake users start runs

The bridge SHALL start a run only for an issue opened, or a comment written, by a GitHub user on the intake list in its configuration: Alex, Sam and Nate to begin with. The one exception is a `build` run, which only the owner's G2 starts, whether or not the owner is on the intake list (see `proposal-confirmation`). Anyone else's issues and comments SHALL start nothing and get no reply, so strangers on the public repository can't spend sandboxes or put text in front of an agent. A listed username SHALL match without regard to case, and only the GitHub account the bridge first saw under it.

#### Scenario: Someone not on the list opens an issue

- **WHEN** a GitHub user who isn't on the intake list opens an issue
- **THEN** the bridge starts no run and doesn't label or comment on the issue

#### Scenario: A listed username now belongs to another account

- **WHEN** an issue is opened under the listed login `Alex` by a GitHub account whose ID differs from the one the bridge recorded for `alex`
- **THEN** the bridge starts no run

#### Scenario: Someone not on the list comments while waiting for information

- **WHEN** a GitHub user who isn't on the intake list comments on an issue labelled `state:needs-info`
- **THEN** the bridge starts no run

#### Scenario: An intake user can't start a build

- **WHEN** Alex, who is on the intake list, comments `/approve` on an issue in `state:spec-review`
- **THEN** the bridge starts no run

## ADDED Requirements

### Requirement: Missed approvals are caught up on start

When the bridge starts, it SHALL take as G2 each open issue in `state:spec-review` whose latest comment is the owner's `/approve`, not yet handled, as if the webhook had arrived.

#### Scenario: Approved while the bridge was down

- **WHEN** the bridge starts and issue 14, in `state:spec-review` with a published draft, no `needs-design` label and no sketches, has Nate's `/approve` as its latest comment, not yet handled
- **THEN** the bridge records G2 for issue 14, moves it to `state:building` and starts its build

### Requirement: A missed approval in another state is refused on start

When the bridge starts, an owner's `/approve` that is the latest comment on an open issue in a state other than `spec-review`, not yet handled, SHALL get the same plain refusal as from the webhook, and SHALL never be taken as a reply.

#### Scenario: An approval on an issue waiting for information

- **WHEN** the bridge starts and an issue in `state:needs-info` has Nate's `/approve` as its latest comment, not yet handled
- **THEN** the bridge starts no `clarify` run, and replies that there is no proposal waiting for confirmation

### Requirement: An approval left partway is logged on start

When the bridge starts, each open issue in `state:spec-review` whose latest comment is the owner's handled `/approve`, with no G2 recorded, SHALL be logged with the advice to approve again.

#### Scenario: An approval that stopped partway

- **WHEN** the bridge starts and issue 14, in `state:spec-review`, has Nate's handled `/approve` as its latest comment but no G2 recorded
- **THEN** the bridge starts nothing and logs that Nate should approve issue 14 again

### Requirement: A G2 left partway is finished on start

When the bridge starts, it SHALL finish the G2 of each open issue still in `state:spec-review` with a G2 recorded: it moves the issue, and starts its build if it moved to `building`.

#### Scenario: Stopped after recording G2

- **WHEN** the bridge starts and issue 14 is in `state:spec-review` with a G2 recorded
- **THEN** the bridge moves issue 14 to `state:building` and starts its build, adding no second G2 commit

### Requirement: Builds are caught up on start

When the bridge starts, it SHALL start a `build` run for each open issue in `state:building` with a G2 recorded, no build attempt and no unfinished run. It SHALL log each issue with a build attempt but no build run, with the retry command, and each issue whose build's work is on its draft branch with no pull request recorded, with the republish command.

#### Scenario: Stopped before the build started

- **WHEN** the bridge starts and issue 14 is in `state:building` with a G2 recorded and no build attempt
- **THEN** the bridge starts one `build` run for it

#### Scenario: Build attempt already used

- **WHEN** the bridge starts and issue 14 is in `state:building` with a build attempt recorded, no unfinished run and no build work published
- **THEN** the bridge starts no run and logs the retry command for issue 14

#### Scenario: Published with no pull request

- **WHEN** the bridge starts and issue 14's build was fast-forwarded onto its draft branch, with no pull request recorded
- **THEN** the bridge starts no run and logs the republish command with the build run's ID

#### Scenario: Building by hand

- **WHEN** the bridge starts and an issue is in `state:building` with no G2 recorded, because Nate set the label by hand
- **THEN** the bridge starts no run
