## MODIFIED Requirements

### Requirement: Moves this change allows

The bridge SHALL move an issue only along these steps: no state to `triage`; `triage` to `needs-info`, `spec-review` or `parked`; `needs-info` to `needs-info` or `spec-review`; `spec-review` to `needs-info`, when a `spec` run finds the issue isn't ready to write up. Removing the `state:triage` the bridge added for a run that couldn't start isn't a move. The later steps, through Nate's gates G2 and G4, come with the changes that build them.

#### Scenario: Clarify finishes the questions

- **WHEN** a clarify run asks to move an issue from `state:needs-info` to `state:spec-review`
- **THEN** the bridge moves it

#### Scenario: A gated step is not allowed yet

- **WHEN** a run asks to move an issue from `state:spec-review` to `state:building`
- **THEN** the bridge refuses the move

#### Scenario: A spec run sends the issue back

- **WHEN** a `spec` run asks to move an issue from `state:spec-review` to `state:needs-info`
- **THEN** the bridge moves it
