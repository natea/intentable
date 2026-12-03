## MODIFIED Requirements

### Requirement: The issue is told where the build is

Once the pull request is open, the bridge SHALL post the build's message on the issue, followed by a line linking the pull request and the run, and SHALL move the issue from `building` to `awaiting-merge`. If the pull request can't be opened after the draft branch has moved, the bridge SHALL comment that the work is on the draft branch but the pull request couldn't be opened, for Nate to look at, and the issue SHALL stay in `building`. Any other failure after the draft branch has moved SHALL be logged, not reported as unpublished.

#### Scenario: Link posted

- **WHEN** issue 14's pull request is opened
- **THEN** issue 14 gets the build's message and a link to the pull request, and moves to `state:awaiting-merge`

#### Scenario: The comment fails after the branch moved

- **WHEN** the draft branch was fast-forwarded and the pull request opened, but GitHub refuses the comment
- **THEN** the bridge logs it and doesn't say the work couldn't be published, and the issue still moves to `state:awaiting-merge`

#### Scenario: The pull request can't be opened

- **WHEN** the draft branch was fast-forwarded but GitHub refuses to open the pull request
- **THEN** the issue gets a comment that the work is on `change/export-venues-csv` but the pull request couldn't be opened, for Nate to look at, and stays in `state:building`
