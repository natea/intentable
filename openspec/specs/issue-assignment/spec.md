# issue-assignment Specification

## Purpose
Keep each open issue assigned to whoever must act next, the issue owner while the agent works or is stuck and the submitter while a question waits on them, so everyone sees in GitHub what is theirs to answer.

## Requirements

### Requirement: The issue owner holds an issue the agent is working on

The bridge SHALL assign an issue to the issue owner, `ISSUE_OWNER`, default `natea`, and remove the submitter, when a triage or clarify run starts, including one resumed after a restart; when a result moves the issue to `spec-review`; when a draft is published; and when Fabro accepts an answer from the issue.

#### Scenario: A new issue

- **WHEN** Alex opens issue 42 and its triage run starts
- **THEN** issue 42 is assigned to `natea`

#### Scenario: Ready to write up

- **WHEN** a clarify run moves issue 42, assigned to `alex`, to `spec-review`
- **THEN** issue 42 is assigned to `natea`, and no longer to `alex`

#### Scenario: A reply starts clarify

- **WHEN** Alex replies on issue 42 in `needs-info`, assigned to `alex`, and the clarify run starts
- **THEN** issue 42 is assigned to `natea`, and no longer to `alex`

#### Scenario: A run resumed after a restart

- **WHEN** the bridge starts, and resumes a clarify run for issue 42, assigned to `alex`
- **THEN** issue 42 is assigned to `natea`, and no longer to `alex`

#### Scenario: A reply answers a waiting question

- **WHEN** Alex's reply answers a question a run is waiting on, and Fabro accepts it
- **THEN** the issue is assigned to `natea`, and no longer to `alex`

#### Scenario: A draft is published

- **WHEN** a spec run's draft for issue 42, assigned to `alex`, is published
- **THEN** issue 42 is assigned to `natea`, and no longer to `alex`

#### Scenario: Triage parks it

- **WHEN** a triage run moves issue 42, assigned to `natea`, to `parked`
- **THEN** its assignees don't change

#### Scenario: A different issue owner

- **WHEN** `ISSUE_OWNER` is `intentable-bot` and Alex opens an issue
- **THEN** the issue is assigned to `intentable-bot`

### Requirement: The issue owner holds an issue when the agent can't go on with it

The bridge SHALL assign an issue to the issue owner, and remove the submitter, when a run can't start, stops or leaves no usable result; when a draft can't be published; when a step the agent suggested is refused; when an answer can't be taken or its question has gone; and when a run posts a question only Nate can answer.

#### Scenario: The agent couldn't start

- **WHEN** Alex replies on issue 42 in `needs-info`, assigned to `alex`, and the clarify run can't start
- **THEN** issue 42 is assigned to `natea`, and no longer to `alex`

#### Scenario: The agent stopped

- **WHEN** a run for issue 42, assigned to `alex`, fails while waiting on a question
- **THEN** issue 42 is assigned to `natea`, and no longer to `alex`

#### Scenario: No usable result

- **WHEN** a run for issue 42, assigned to `alex`, finishes with no usable result
- **THEN** issue 42 is assigned to `natea`, and no longer to `alex`

#### Scenario: A draft that can't be published

- **WHEN** a spec run's draft for issue 42, assigned to `alex`, can't be published
- **THEN** issue 42 is assigned to `natea`, and no longer to `alex`

#### Scenario: A suggested step refused

- **WHEN** a run for issue 42, assigned to `alex`, names a move the label protocol doesn't allow
- **THEN** issue 42 is assigned to `natea`, and no longer to `alex`

#### Scenario: An answer that can't be taken

- **WHEN** Alex's reply fits a waiting question and Fabro refuses it
- **THEN** the issue is assigned to `natea`, and no longer to `alex`

#### Scenario: A question that's gone

- **WHEN** Alex replies to a waiting question that Fabro no longer has, or Fabro answers 409
- **THEN** the issue is assigned to `natea`, and no longer to `alex`

#### Scenario: A question only Nate can answer

- **WHEN** a run for issue 42, assigned to `alex`, posts "The agent has a question Nate will answer in Fabro."
- **THEN** issue 42 is assigned to `natea`, and no longer to `alex`

### Requirement: The submitter holds an issue when it needs clarification

The bridge SHALL assign an issue to its submitter, the person who opened it, and remove the issue owner, before posting a question to them: when a result's `needs-info` is applied, whether or not the state changes, and when a run posts a question for the issue to answer. It SHALL NOT change the assignees for a reply that doesn't fit the question, or for a question already posted.

#### Scenario: Triage asks a question

