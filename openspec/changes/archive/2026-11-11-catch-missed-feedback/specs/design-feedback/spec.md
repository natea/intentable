## ADDED Requirements

### Requirement: A revision on a moved draft is tried again once

When a revision isn't used because the draft branch moved while it ran, and it wasn't itself such a retry, the bridge SHALL put its feedback back in the queue and start a new revision on the branch's new head, marked as a retry. The issue SHALL be told "The draft changed while the agent worked, so the agent is revising the new draft." A retry that also finds the branch moved SHALL get today's reply asking for a new comment, and start nothing.

#### Scenario: Revised again on the new head

- **WHEN** issue 26's revision answering Nate's Bandcamp comment finds `change/add-band-discovery-swipe` moved by a commit made while it ran
- **THEN** the issue is told the agent is revising the new draft, and a new revision run carrying that comment starts at the branch's new head

#### Scenario: Moved again

- **WHEN** that retry also finds the branch moved
- **THEN** the issue is told the draft changed while the agent worked and asked to comment again, and no run starts

#### Scenario: Other feedback waiting

- **WHEN** a revision is refused because the branch moved, and Alex commented while it ran
- **THEN** one new revision starts, carrying both the refused revision's feedback and Alex's comment
