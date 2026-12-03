## MODIFIED Requirements

### Requirement: Runs carry the issue and target the fork

Every run the bridge starts SHALL:
- use the workflow in natea/newenglandmusic's `.fabro/workflows/<workflow>/`, from the default branch or from a test branch set in its settings, read through GitHub's API;
- run in the `daytona` environment;
- name natea/newenglandmusic's default branch as its target, or the test branch set in its settings when there is one, never nycnoise/nycnoise;
- carry the inputs `issue_number`, `issue_title`, `issue_body`, `issue_author` and `issue_thread`, each as text: the number, the title, body and author exactly as on GitHub, and every comment so far as JSON;
- carry the label `issue=<number>`.

The bridge SHALL start it through the Fabro server's API, by registering the workflow version, creating the run and starting it. A workflow that uses child workflows SHALL be refused, with the reason in the bridge's log.

#### Scenario: Triage run for issue 42

- **WHEN** the bridge starts `triage` for issue 42
- **THEN** the run Fabro creates uses the files of natea/newenglandmusic's `.fabro/workflows/triage/` on the default branch, environment `daytona`, target natea/newenglandmusic, the five inputs from issue 42 and the label `issue=42`

#### Scenario: Test branch from configuration

- **WHEN** `FABRO_WORKFLOW_REF` is set to `try-triage` and the bridge starts `triage` for issue 42
- **THEN** the workflow files are read from natea/newenglandmusic at `try-triage`, and the run's target is `try-triage` at its head commit

#### Scenario: Issue text that looks like a value

- **WHEN** issue 42's title is `2026-11-01` and it has no comments
- **THEN** the run's `issue_title` input is the text `2026-11-01` and its `issue_thread` input is the text `[]`

#### Scenario: A workflow with child workflows

- **WHEN** natea/newenglandmusic's `triage` workflow refers to a child workflow
- **THEN** the bridge starts no run, and reports it as a run that could not start

#### Scenario: The same workflow as the CLI would send

- **WHEN** the bridge registers natea/newenglandmusic's `hello` workflow
- **THEN** Fabro gives it the same workflow version ID that `fabro run natea/newenglandmusic:hello` registers

### Requirement: Missed events are caught up on start

When the bridge starts, it SHALL handle each open issue, not pull request, as if its missed events had just arrived: triage for one opened by an intake user that has no state label, and clarify for one in `state:needs-info` whose latest comment is an unhandled intake user's reply, following the rules above. It SHALL also start any run it had recorded as created but not started when it stopped.

#### Scenario: Issue opened while the bridge was down

- **WHEN** the bridge starts and issue 43, opened by Sam, has no state label
- **THEN** it labels issue 43 `state:triage` and starts a `triage` run for it

#### Scenario: Reply written while the bridge was down

- **WHEN** the bridge starts and issue 42, labelled `state:needs-info`, ends with an unhandled reply from Alex
- **THEN** it starts a `clarify` run for issue 42

#### Scenario: Catch-up skips pull requests and busy issues

- **WHEN** the bridge starts and the open list holds a pull request with no state label, and issue 44 in `state:needs-info` whose run hasn't finished
- **THEN** it starts no run for either

#### Scenario: A run created but not started

- **WHEN** the bridge stopped after recording a triage run for issue 45 as created and before starting it
- **THEN** on its next start the bridge starts that run, and creates no second one
