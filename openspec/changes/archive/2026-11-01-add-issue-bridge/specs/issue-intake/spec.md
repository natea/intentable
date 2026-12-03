## Purpose

Turn GitHub issue events on the target repository into Fabro runs, so that a new issue or a reply to the agent's question starts the right workflow with everything it needs to know about the issue, and only for the people on the intake list.

## ADDED Requirements

### Requirement: Only correctly signed webhooks are accepted

The bridge SHALL answer 401, and start nothing, for a webhook whose `X-Hub-Signature-256` signature doesn't match the configured secret. A correctly signed webhook SHALL get a 2xx answer within a second, before any work on it, so GitHub never times out.

#### Scenario: Bad or missing signature

- **WHEN** a webhook arrives with a wrong signature, or none
- **THEN** the bridge answers 401 and starts no run

#### Scenario: Valid signature

- **WHEN** an `issues` event for natea/newenglandmusic arrives with a correct signature
- **THEN** the bridge answers 202 before it starts any run

### Requirement: Events the bridge doesn't handle are ignored

A correctly signed event for another repository, of another type such as `ping`, with another action, about a pull request rather than an issue, or commenting on a closed issue, SHALL start no run and change no issue. The bridge handles only `issues` events with action `opened` and `issue_comment` events with action `created` on issues of natea/newenglandmusic.

#### Scenario: Another repository

- **WHEN** a correctly signed `issues` event names another repository
- **THEN** the bridge starts no run and changes no issue

#### Scenario: Ping

- **WHEN** GitHub sends the `ping` event it sends when the webhook is created
- **THEN** the bridge starts no run

#### Scenario: Comment on a closed issue

- **WHEN** Nate comments on an issue labelled `state:needs-info` as he closes it
- **THEN** the bridge starts no run and posts nothing

#### Scenario: Other actions and pull requests

- **WHEN** an `issues` event with action `edited`, an `issue_comment` event with action `edited`, or a comment on a pull request arrives
- **THEN** the bridge starts no run

### Requirement: Each delivery is handled once

The bridge SHALL handle each delivery, identified by `X-GitHub-Delivery`, at most once. A delivery whose run could not start SHALL be forgotten, so that redelivering it by hand from GitHub's webhook settings retries it.

#### Scenario: Redelivered event

- **WHEN** a delivery the bridge already handled arrives again
- **THEN** the bridge starts no run

#### Scenario: Redelivery after a failed start

- **WHEN** a delivery whose run could not start is redelivered
- **THEN** the bridge tries to start the run again

### Requirement: Only intake users start runs

The bridge SHALL start a run only for an issue opened, or a comment written, by a GitHub user on the intake list in its configuration: Alex, Sam and Nate to begin with. Anyone else's issues and comments SHALL start nothing and get no reply, so strangers on the public repository can't spend sandboxes or put text in front of an agent. A listed username SHALL match without regard to case, and only the GitHub account the bridge first saw under it.

#### Scenario: Someone not on the list opens an issue

- **WHEN** a GitHub user who isn't on the intake list opens an issue
- **THEN** the bridge starts no run and doesn't label or comment on the issue

#### Scenario: A listed username now belongs to another account

- **WHEN** an issue is opened under the listed login `Alex` by a GitHub account whose ID differs from the one the bridge recorded for `alex`
- **THEN** the bridge starts no run

#### Scenario: Someone not on the list comments while waiting for information

- **WHEN** a GitHub user who isn't on the intake list comments on an issue labelled `state:needs-info`
- **THEN** the bridge starts no run

### Requirement: A new issue starts triage

When an intake user opens an issue, the bridge SHALL label it `state:triage` and start the target repository's `triage` workflow for it.

#### Scenario: Issue opened

- **WHEN** Alex, who is on the intake list, opens issue 42
- **THEN** issue 42 gets `state:triage`, and the bridge starts one `triage` run for it

### Requirement: A reply to a waiting issue starts clarify

When an intake user comments on an issue labelled `state:needs-info`, the bridge SHALL start the target repository's `clarify` workflow for it, unless a question is waiting on the issue, which the comment then answers (see question-relay), or a run the bridge started for the issue hasn't finished.

#### Scenario: Reply while waiting for information

- **WHEN** Alex comments on issue 42, labelled `state:needs-info`, with no question waiting and no run unfinished
- **THEN** the bridge starts one `clarify` run for issue 42

#### Scenario: Second comment while clarify is running

- **WHEN** Alex comments again on issue 42 while its `clarify` run is still running
- **THEN** the bridge starts no second run

#### Scenario: Comment on an issue in another state

- **WHEN** an intake user comments on an issue labelled `state:building`
- **THEN** the bridge starts no run

#### Scenario: The bridge's own comment

- **WHEN** a comment carrying the bridge's marker arrives
- **THEN** the bridge starts no run

### Requirement: Runs carry the issue and target the fork

Every run the bridge starts SHALL use the workflow from natea/newenglandmusic's default branch, or a test branch set in its configuration, run in the `daytona` environment, name natea/newenglandmusic as its target and never nycnoise/nycnoise, carry the inputs `issue_number`, `issue_title`, `issue_body`, `issue_author` and `issue_thread`, and carry the label `issue=<number>`.

#### Scenario: Triage run for issue 42

- **WHEN** the bridge starts `triage` for issue 42
- **THEN** the `fabro` command it runs names natea/newenglandmusic's `triage` workflow with no branch, `--environment daytona`, `--target natea/newenglandmusic`, the five inputs from issue 42 and `--label issue=42`

#### Scenario: Test branch from configuration

- **WHEN** `FABRO_WORKFLOW_REF` is set to `try-triage` and the bridge starts `triage` for issue 42
- **THEN** the `fabro` command names natea/newenglandmusic's `triage` workflow at `try-triage`

### Requirement: Missed events are caught up on start

When the bridge starts, it SHALL handle each open issue, not pull request, as if its missed events had just arrived: triage for one opened by an intake user that has no state label, and clarify for one in `state:needs-info` whose latest comment is an unhandled intake user's reply, following the rules above.

#### Scenario: Issue opened while the bridge was down

- **WHEN** the bridge starts and issue 43, opened by Sam, has no state label
- **THEN** it labels issue 43 `state:triage` and starts a `triage` run for it

#### Scenario: Reply written while the bridge was down

- **WHEN** the bridge starts and issue 42, labelled `state:needs-info`, ends with an unhandled reply from Alex
- **THEN** it starts a `clarify` run for issue 42

#### Scenario: Catch-up skips pull requests and busy issues

- **WHEN** the bridge starts and the open list holds a pull request with no state label, and issue 44 in `state:needs-info` whose run hasn't finished
- **THEN** it starts no run for either
