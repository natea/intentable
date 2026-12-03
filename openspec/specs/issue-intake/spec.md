# issue-intake Specification

## Purpose
Turn GitHub issue events on the target repository into Fabro runs, so that a new issue or a reply to the agent's question starts the right workflow with everything it needs to know about the issue, and only for the people on the intake list.

## Requirements

### Requirement: Only correctly signed webhooks are accepted

The bridge SHALL answer 401, and start nothing, for a webhook whose `X-Hub-Signature-256` signature doesn't match the configured secret. A correctly signed webhook SHALL get a 2xx answer within a second, before any work on it, so GitHub never times out.

#### Scenario: Bad or missing signature

- **WHEN** a webhook arrives with a wrong signature, or none
- **THEN** the bridge answers 401 and starts no run

#### Scenario: Valid signature

- **WHEN** an `issues` event for natea/newenglandmusic arrives with a correct signature
- **THEN** the bridge answers 202 before it starts any run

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

### Requirement: Only intake users start runs

The bridge SHALL start a run only for an issue opened, or a comment written, by a GitHub user on the intake list in its configuration: Alex, Sam and Nate to begin with. The one exception is a `build` run, which only the owner's G2 starts, whether or not the owner is on the intake list (see `proposal-confirmation`), or an intake user's pick after that G2 (see `design-feedback`). Anyone else's issues and comments SHALL start nothing and get no reply, so strangers on the public repository can't spend sandboxes or put text in front of an agent. A listed username SHALL match without regard to case, and only the GitHub account the bridge first saw under it.

#### Scenario: Someone not on the list opens an issue

- **WHEN** a GitHub user who isn't on the intake list opens an issue
- **THEN** the bridge starts no run and doesn't label or comment on the issue

#### Scenario: A listed username now belongs to another account

- **WHEN** an issue is opened under the listed login `Alex` by a GitHub account whose ID differs from the one the bridge recorded for `alex`
- **THEN** the bridge starts no run

#### Scenario: Someone not on the list comments while waiting for information

- **WHEN** a GitHub user who isn't on the intake list comments on an issue labelled `state:needs-info`
- **THEN** the bridge starts no run

#### Scenario: An intake user can't start a build

- **WHEN** Alex, who is on the intake list, comments `/approve` on an issue in `state:spec-review`
- **THEN** the bridge starts no run

#### Scenario: A pick after G2 starts the build

- **WHEN** Alex, who is on the intake list, comments `c` on an issue in `state:needs-design` whose latest comment offers `c`
- **THEN** the bridge starts the issue's `build` run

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

Every run the bridge starts SHALL:
- use the workflow in natea/newenglandmusic's `.fabro/workflows/<workflow>/`, from the default branch or from a test branch set in its settings, read through GitHub's API;
- run in the `daytona` environment;
- name natea/newenglandmusic as its target, never nycnoise/nycnoise: on the default branch, or the test branch set in its settings when there is one; a `build` run instead targets its change's draft branch `change/<name>` at the commit that records G2, or at the branch's head when the pick was recorded, for a design picked after G2 (see `design-feedback`), and a revision run targets the draft branch at its head, whichever branch the workflow was read from;
- carry the inputs `issue_number`, `issue_title`, `issue_body`, `issue_author` and `issue_thread`, each as text: the number, the title, body and author exactly as on GitHub, and every comment so far as JSON; a `build` run also carries `change_name`, the name of the change it builds, and `picked_design`, the letter of the picked sketch, when a design was picked; and a revision run carries `change_name`, `feedback`, the comments it answers as JSON `[{author, body}]`, and `revision_scope`, `proposal` or `sketches`;
- carry the label `issue=<number>`.

The bridge SHALL start it through the Fabro server's API, by registering the workflow version, creating the run and starting it. A workflow that uses child workflows SHALL be refused, with the reason in the bridge's log.

#### Scenario: Triage run for issue 42

- **WHEN** the bridge starts `triage` for issue 42
- **THEN** the run Fabro creates uses the files of natea/newenglandmusic's `.fabro/workflows/triage/` on the default branch, environment `daytona`, target natea/newenglandmusic, the five inputs from issue 42 and the label `issue=42`

#### Scenario: Test branch from configuration

