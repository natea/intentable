## MODIFIED Requirements

### Requirement: Events the bridge doesn't handle are ignored

A correctly signed event for another repository, of another type such as `ping`, with another action, about a pull request rather than an issue, or commenting on a closed issue, SHALL start no run and change no issue. The bridge handles only `issues` events with action `opened` and `issue_comment` events with action `created` on issues of natea/newenglandmusic, and `push` events to natea/newenglandmusic, which start no run and change only sub-issues.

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

#### Scenario: A push

- **WHEN** a push reaches natea/newenglandmusic
- **THEN** the bridge starts no run, and changes no issue other than a confirmed draft's sub-issues

### Requirement: Each delivery is handled once

The bridge SHALL handle each delivery, identified by `X-GitHub-Delivery`, at most once. A delivery whose run could not start, or a push whose sync failed, in whole or for any group, SHALL be forgotten, so that redelivering it by hand from GitHub's webhook settings retries it.

#### Scenario: Redelivered event

- **WHEN** a delivery the bridge already handled arrives again
- **THEN** the bridge starts no run

#### Scenario: Redelivery after a failed start

- **WHEN** a delivery whose run could not start is redelivered
- **THEN** the bridge tries to start the run again

#### Scenario: Redelivery after a failed sync

- **WHEN** a push whose sync had one group refused, or whose compare answered 500, is redelivered
- **THEN** the bridge syncs that change again

## ADDED Requirements

### Requirement: Issues the bridge created start no runs

The bridge SHALL add no state label and start no run for an issue whose body carries the bridge marker, or that it recorded as a sub-issue, whether from its webhook or in catch-up, even though its author is on the intake list. A comment on such an issue SHALL start no run.

#### Scenario: A sub-issue is opened

- **WHEN** GitHub delivers `issues` `opened` for a sub-issue the bridge created under `natea`
- **THEN** the bridge adds no state label and starts no run

#### Scenario: Catch-up meets a sub-issue

- **WHEN** the bridge starts and an open issue with no state label carries the bridge marker in its body
- **THEN** it adds no state label and starts no run for it

#### Scenario: A sub-issue with its marker removed

- **WHEN** someone edits a recorded sub-issue's body and removes the marker, and the bridge restarts
- **THEN** it starts no run for it

#### Scenario: A comment on a sub-issue

- **WHEN** Alex comments on a sub-issue the bridge created
- **THEN** the bridge starts no run

#### Scenario: An ordinary issue

- **WHEN** Nate opens an issue without the marker
- **THEN** it starts triage as before
