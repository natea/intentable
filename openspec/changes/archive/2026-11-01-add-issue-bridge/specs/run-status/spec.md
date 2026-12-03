## Purpose

Keep each issue showing what the loop is doing about it, by reporting the Fabro runs started for it and moving its state as their results ask.

## ADDED Requirements

### Requirement: Run start is reported

When the bridge starts a run for an issue, it SHALL comment on the issue in plain words that the agent is looking at it, naming the workflow, with a link to the run for Nate, who can open Fabro.

#### Scenario: Triage starts

- **WHEN** the bridge starts a `triage` run for issue 42
- **THEN** issue 42 gets a comment that triage started, with the run's link marked as Nate's

### Requirement: A run that could not start is reported

When Fabro refuses to start a run, the bridge SHALL comment on the issue in plain words that the agent couldn't start and Nate will look at it, and SHALL leave the issue's state as it was before the attempt.

#### Scenario: Run could not start

- **WHEN** the `fabro` command fails to start a `triage` run for issue 42
- **THEN** issue 42 gets that comment and loses the `state:triage` the bridge added for the attempt

### Requirement: Run results move the issue

When a run succeeds, fully or partly, the bridge SHALL read the workflow's result, apply the issue labels it names, move the issue to the state it names, following the label protocol, and post its message, if it has one. If the move is refused, nothing from the result is applied.

#### Scenario: Triage asks for more information

- **WHEN** a triage run for issue 42 succeeds with the labels `type:feature` and `clarity:2`, the state `needs-info` and the message "Which page should this appear on?"
- **THEN** issue 42 gets `type:feature`, `clarity:2` and `state:needs-info`, and a comment with that question

#### Scenario: Clarify finds the issue clear

- **WHEN** a clarify run succeeds with the label `clarity:4` and the state `spec-review`
- **THEN** the issue's clarity label becomes `clarity:4`, replacing the old one, and its state becomes `state:spec-review`

### Requirement: Failed and lost runs are reported

When a run fails, is cancelled, dies, or can no longer be found in Fabro, the bridge SHALL comment in plain words that the agent stopped and Nate will look at it, with the run's link for Nate, SHALL leave the labels unchanged, and SHALL stop watching it.

#### Scenario: Run fails

- **WHEN** a triage run for issue 42 fails
- **THEN** issue 42 gets that comment, keeps `state:triage`, and the bridge stops checking the run

#### Scenario: Run removed from Fabro

- **WHEN** Fabro answers 404 for a run the bridge is watching
- **THEN** the bridge comments as for a failed run and stops checking it

### Requirement: The workflow result file

A workflow SHALL write its result to `.intentable/result.json` in its last step only, collected as a run artifact and kept out of commits. It holds `labels` (issue labels to apply), `state` (a state name such as `needs-info`, meaning `state:needs-info`, or none) and `message` (text for the issue, or none). The bridge reads that step's highest retry.

#### Scenario: Result missing

- **WHEN** a run for issue 42 succeeds but left no `.intentable/result.json`
- **THEN** the bridge comments that the agent gave no result, for Nate to look at, and leaves the labels unchanged

### Requirement: Results are checked before use

The bridge SHALL refuse a result whose labels include a state label or a label outside the issue label set, or whose state isn't a state name, and report it like a missing result. Each label SHALL replace any label of its group: `type:`, `clarity:`, `risk:`, `blast:`, `size:` or `P`.

#### Scenario: Result names a state label

- **WHEN** a result's `labels` include `state:building`
- **THEN** the bridge applies nothing from it and comments as for a missing result
