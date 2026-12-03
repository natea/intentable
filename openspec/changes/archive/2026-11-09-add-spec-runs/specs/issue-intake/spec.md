## ADDED Requirements

### Requirement: Spec review starts a spec run

When a result moves an issue to `spec-review`, the bridge SHALL start the `spec` workflow for it once the result is applied, under the same rules as every run, and comment that the agent is writing it up as a proposal. It SHALL make at most one attempt each time the issue reaches `spec-review`, counting failed starts. Only a `spec` run's send-back to `needs-info`, or Nate's retry, clears the attempt.

#### Scenario: Clarify writes it up

- **WHEN** a `clarify` run for issue 42 succeeds with the state `spec-review`
- **THEN** issue 42 moves to `state:spec-review` and gets the run's message. The bridge then starts one `spec` run for it and comments that the agent is writing it up as a proposal.

#### Scenario: Back to spec-review after a question

- **WHEN** issue 42's `spec` run sent it back to `needs-info`, and a later `clarify` run moves it to `spec-review` again
- **THEN** the bridge starts one new `spec` run for it

#### Scenario: A move refused

- **WHEN** a result asks to move issue 42 to `spec-review` and the move is refused
- **THEN** the bridge starts no `spec` run

#### Scenario: Already tried

- **WHEN** issue 42's earlier `spec` attempt couldn't start because natea/newenglandmusic had no `spec` workflow, and a later result moves issue 42 to `spec-review` again
- **THEN** the bridge starts no `spec` run and posts no second start-failure comment

### Requirement: Nate can retry a spec run

`deploy/spark/retry-spec.ts <issue>` SHALL clear the issue's spec attempt and start a new `spec` run. It SHALL refuse, starting nothing, an issue that isn't in `state:spec-review`, has an unfinished run, or already has a published draft.

#### Scenario: Retry after a failed run

- **WHEN** issue 42 is in `state:spec-review` and its `spec` run failed
- **THEN** a new `spec` run starts

#### Scenario: Nothing to retry

- **WHEN** the issue is in another state, has a run going, or already has a published draft
- **THEN** the command says why and starts nothing

### Requirement: Spec runs are caught up on start

When the bridge starts, it SHALL start a `spec` run for each open issue (not a pull request) in `state:spec-review` that has no `spec` attempt recorded and no unfinished run.

#### Scenario: Written up while the bridge was down

- **WHEN** the bridge starts and issue 45 is in `state:spec-review` with no `spec` attempt recorded
- **THEN** it starts one `spec` run for issue 45

#### Scenario: Issue with a run going

- **WHEN** the bridge starts and issue 46 is in `state:spec-review` with a run unfinished
- **THEN** it starts no run for issue 46

#### Scenario: Spec attempt already recorded

- **WHEN** the bridge starts and issue 42 is in `state:spec-review` with a `spec` attempt recorded
- **THEN** it starts no run for issue 42
