## MODIFIED Requirements

### Requirement: State labels

The target repository SHALL have the state labels `state:triage`, `state:needs-info`, `state:spec-review`, `state:needs-design`, `state:building`, `state:awaiting-merge`, `state:preview-ready`, `state:merged`, `state:deployed` and `state:parked`. The issue label `needs-design` marks an issue that needs screens; the state `state:needs-design` means sketches are being made or picked. `state:awaiting-merge` means the build's pull request is open and its preview is on the way, `state:preview-ready` that the preview is up for checking, `state:merged` that it is merged and not yet confirmed live, and `state:deployed` that the merge is confirmed on the live site.

#### Scenario: Missing state labels

- **WHEN** the bridge starts and the repository has no state labels
- **THEN** it creates all ten

#### Scenario: The new labels on an existing repository

- **WHEN** the bridge starts and the repository has the eight state labels from before this change
- **THEN** it creates `state:awaiting-merge` and `state:deployed` and changes no existing label

### Requirement: Moves this change allows

The bridge SHALL move an issue only along these steps:
- no state to `triage`;
- `triage` to `needs-info`, `spec-review` or `parked`;
- `needs-info` to `needs-info` or `spec-review`;
- `spec-review` to `needs-info`, when a `spec` run finds the issue isn't ready to write up;
- `spec-review` to `building` or `needs-design`, only on Nate's G2, never because a run's result asks for it. G2 picks `building` when a design is already picked, `needs-design` when the issue has the `needs-design` label or its draft branch has sketches, and `building` otherwise;
- `needs-design` to `building`, only when a design is picked (see `design-feedback`), never because a run's result asks for it.
- `building` to `awaiting-merge`, `awaiting-merge` to `preview-ready` or `merged`, `preview-ready` to `merged`, and `merged` to `deployed`, only on what the bridge sees of the issue's pull request, its preview and the site's deploys, never because a run's result asks for it. Catch-up MAY take an issue through more than one of these steps at once.

Removing the `state:triage` the bridge added for a run that couldn't start isn't a move. Merging the pull request is the approval; there is no G4 in the issue.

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

#### Scenario: A run asks for a delivery state

- **WHEN** a run's result asks to move an issue from `state:building` to `state:merged`
- **THEN** the bridge refuses the move
