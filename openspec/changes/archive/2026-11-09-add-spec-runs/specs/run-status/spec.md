## MODIFIED Requirements

### Requirement: Run results move the issue

When a run succeeds, fully or partly, the bridge SHALL read the workflow's result, apply the issue labels it names, move the issue to the state it names, following the label protocol, and post its message, if it has one. If the move is refused, nothing from the result is applied. If Fabro fails while the result is read, the bridge SHALL comment that the agent gave no result it could use, for Nate to look at, and SHALL delete the run's sandboxes as usual. A `spec` run's result is applied as the `proposal-drafts` capability says instead: its draft is committed first, and its labels and message only after.

#### Scenario: Triage asks for more information

- **WHEN** a triage run for issue 42 succeeds with the labels `type:feature` and `clarity:2`, the state `needs-info` and the message "Which page should this appear on?"
- **THEN** issue 42 gets `type:feature`, `clarity:2` and `state:needs-info`, and a comment with that question

#### Scenario: Clarify finds the issue clear

- **WHEN** a clarify run succeeds with the label `clarity:4` and the state `spec-review`
- **THEN** the issue's clarity label becomes `clarity:4`, replacing the old one, and its state becomes `state:spec-review`

#### Scenario: Fabro fails while reading a run's result

- **WHEN** Fabro answers 503 listing the artifacts of a succeeded clarify run
- **THEN** the issue gets that comment and keeps its labels, the bridge stops watching the run, and its sandbox is deleted

#### Scenario: A spec run's draft can't be published

- **WHEN** a `spec` run for issue 42 succeeds with the label `needs-design`, but its draft branch already exists
- **THEN** issue 42 doesn't get `needs-design`, and the run's message isn't posted

### Requirement: The workflow result file

A workflow SHALL write its result to `.intentable/result.json` in its last step only, collected as a run artifact and kept out of commits. It holds `labels` (issue labels to apply), `state` (a state name such as `needs-info`, meaning `state:needs-info`, or none) and `message` (text for the issue, or none). The result of a `spec` run that wrote a draft also holds `change` (the name of the change it wrote), `reviewed` (`passed` or `not-passed`) and `files` (the proposal files it left). The bridge reads that step's highest retry.

#### Scenario: Result missing

- **WHEN** a run for issue 42 succeeds but left no `.intentable/result.json`
- **THEN** the bridge comments that the agent gave no result, for Nate to look at, and leaves the labels unchanged

#### Scenario: Spec result names its change

- **WHEN** a `spec` run's result is `{"labels": [], "state": null, "message": "…", "change": "add-venue-hours", "reviewed": "passed", "files": ["proposal.md"]}`
- **THEN** the bridge reads `add-venue-hours` as the change to publish
