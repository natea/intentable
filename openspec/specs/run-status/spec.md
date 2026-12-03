# run-status Specification

## Purpose
Keep each issue showing what the loop is doing about it, by reporting the Fabro runs started for it and moving its state as their results ask.

## Requirements

### Requirement: Run start is reported

When the bridge starts a run for an issue, it SHALL comment on the issue in plain words that the agent is looking at it, naming the workflow, with a link to the run for Nate, who can open Fabro. The link SHALL start with the run link address in the bridge's settings, which is Fabro's web UI as Nate reaches it over the tailnet, not the address the bridge uses to reach the Fabro server.

#### Scenario: Triage starts

- **WHEN** the bridge starts a `triage` run for issue 42
- **THEN** issue 42 gets a comment that triage started, with the run's link marked as Nate's

#### Scenario: The link uses the web address

- **WHEN** the settings give the run link address as `https://spark.example.ts.net:8444` and the bridge reaches Fabro at `http://127.0.0.1:32276`
- **THEN** the run's link in the comment starts with `https://spark.example.ts.net:8444/runs/`

### Requirement: A run that could not start is reported

When the workflow's files can't be read from GitHub, the bridge refuses the workflow, or the Fabro server refuses, can't be reached or fails while registering the workflow, creating the run or starting it, the bridge SHALL:
- comment on the issue in plain words that the agent couldn't start and Nate will look at it;
- leave the issue's state as it was before the attempt;
- forget the delivery, so a redelivery retries it, except for a `build` run: its attempt stays used and the approving comment stays handled, so only Nate's retry starts it again;
- never start later a run that Fabro created for the attempt.

#### Scenario: Run could not start

- **WHEN** Fabro refuses to create a `triage` run for issue 42
- **THEN** issue 42 gets that comment and loses the `state:triage` the bridge added for the attempt

#### Scenario: The workflow is missing

- **WHEN** natea/newenglandmusic has no `.fabro/workflows/triage/` and an intake user opens issue 42
- **THEN** issue 42 gets that comment and loses `state:triage`

#### Scenario: Fabro can't be reached

- **WHEN** the Fabro server isn't answering and an intake user opens issue 42
- **THEN** issue 42 gets that comment and loses `state:triage`, and a redelivery of the event tries again

#### Scenario: Start refused after the run was created

- **WHEN** Fabro creates a `triage` run for issue 42 and then refuses to start it
- **THEN** issue 42 gets that comment and loses `state:triage`, and the bridge never starts that run

#### Scenario: A build that could not start

- **WHEN** the Fabro server isn't answering when Nate's `/approve` starts the build for issue 14, and GitHub then redelivers that comment's event
- **THEN** issue 14 gets that comment and stays in `state:building`, and the redelivery starts nothing

### Requirement: Run results move the issue

When a run succeeds, fully or partly, the bridge SHALL read the workflow's result, apply the issue labels it names, move the issue to the state it names, following the label protocol, and post its message, if it has one. If the move is refused, nothing from the result is applied. If Fabro fails while the result is read, the bridge SHALL comment that the agent gave no result it could use, for Nate to look at, and SHALL delete the run's sandboxes as usual. A `spec` run's result is applied as the `proposal-drafts` capability says instead: its draft is committed first, and its labels and message only after. A `build` run's result is applied as the `change-builds` capability says: it moves no state and adds no labels, and its message is posted only once its pull request is open.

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

#### Scenario: A build run's work can't be published

- **WHEN** a `build` run for issue 14 succeeds, but `change/export-venues-csv` moved since G2
- **THEN** issue 14 stays in `state:building`, and the run's message isn't posted

### Requirement: Failed and lost runs are reported

When a run fails, is cancelled, dies, or can no longer be found in Fabro, the bridge SHALL comment in plain words that the agent stopped and Nate will look at it, with the run's link for Nate, SHALL leave the labels unchanged, and SHALL stop watching it.

#### Scenario: Run fails

- **WHEN** a triage run for issue 42 fails
- **THEN** issue 42 gets that comment, keeps `state:triage`, and the bridge stops checking the run

#### Scenario: Run removed from Fabro

- **WHEN** Fabro answers 404 for a run the bridge is watching
- **THEN** the bridge comments as for a failed run and stops checking it

### Requirement: The workflow result file

A workflow SHALL write its result to `.intentable/result.json` in its last step only, collected as a run artifact and kept out of commits. It holds `labels` (issue labels to apply), `state` (a state name such as `needs-info`, meaning `state:needs-info`, or none) and `message` (text for the issue, or none). The result of a `spec` run that wrote a draft also holds `change` (the name of the change it wrote), `reviewed` (`passed` or `not-passed`) and `files` (the proposal files it left). The result of a `build` run holds no labels and no state, and also holds `change` (the name of the change it built) and `outcome` (`complete` or `stopped`). Its last step also collects `.intentable/pull-request.md`, the summary for the pull request's body. The bridge reads that step's highest retry.

#### Scenario: Result missing

- **WHEN** a run for issue 42 succeeds but left no `.intentable/result.json`
- **THEN** the bridge comments that the agent gave no result, for Nate to look at, and leaves the labels unchanged

#### Scenario: Spec result names its change

- **WHEN** a `spec` run's result is `{"labels": [], "state": null, "message": "…", "change": "add-venue-hours", "reviewed": "passed", "files": ["proposal.md"]}`
- **THEN** the bridge reads `add-venue-hours` as the change to publish

#### Scenario: Build result names its outcome

- **WHEN** a `build` run's result is `{"labels": [], "state": null, "message": "…", "change": "export-venues-csv", "outcome": "stopped"}`
- **THEN** the bridge reads that the build stopped before finishing

#### Scenario: No pull request summary

- **WHEN** a `build` run's last step left no `.intentable/pull-request.md`
- **THEN** the pull request's body has the links but no summary, and the build is published as usual

### Requirement: Results are checked before use

The bridge SHALL refuse a result whose labels include a state label or a label outside the issue label set, or whose state isn't a state name, and report it like a missing result. Each label SHALL replace any label of its group: `type:`, `clarity:`, `risk:`, `blast:`, `size:` or `P`.

#### Scenario: Result names a state label

- **WHEN** a result's `labels` include `state:building`
- **THEN** the bridge applies nothing from it and comments as for a missing result
