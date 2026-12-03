## MODIFIED Requirements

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
