## MODIFIED Requirements

### Requirement: Runs carry the issue and target the fork

Every run the bridge starts SHALL:
- use the workflow in natea/newenglandmusic's `.fabro/workflows/<workflow>/`, from the default branch or from a test branch set in its settings, read through GitHub's API;
- run in the `daytona` environment;
- name natea/newenglandmusic as its target, never nycnoise/nycnoise: on the default branch, or the test branch set in its settings when there is one; a `build` run instead targets its change's draft branch `change/<name>` at the commit that records G2, or at the branch's head when the pick was recorded, for a design picked after G2 (see `design-feedback`), and a revision run targets the draft branch at its head, whichever branch the workflow was read from;
- carry the inputs `issue_number`, `issue_title`, `issue_body`, `issue_author` and `issue_thread`, each as text: the number, the title, body and author exactly as on GitHub, and every comment so far as JSON; a `build` run also carries `change_name`, the name of the change it builds, and `picked_design`, the letter of the picked sketch, when a design was picked; and a revision run carries `change_name`, `feedback`, the comments it answers as JSON `[{author, body}]`, and `revision_scope`, `proposal` or `sketches`;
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

#### Scenario: Build run with a picked design

- **WHEN** the bridge starts `build` for issue 26, whose pick is `c`
- **THEN** its inputs are the five from issue 26, `change_name` `add-band-discovery-swipe` and `picked_design` `c`

#### Scenario: Revision run for issue 26

- **WHEN** the bridge starts a revision for issue 26, whose draft branch `change/add-band-discovery-swipe` is at `def456`, with `FABRO_WORKFLOW_REF` unset
- **THEN** the workflow files are `.fabro/workflows/spec/` from the default branch, the run's target is `change/add-band-discovery-swipe` at `def456`, and its inputs are the five from issue 26, `change_name` `add-band-discovery-swipe`, `feedback` and `revision_scope` `proposal`

### Requirement: Only intake users start runs

The bridge SHALL start a run only for an issue opened, or a comment written, by a GitHub user on the intake list in its configuration: Alex, Sam and Nate to begin with. The one exception is a `build` run, which only the owner's G2 starts, whether or not the owner is on the intake list (see `proposal-confirmation`), or an intake user's pick after that G2 (see `design-feedback`). Anyone else's issues and comments SHALL start nothing and get no reply, so strangers on the public repository can't spend sandboxes or put text in front of an agent. A listed username SHALL match without regard to case, and only the GitHub account the bridge first saw under it.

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

#### Scenario: A pick after G2 starts the build

- **WHEN** Alex, who is on the intake list, comments `c` on an issue in `state:needs-design` whose latest comment offers `c`
- **THEN** the bridge starts the issue's `build` run
