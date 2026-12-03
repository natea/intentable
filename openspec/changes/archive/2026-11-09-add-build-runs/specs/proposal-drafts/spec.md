## MODIFIED Requirements

### Requirement: The bridge creates draft branches and never rewrites one

The bridge SHALL create Git references on natea/newenglandmusic only as new `change/<name>` branches. It SHALL update an existing reference only by fast-forwarding a draft branch: to record G2 (see `proposal-confirmation`), or to put a build's work on it (see `change-builds`). It SHALL never force-update or delete a reference.

#### Scenario: Refs written

- **WHEN** the tests record every GitHub request the bridge makes while publishing a draft
- **THEN** the only reference written is one `POST` creating `refs/heads/change/<name>`, and no request updates or deletes a reference

#### Scenario: Refs written for G2 and a build

- **WHEN** the tests record every GitHub request the bridge makes while recording G2 for issue 14 and publishing its build
- **THEN** the only references written are two updates of `refs/heads/change/export-venues-csv`, each with `force` false, and no request creates, force-updates or deletes a reference
