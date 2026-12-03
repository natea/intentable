## MODIFIED Requirements

### Requirement: A succeeded spec run's draft is committed to its draft branch

When a `spec` run succeeds with a usable result, the bridge SHALL create the draft branch `change/<name>` on natea/newenglandmusic, starting from the commit the run targeted. Its one new commit, "Draft proposal <name>", SHALL add the proposal files (the files Fabro records the run as adding under `openspec/changes/<name>/`) there, with the link line `issue-task-tracking` requires on `proposal.md`, `design.md` and `tasks.md`, change nothing else, and have the review summary, `.intentable/review.md` from the stage that wrote the result, as its body, cut to 60,000 characters.

#### Scenario: Draft committed

- **WHEN** a `spec` run for issue 42 that targeted commit `abc123` succeeds with the change `add-venue-hours`, and Fabro records it adding `.openspec.yaml`, `proposal.md`, `design.md`, `tasks.md` and `specs/venues/spec.md` under `openspec/changes/add-venue-hours/`
- **THEN** natea/newenglandmusic gets the branch `change/add-venue-hours`, whose one commit on top of `abc123` is "Draft proposal add-venue-hours", adds exactly those five files under `openspec/changes/add-venue-hours/`, and has the review summary as its body

#### Scenario: Summary from the result's stage

- **WHEN** the stage that wrote the result holds `.intentable/review.md` at retries 0 and 1
- **THEN** the commit body is retry 1's text

#### Scenario: Only the change's folder

- **WHEN** Fabro records the run also adding `core/views/venue.py`
- **THEN** the commit doesn't contain it

#### Scenario: Text while the sandbox lives

- **WHEN** Fabro gives a file's contents, because the run's sandbox still exists
- **THEN** the commit holds those contents, plus that link line where `issue-task-tracking` requires it

#### Scenario: Text from the stored diff

- **WHEN** the sandbox is gone and Fabro gives a file's unified patch instead
- **THEN** the commit holds the file rebuilt from the patch, plus that link line where `issue-task-tracking` requires it, and a patch that isn't one whole new file is refused