- **WHEN** `FABRO_WORKFLOW_REF` is set to `try-triage` and the bridge starts `triage` for issue 42
- **THEN** the workflow files are read from natea/newenglandmusic at `try-triage`, and the run's target is `try-triage` at its head commit

#### Scenario: Build run for issue 14

- **WHEN** the bridge starts `build` for issue 14, whose G2 is recorded by commit `abc123` on `change/export-venues-csv`
- **THEN** the workflow files come from the default branch, the run's target is `change/export-venues-csv` at `abc123`, and its inputs are the five from issue 14 and `change_name` `export-venues-csv`

#### Scenario: Build run with a test branch

- **WHEN** `FABRO_WORKFLOW_REF` is set to `change/add-build-workflow` and the bridge starts `build` for issue 14
- **THEN** the workflow files are read from `change/add-build-workflow`, and the run's target is still `change/export-venues-csv` at its G2 commit

#### Scenario: Issue text that looks like a value

- **WHEN** issue 42's title is `2026-11-01` and it has no comments
- **THEN** the run's `issue_title` input is the text `2026-11-01` and its `issue_thread` input is the text `[]`

#### Scenario: A workflow with child workflows

- **WHEN** natea/newenglandmusic's `triage` workflow refers to a child workflow
- **THEN** the bridge starts no run, and reports it as a run that could not start

#### Scenario: The same workflow as the CLI would send

- **WHEN** the bridge registers natea/newenglandmusic's `hello` workflow
- **THEN** Fabro gives it the same workflow version ID that `fabro run natea/newenglandmusic:hello` registers

#### Scenario: Build run with a picked design

- **WHEN** the bridge starts `build` for issue 26, whose pick is `c`
- **THEN** its inputs are the five from issue 26, `change_name` `add-band-discovery-swipe` and `picked_design` `c`

#### Scenario: Revision run for issue 26

- **WHEN** the bridge starts a revision for issue 26, whose draft branch `change/add-band-discovery-swipe` is at `def456`, with `FABRO_WORKFLOW_REF` unset
- **THEN** the workflow files are `.fabro/workflows/spec/` from the default branch, the run's target is `change/add-band-discovery-swipe` at `def456`, and its inputs are the five from issue 26, `change_name` `add-band-discovery-swipe`, `feedback` and `revision_scope` `proposal`

### Requirement: Missed events are caught up on start

When the bridge starts, it SHALL handle each open issue, not pull request, as if its missed events had just arrived: triage for one opened by an intake user that has no state label, and clarify for one in `state:needs-info` whose latest comment is an unhandled intake user's reply, following the rules above. It SHALL also start any run it had recorded as created but not started when it stopped.

#### Scenario: Issue opened while the bridge was down

- **WHEN** the bridge starts and issue 43, opened by Sam, has no state label
- **THEN** it labels issue 43 `state:triage` and starts a `triage` run for it

#### Scenario: Reply written while the bridge was down

- **WHEN** the bridge starts and issue 42, labelled `state:needs-info`, ends with an unhandled reply from Alex
- **THEN** it starts a `clarify` run for issue 42

#### Scenario: Catch-up skips pull requests and busy issues

- **WHEN** the bridge starts and the open list holds a pull request with no state label, and issue 44 in `state:needs-info` whose run hasn't finished
- **THEN** it starts no run for either

#### Scenario: A run created but not started

- **WHEN** the bridge stopped after recording a triage run for issue 45 as created and before starting it
- **THEN** on its next start the bridge starts that run, and creates no second one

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

### Requirement: Missed approvals are caught up on start

When the bridge starts, it SHALL take as G2 each open issue in `state:spec-review` whose latest comment is the owner's `/approve`, not yet handled, as if the webhook had arrived.

#### Scenario: Approved while the bridge was down

- **WHEN** the bridge starts and issue 14, in `state:spec-review` with a published draft, no `needs-design` label and no sketches, has Nate's `/approve` as its latest comment, not yet handled
- **THEN** the bridge records G2 for issue 14, moves it to `state:building` and starts its build

### Requirement: A missed approval in another state is refused on start

When the bridge starts, an owner's `/approve` that is the latest comment on an open issue in a state other than `spec-review`, not yet handled, SHALL get the same plain refusal as from the webhook, and SHALL never be taken as a reply.