- **WHEN** a triage run for issue 42, submitted by `alex`, moves it to `needs-info` with a question
- **THEN** issue 42 is assigned to `alex` and not to `natea`, and that is done before the question is posted

#### Scenario: Clarify asks again

- **WHEN** a clarify run for issue 42, submitted by `alex` and assigned to `natea`, ends with `needs-info`, so its state stays `needs-info`
- **THEN** issue 42 is assigned to `alex` and not to `natea`

#### Scenario: A spec run sends it back

- **WHEN** a spec run for issue 42, submitted by `sam`, sends it back to `needs-info`
- **THEN** issue 42 is assigned to `sam` and not to `natea`

#### Scenario: A run waits on a question

- **WHEN** a run for issue 42, submitted by `alex`, posts a question to the issue
- **THEN** issue 42 is assigned to `alex` and not to `natea`, and that is done before the question is posted

#### Scenario: A reply that doesn't fit

- **WHEN** Alex replies "maybe" to a waiting question that needs a letter
- **THEN** the issue's assignees don't change

#### Scenario: A question already posted

- **WHEN** the bridge polls a run whose question is already posted, and Nate has assigned the issue to `casey` by hand
- **THEN** the issue's assignees don't change

#### Scenario: The issue owner submitted it

- **WHEN** an issue submitted by `natea` moves to `needs-info`, and `ISSUE_OWNER` is `Natea`
- **THEN** it stays assigned to `natea`

### Requirement: The old holder goes only once the new one is assigned

The bridge SHALL add the new holder before removing the old one, SHALL remove the old one only when GitHub's answer shows the new holder assigned, and SHALL make one change at a time for each issue. It SHALL compare logins without regard to case. A failure SHALL be logged, and SHALL NOT stop the run, the move or the comment.

#### Scenario: Someone GitHub won't assign

- **WHEN** issue 42, assigned to `natea`, moves to `needs-info`, and GitHub's answer doesn't list `alex`, who hasn't accepted the invitation
- **THEN** it stays assigned to `natea`, it is logged, and the question is still posted

#### Scenario: GitHub refuses the change

- **WHEN** GitHub answers 500 while assigning issue 42
- **THEN** it is logged, and the move and the comment still happen

#### Scenario: The old holder can't be removed

- **WHEN** GitHub lists the new holder of issue 42, then answers 500 to removing the old one
- **THEN** it is logged, and both stay assigned

#### Scenario: Two changes at once

- **WHEN** a change of issue 42 to `natea` is still running when a change to `alex` begins
- **THEN** they run one after the other, and issue 42 ends assigned to `alex` and not to `natea`

### Requirement: Other assignees are left alone

The bridge SHALL add only the new holder and remove only the old one.

#### Scenario: Someone added by hand

- **WHEN** issue 42 is assigned to `natea` and `casey`, and its holder changes to `alex`
- **THEN** it is assigned to `alex` and `casey`

### Requirement: Catch-up assigns only issues with nobody

When the bridge starts, after its other work, it SHALL assign each open issue that has no assignee and is in `triage`, `needs-info` or `spec-review`: to its submitter if a question from an unfinished run waits on it, or if it is in `needs-info` with no unfinished run, and otherwise to the issue owner. It SHALL change no issue that has an assignee, no issue in any other state, no pull request, and no issue the bridge created.

#### Scenario: Issues from before this change

- **WHEN** the bridge starts, and issue 9 is in `spec-review` with no assignee
- **THEN** issue 9 is assigned to `natea`

#### Scenario: A question waiting

- **WHEN** the bridge starts, and issue 42, submitted by `alex`, is in `spec-review` with no assignee and a question from an unfinished run waiting on it
- **THEN** issue 42 is assigned to `alex`

#### Scenario: Waiting on the submitter

- **WHEN** the bridge starts, and issue 42, submitted by `alex`, is in `needs-info` with no assignee, no unfinished run and no new reply
- **THEN** issue 42 is assigned to `alex`

#### Scenario: A run still going

- **WHEN** the bridge starts, and issue 42, submitted by `alex`, is in `needs-info` with no assignee, an unfinished run and no question waiting
- **THEN** issue 42 is assigned to `natea`

#### Scenario: Assigned by hand

- **WHEN** the bridge starts, and issue 9 is in `spec-review`, assigned to `casey`
- **THEN** its assignees don't change

#### Scenario: Parked, sub-issues and pull requests

- **WHEN** the bridge starts, and issue 5 is in `parked` with no assignee, and a sub-issue the bridge created and a pull request in `triage` have no assignee
- **THEN** none of them is assigned
