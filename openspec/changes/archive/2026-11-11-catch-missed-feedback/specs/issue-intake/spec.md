## ADDED Requirements

### Requirement: Catch-up also runs every 5 minutes

While the bridge runs, it SHALL repeat its catch-up every 5 minutes, as on start, so an event whose webhook GitHub couldn't deliver is still handled. A repeat SHALL NOT overlap a poll of runs or another repeat.

#### Scenario: A comment whose webhook timed out

- **WHEN** Nate comments on issue 26, a waiting draft in `state:spec-review`, and GitHub's delivery of that comment times out
- **THEN** within the next repeat after the comment is 2 minutes old, the bridge takes it as feedback and starts a revision run carrying it

### Requirement: A repeat leaves new events to their webhooks

A catch-up repeat SHALL leave alone any comment or issue less than 2 minutes old, which its webhook may still be handling.

#### Scenario: A new comment is left to its webhook

- **WHEN** a repeat runs 30 seconds after Alex's comment on a waiting draft, before its webhook was handled
- **THEN** the repeat leaves that comment alone, and its webhook starts the one revision

#### Scenario: An issue whose webhook timed out

- **WHEN** Sam opens issue 47 and GitHub's delivery of it times out
- **THEN** a repeat once the issue is 2 minutes old labels it `state:triage` and starts its `triage` run

### Requirement: Some catch-up steps run only on start

A catch-up repeat SHALL skip the task-tracking sync and giving unassigned issues their holder.

#### Scenario: An unassigned issue stays unassigned

- **WHEN** Nate unassigns issue 26 while it is in `state:spec-review`
- **THEN** no repeat assigns it again

### Requirement: Retry hints are logged once

A log line from catch-up asking Nate to retry an issue SHALL be written once per issue and kind while the bridge runs, not on every repeat.

#### Scenario: A retry hint logged once

- **WHEN** issue 30 has a spec attempt but no spec run, through several repeats
- **THEN** the log asks Nate to retry issue 30 once