#### Scenario: An approval on an issue waiting for information

- **WHEN** the bridge starts and an issue in `state:needs-info` has Nate's `/approve` as its latest comment, not yet handled
- **THEN** the bridge starts no `clarify` run, and replies that there is no proposal waiting for confirmation

### Requirement: An approval left partway is logged on start

When the bridge starts, each open issue in `state:spec-review` whose latest comment is the owner's handled `/approve`, with no G2 recorded, SHALL be logged with the advice to approve again.

#### Scenario: An approval that stopped partway

- **WHEN** the bridge starts and issue 14, in `state:spec-review`, has Nate's handled `/approve` as its latest comment but no G2 recorded
- **THEN** the bridge starts nothing and logs that Nate should approve issue 14 again

### Requirement: A G2 left partway is finished on start

When the bridge starts, it SHALL finish the G2 of each open issue still in `state:spec-review` with a G2 recorded: it moves the issue, and starts its build if it moved to `building`.

#### Scenario: Stopped after recording G2

- **WHEN** the bridge starts and issue 14 is in `state:spec-review` with a G2 recorded
- **THEN** the bridge moves issue 14 to `state:building` and starts its build, adding no second G2 commit

### Requirement: Builds are caught up on start

When the bridge starts, it SHALL start a `build` run for each open issue in `state:building` with a G2 recorded, no build attempt and no unfinished run. It SHALL log each issue with a build attempt but no build run, with the retry command, and each issue whose build's work is on its draft branch with no pull request recorded, with the republish command.

#### Scenario: Stopped before the build started

- **WHEN** the bridge starts and issue 14 is in `state:building` with a G2 recorded and no build attempt
- **THEN** the bridge starts one `build` run for it

#### Scenario: Build attempt already used

- **WHEN** the bridge starts and issue 14 is in `state:building` with a build attempt recorded, no unfinished run and no build work published
- **THEN** the bridge starts no run and logs the retry command for issue 14

#### Scenario: Published with no pull request

- **WHEN** the bridge starts and issue 14's build was fast-forwarded onto its draft branch, with no pull request recorded
- **THEN** the bridge starts no run and logs the republish command with the build run's ID

#### Scenario: Building by hand

- **WHEN** the bridge starts and an issue is in `state:building` with no G2 recorded, because Nate set the label by hand
- **THEN** the bridge starts no run

### Requirement: Catch-up also runs every 5 minutes

While the bridge runs, it SHALL repeat its catch-up every 5 minutes, as on start, so an event whose webhook GitHub couldn't deliver is still handled. A repeat SHALL NOT overlap a poll of runs or another repeat.

#### Scenario: A comment whose webhook timed out

- **WHEN** Nate comments on issue 26, a waiting draft in `state:spec-review`, and GitHub's delivery of that comment times out
- **THEN** within the next repeat after the comment is 2 minutes old, the bridge takes it as feedback and starts a revision run carrying it

### Requirement: A repeat leaves new events to their webhooks

A catch-up repeat SHALL leave alone any comment or issue less than 2 minutes old, which its webhook may still be handling.

#### Scenario: A new comment is left to its webhook

- **WHEN** a repeat runs 30 seconds after Alex's comment on a waiting draft, before its webhook was handled
- **THEN** the repeat leaves that comment alone, and its webhook starts the one revision

#### Scenario: An issue whose webhook timed out

- **WHEN** Sam opens issue 47 and GitHub's delivery of it times out
- **THEN** a repeat once the issue is 2 minutes old labels it `state:triage` and starts its `triage` run

### Requirement: Some catch-up steps run only on start

A catch-up repeat SHALL skip the task-tracking sync and giving unassigned issues their holder.

#### Scenario: An unassigned issue stays unassigned

- **WHEN** Nate unassigns issue 26 while it is in `state:spec-review`
- **THEN** no repeat assigns it again

### Requirement: Retry hints are logged once

A log line from catch-up asking Nate to retry an issue SHALL be written once per issue and kind while the bridge runs, not on every repeat.

#### Scenario: A retry hint logged once

- **WHEN** issue 30 has a spec attempt but no spec run, through several repeats
- **THEN** the log asks Nate to retry issue 30 once
