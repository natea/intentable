## MODIFIED Requirements

### Requirement: The bridge creates draft branches and never rewrites one

The bridge SHALL create Git references on natea/newenglandmusic only as new `change/<name>` branches. It SHALL update an existing reference only by fast-forwarding a draft branch: to record G2 (see `proposal-confirmation`), to put a build's work on it (see `change-builds`), or to commit a revision on it (see `design-feedback`). It SHALL never force-update or delete a reference.

#### Scenario: Refs written

- **WHEN** the tests record every GitHub request the bridge makes while publishing a draft
- **THEN** the only reference written is one `POST` creating `refs/heads/change/<name>`, and no request updates or deletes a reference

#### Scenario: Refs written for G2 and a build

- **WHEN** the tests record every GitHub request the bridge makes while recording G2 for issue 14 and publishing its build
- **THEN** the only references written are two updates of `refs/heads/change/export-venues-csv`, each with `force` false, and no request creates, force-updates or deletes a reference

#### Scenario: Refs written for a revision

- **WHEN** the tests record every GitHub request the bridge makes while committing issue 26's revision
- **THEN** the only reference written is one update of `refs/heads/change/add-band-discovery-swipe` with `force` false, and no request creates, force-updates or deletes a reference

### Requirement: A spec result is checked before use

The bridge SHALL treat a `spec` run's result as unusable, and report it like a missing result, unless it is one of three shapes, with a message. A draft has no state, no label but `needs-design`, a change of lowercase letters, digits and single hyphens up to 60 characters, a `reviewed` of `passed` or `not-passed`, and a `files` list. A send-back has the state `needs-info`, one label from `clarity:1` to `clarity:3`, and no change. A revision is a draft with `revision: true`, used only as `design-feedback` says.

#### Scenario: Spec result with a state

- **WHEN** a `spec` run's result gives the state `building`
- **THEN** the bridge commits nothing, changes no labels, and comments that the agent gave no result it could use

#### Scenario: A revision result from a spec run that wasn't one

- **WHEN** a `spec` run the bridge started for a new draft gives a result with `revision: true`
- **THEN** the bridge commits nothing, and comments that the agent gave no result it could use
