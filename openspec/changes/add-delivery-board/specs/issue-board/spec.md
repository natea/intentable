## Purpose

Show every issue of the target repository on one GitHub Project board, in a column for its state, kept in step with the state labels by the bridge.

## ADDED Requirements

### Requirement: The board follows the state labels

The bridge SHALL keep each issue's "State" field on the configured GitHub Project equal to its state label. Whenever it moves an issue, it SHALL add the issue to the project if it isn't there, and set its State. A failure SHALL be logged and SHALL NOT stop the move, its run or its comment.

#### Scenario: A move shows on the board

- **WHEN** the bridge moves issue 26 from `state:spec-review` to `state:needs-design`
- **THEN** issue 26's State on the project is "needs-design"

#### Scenario: A new issue joins the board

- **WHEN** Sam opens issue 47 and the bridge moves it to `state:triage`
- **THEN** issue 47 is on the project with State "triage"

#### Scenario: The project refuses

- **WHEN** GitHub refuses to set the State
- **THEN** the move, its run and its comment go ahead, and the bridge logs the failure

### Requirement: Catch-up corrects the board

Catch-up SHALL set the State of each open issue with a state label to match its label. A closed issue keeps the State it had when it closed. This SHALL cover labels a person changed by hand and cards a person moved.

#### Scenario: A label changed by hand

- **WHEN** Nate moves issue 30 to `state:parked` by hand
- **THEN** within a catch-up, issue 30's State is "parked"

#### Scenario: A card moved by hand

- **WHEN** someone drags issue 30's card to the merged column, and its label is still `state:parked`
- **THEN** the next catch-up sets its State back to "parked"

### Requirement: No project, no board

When no project is configured, the bridge SHALL do everything else as before and touch no project. The bridge SHALL reach the project only with the board's own token, a classic token with the `project` scope alone, since a fine-grained token can't reach a project a user owns. It SHALL use that token for nothing else, and with a project configured but no such token it SHALL keep no board and say so in its log.

#### Scenario: Not set up

- **WHEN** the bridge's settings have no project number
- **THEN** moves happen as before, and no project request is made

#### Scenario: The board's own token

- **WHEN** the bridge moves issue 26 with `BOARD_PROJECT=6` and `BOARD_TOKEN` set
- **THEN** the project requests carry the board's token, and every other GitHub request carries the bridge's own

#### Scenario: A project without its token

- **WHEN** the bridge starts with `BOARD_PROJECT=6` and no `BOARD_TOKEN`
- **THEN** it logs that the board isn't kept in step, and moves happen as before

### Requirement: The board is checked before it is used

`deploy/spark/check-board.ts <project number>` SHALL check that natea's project is linked to natea/newenglandmusic and has a single-select field "State" with every state, in the loop's order. It SHALL link the project if it isn't, and report each missing option, options out of the loop's order, and a board view not laid out by State. It SHALL never create a project or change the field, since replacing its options could clear the values set with them.

#### Scenario: Nate's project

- **WHEN** Nate runs the command with 6, his "Kanban board" project, which has the State field and a board view by State
- **THEN** it says the board is ready and changes nothing

#### Scenario: A missing option

- **WHEN** the State field lacks "deployed"
- **THEN** the command names "deployed" as missing, says to add it after "merged" in the project's settings, and changes nothing

#### Scenario: Columns out of order

- **WHEN** the State field has "preview-ready" before "awaiting-merge"
- **THEN** the command lists the options in the loop's order, says to drag them into it in the project's settings, and changes nothing
