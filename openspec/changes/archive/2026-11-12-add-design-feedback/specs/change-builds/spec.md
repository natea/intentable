## MODIFIED Requirements

### Requirement: G2 starts one build run

When G2, or a pick after G2 (see `design-feedback`), moves an issue to `building`, the bridge SHALL start the `build` workflow for it, and comment that the agent is building the change. It SHALL make at most one build attempt for each G2, counting failed starts, whichever of the two started it. Only Nate's retry clears the attempt.

#### Scenario: Build starts after G2

- **WHEN** G2 for issue 14 moves it to `state:building`
- **THEN** the bridge starts one `build` run for issue 14 and comments that the agent is building the change

#### Scenario: The start fails

- **WHEN** the `build` run for issue 14 can't start because natea/newenglandmusic has no `build` workflow
- **THEN** issue 14 gets the comment that the agent couldn't start, stays in `state:building`, and the attempt is used

#### Scenario: Build starts after a pick

- **WHEN** a pick moves issue 11, whose G2 is recorded, from `state:needs-design` to `state:building`
- **THEN** the bridge starts one `build` run for issue 11, carrying `picked_design`, and a second pick starts no other
