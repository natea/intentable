# label-protocol Specification

## Purpose
Give every issue on the target repository a state that people and agents can read from its labels, using Conor Luddy's issue labels plus state labels, so the loop always knows where each issue is and only moves it in allowed steps.

## Requirements

### Requirement: Issue labels

The target repository SHALL have these issue labels: `type:bug`, `type:feature`, `type:refactor`, `type:chore`, `type:spike`, `clarity:1` to `clarity:5`, `risk:1` to `risk:5`, `blast:1` to `blast:5`, `size:XS` to `size:XL`, `P1` to `P5`, `needs-design` and `ai-shippable`. Conor's `parallel:*` and `seq:*` labels are left to a later change, with the issue template.

#### Scenario: Missing issue labels

- **WHEN** the bridge starts and the repository lacks `clarity:3` and `size:XL`
- **THEN** it creates exactly those two and changes no existing label

### Requirement: State labels

The target repository SHALL have the state labels `state:triage`, `state:needs-info`, `state:spec-review`, `state:needs-design`, `state:building`, `state:preview-ready`, `state:merged` and `state:parked`. The issue label `needs-design` marks an issue that needs screens; the state `state:needs-design` means sketches are being made or picked.

#### Scenario: Missing state labels

- **WHEN** the bridge starts and the repository has no state labels
- **THEN** it creates all eight

### Requirement: Labels are created with plain descriptions

The bridge SHALL create every missing label when it starts, reading all of the repository's labels page by page first, and SHALL give each one a short description of its meaning that names roles, not people.

#### Scenario: More labels than one page

- **WHEN** the repository already has 40 labels, more than one page of GitHub's label list
- **THEN** the bridge reads every page and creates only the labels still missing

### Requirement: An issue has at most one state

An issue SHALL carry at most one state label. Moving an issue to a state SHALL remove its previous state label in the same step.

#### Scenario: Moving from triage to needs-info

- **WHEN** the bridge moves an issue from `state:triage` to `state:needs-info`
- **THEN** the issue has `state:needs-info` and no longer has `state:triage`

### Requirement: Moves this change allows

The bridge SHALL move an issue only along these steps:
- no state to `triage`;
- `triage` to `needs-info`, `spec-review` or `parked`;
- `needs-info` to `needs-info` or `spec-review`;
- `spec-review` to `needs-info`, when a `spec` run finds the issue isn't ready to write up;
- `spec-review` to `building` or `needs-design`, only on Nate's G2, never because a run's result asks for it. G2 picks `building` when a design is already picked, `needs-design` when the issue has the `needs-design` label or its draft branch has sketches, and `building` otherwise;
- `needs-design` to `building`, only when a design is picked (see `design-feedback`), never because a run's result asks for it.

Removing the `state:triage` the bridge added for a run that couldn't start isn't a move. The later steps, through Nate's gate G4, come with the changes that build them.

#### Scenario: Clarify finishes the questions

- **WHEN** a clarify run asks to move an issue from `state:needs-info` to `state:spec-review`
- **THEN** the bridge moves it

#### Scenario: A gated step is not allowed yet

- **WHEN** a run asks to move an issue from `state:spec-review` to `state:building`
- **THEN** the bridge refuses the move

#### Scenario: A spec run sends the issue back

- **WHEN** a `spec` run asks to move an issue from `state:spec-review` to `state:needs-info`
- **THEN** the bridge moves it

#### Scenario: G2 moves the issue to building

- **WHEN** Nate's G2 for an issue in `state:spec-review` without the `needs-design` label and with no sketches on its draft branch is recorded
- **THEN** the bridge moves it to `state:building`

#### Scenario: G2 moves the issue to needs-design

- **WHEN** Nate's G2 for an issue in `state:spec-review` with the `needs-design` label is recorded
- **THEN** the bridge moves it to `state:needs-design`

#### Scenario: A build run asks for the next state

- **WHEN** a `build` run's result asks to move an issue from `state:building` to `state:preview-ready`
- **THEN** the issue stays in `state:building`

#### Scenario: A pick moves the issue to building

- **WHEN** a design is picked for an issue in `state:needs-design`
- **THEN** the bridge moves it to `state:building`

#### Scenario: A run asks to leave needs-design

- **WHEN** a revision run's result asks to move an issue from `state:needs-design` to `state:building`
- **THEN** the issue stays in `state:needs-design`

### Requirement: A refused move is reported and changes nothing

A move not in the allowed list SHALL leave the issue's labels unchanged, and the bridge SHALL say on the issue, in plain words, that the agent's suggested next step wasn't made and Nate will look at it.

#### Scenario: Refused move

- **WHEN** a run asks to move an issue from `state:triage` to `state:building`
- **THEN** the labels stay as they were and the issue gets a comment that the next step needs Nate

### Requirement: The bridge reads the state from the labels

The bridge SHALL be the only automated writer of state labels, and SHALL take an issue's state from its labels as it finds them each time, so a person can change the state by hand.

#### Scenario: State changed by hand

- **WHEN** Nate moves an issue from `state:needs-info` to `state:parked` by hand, and Alex then comments
- **THEN** the bridge starts no clarify run, because the issue is no longer in `state:needs-info`
