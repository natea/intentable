# proposal-confirmation Specification

## Purpose
How Nate confirms a published proposal from its issue (gate G2), how the bridge records the confirmation on the draft branch, and where the issue goes next.

## Requirements

### Requirement: Nate confirms a proposal with `/approve`

The bridge SHALL take a comment as G2 only when all of these hold:
- it is a newly created comment on an open issue, not a pull request;
- its first line, trimmed, is `/approve` (in any case);
- it doesn't carry the bridge's marker;
- its author is the owner set in the bridge's settings, and the same GitHub account the bridge first saw under that login.

The bridge SHALL handle a comment as G2 at most once, and SHALL not treat it as a reply.

#### Scenario: Nate approves

- **WHEN** Nate comments `/approve` on issue 14, which is in `state:spec-review` and whose spec run published `change/export-venues-csv`
- **THEN** the bridge takes it as G2 for `export-venues-csv`

#### Scenario: Text after the command

- **WHEN** Nate comments "/approve\nLooks good, go ahead" on issue 14
- **THEN** the bridge takes it as G2

#### Scenario: Someone else approves

- **WHEN** Sam comments `/approve` on issue 14
- **THEN** the bridge takes no action on it as G2 and posts nothing about it

#### Scenario: A different account under the owner's login

- **WHEN** a comment `/approve` comes from the login `natea` but from a GitHub account ID other than the one first seen under it
- **THEN** the bridge takes no action on it as G2

#### Scenario: The bridge's own comment

- **WHEN** a comment by Nate's account whose first line is `/approve` carries the bridge's marker, such as a run's message the bridge posted
- **THEN** the bridge takes no action on it as G2

#### Scenario: Not the first line

- **WHEN** Nate comments "I'd /approve this once Alex agrees"
- **THEN** the bridge takes no action on it as G2

#### Scenario: The same delivery twice

- **WHEN** GitHub delivers Nate's `/approve` comment again, or catch-up sees it
- **THEN** the bridge records G2 and starts a build once

### Requirement: The owner is a setting

The owner's GitHub login SHALL be read from the bridge's settings, as `OWNER_LOGIN`, matched without regard to case. A missing `OWNER_LOGIN` SHALL stop the bridge from starting, with an error naming it.

#### Scenario: Owner not set

- **WHEN** the bridge's settings have no `OWNER_LOGIN`
- **THEN** the bridge doesn't start, and its error names `OWNER_LOGIN`

### Requirement: G2 needs a published draft and a quiet issue

The bridge SHALL act on G2 only for an issue in `state:spec-review`, whose spec run published a draft branch that still exists, with no unfinished run. Otherwise it SHALL change nothing and SHALL reply on the issue, in plain words, saying why it didn't act.

#### Scenario: Not in spec-review

- **WHEN** Nate comments `/approve` on an issue in `state:needs-info`
- **THEN** nothing changes, and the issue gets a reply that there is no proposal waiting for confirmation

#### Scenario: No draft published

- **WHEN** Nate comments `/approve` on an issue in `state:spec-review` with no run going, whose spec run failed before publishing a draft
- **THEN** nothing changes, and the reply says no proposal has been published

#### Scenario: A run going

- **WHEN** Nate comments `/approve` on issue 14, which has a published draft and an unfinished run
- **THEN** nothing changes, and the reply says a run is still going on the issue

#### Scenario: Draft branch gone

- **WHEN** Nate comments `/approve` on issue 14, but `change/export-venues-csv` no longer exists
- **THEN** nothing changes, and the reply says the draft branch is missing

### Requirement: G2 is recorded on the draft branch

On G2 the bridge SHALL add the empty commit `Confirm proposal <name> (G2)` on top of the draft branch's head, by fast-forward only, with a body that links the approving comment. If the branch's own commits already include a commit whose first line is exactly that, the bridge SHALL add no other. The bridge SHALL remember the issue's G2: the change, the comment and the commit that records it.

#### Scenario: G2 commit added

- **WHEN** Nate approves issue 14 and `change/export-venues-csv` has the draft commit only
- **THEN** the branch gets one new empty commit "Confirm proposal export-venues-csv (G2)", whose parent is the draft commit

#### Scenario: Nate already pushed the commit by hand

- **WHEN** Nate approves issue 14 and `change/export-venues-csv` already has "Confirm proposal export-venues-csv (G2)"
- **THEN** the bridge adds no commit, and records that commit as the issue's G2

#### Scenario: The branch moved during G2

- **WHEN** the draft branch gets a new commit between the bridge reading its head and updating it
- **THEN** the fast-forward is refused, nothing is recorded, and the issue gets a reply that the proposal changed while it was being confirmed, so Nate can approve again

#### Scenario: Approving again after a failed G2

- **WHEN** the G2 commit was added for issue 14 but recording G2 failed, and Nate comments `/approve` again
- **THEN** the bridge reuses that G2 commit, adds no other, and records G2

### Requirement: G2 moves the issue on

After recording G2, the bridge SHALL move the issue from `spec-review` to `building` when a design is already picked (see `design-feedback`); otherwise to `needs-design` if it has the `needs-design` label or its draft branch has sketches in the change's `sketches/` folder; and otherwise to `building`. It SHALL start a build run only for an issue it moved to `building`. It SHALL comment on the issue that Nate confirmed the proposal, and say what comes next.

#### Scenario: No screens needed

- **WHEN** Nate approves issue 14, which has no `needs-design` label and no sketches on its draft branch
- **THEN** issue 14 moves to `state:building`, gets a comment that Nate confirmed the proposal and the agent will build it, and a build run starts

#### Scenario: Screens needed

- **WHEN** Nate approves issue 11, which has the `needs-design` label
- **THEN** issue 11 gets the G2 commit and moves to `state:needs-design`, its comment says a design is picked before it is built, and no build run starts

#### Scenario: Sketches without the label

- **WHEN** Nate approves an issue without the `needs-design` label, because adding it failed when the draft was published, but its draft branch has `sketches/a.html`
- **THEN** the issue moves to `state:needs-design`, and no build run starts

#### Scenario: Design already picked

- **WHEN** Nate approves issue 26, which has the `needs-design` label and the pick `c` recorded
- **THEN** issue 26 moves to `state:building`, its comment says Nate confirmed the proposal and the agent will build design C, and a build run starts at the G2 commit
