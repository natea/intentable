# sandbox-limits Specification

## Purpose
Make sure every Daytona sandbox the bridge's Fabro server starts stops and is deleted on its own, so nothing is left running and billing your organization overnight. The bridge gives each such sandbox limits that Daytona enforces itself, and deletes a run's sandbox once the run has succeeded.

## Requirements

### Requirement: Only this Fabro server's sandboxes are touched

The bridge SHALL limit and delete only sandboxes labelled `sh.sandbox-driver.managed=true` whose `petri.run` label names a run its own Fabro server knows, so Fabro sandboxes that others in your organization start are left alone. When the server can't say whether it knows a run, the bridge SHALL skip that sandbox until its next check. It SHALL read every page of Daytona's sandbox list, and SHALL skip sandboxes whose state is `error`, `destroying` or `destroyed`.

#### Scenario: A sandbox Fabro doesn't manage

- **WHEN** the organization has a sandbox without the label
- **THEN** the bridge changes nothing on it

#### Scenario: Another Fabro server's sandbox

- **WHEN** a sandbox has the label, and its `petri.run` names a run the bridge's Fabro server answers 404 for
- **THEN** the bridge changes nothing on it

#### Scenario: Fabro doesn't answer about a sandbox's run

- **WHEN** the bridge's Fabro server answers 503 for a sandbox's `petri.run`
- **THEN** the bridge changes nothing on that sandbox at this check

#### Scenario: More sandboxes than one page

- **WHEN** Daytona returns the server's sandboxes over two pages
- **THEN** the bridge limits the sandboxes on both pages

#### Scenario: A sandbox being destroyed

- **WHEN** one of the server's sandboxes is in state `destroying`
- **THEN** the bridge makes no request for it

### Requirement: Every sandbox gets three limits

Within two minutes of one of its Fabro server's sandboxes appearing, the bridge SHALL give it:
- an idle stop: auto-stop set to the idle limit when it is 0 (off) or longer than the idle limit;
- a delete delay: auto-delete set to the delete delay when none is set, a negative value counting as none;
- a lifetime: a deadline the lifetime that applies to it from now, when it has no deadline or its deadline is later than that. The build lifetime applies to the sandbox of a `build` run the bridge started; the lifetime applies to every other sandbox.

An archived sandbox SHALL get the lifetime that applies to it, and nothing else.

#### Scenario: A new sandbox from Fabro

- **WHEN** a sandbox has auto-stop 0, no auto-delete and no deadline, and the limits are the defaults
- **THEN** the bridge sets auto-stop to 30 minutes, auto-delete to 60 minutes and a lifetime of 180 minutes

#### Scenario: A build run's sandbox

- **WHEN** the sandbox of a `build` run the bridge started has no deadline, and the limits are the defaults
- **THEN** the bridge sets its lifetime to 360 minutes, and its idle stop and delete delay as for any sandbox

#### Scenario: A build started by hand

- **WHEN** Nate starts `build` by hand, so the bridge has no record of the run
- **THEN** its sandbox gets the lifetime, not the build lifetime

#### Scenario: A longer idle stop is lowered

- **WHEN** a sandbox has auto-stop 120 and the idle limit is 30
- **THEN** the bridge sets its auto-stop to 30

#### Scenario: A negative auto-delete

- **WHEN** a sandbox's auto-delete is -1
- **THEN** the bridge sets it to the delete delay

#### Scenario: A stopped sandbox

- **WHEN** a stopped sandbox has no auto-delete
- **THEN** the bridge sets its auto-delete, so Daytona deletes it

#### Scenario: An archived sandbox

- **WHEN** an archived sandbox has no deadline
- **THEN** the bridge sets its lifetime and makes no other request for it

### Requirement: Runs the bridge didn't start are covered

The limits SHALL apply to every sandbox of the bridge's Fabro server, including those of runs Nate starts by hand and those kept with `--preserve-sandbox`.

#### Scenario: A preserved sandbox

- **WHEN** Nate starts `hello` by hand with `--preserve-sandbox`
- **THEN** its sandbox gets the three limits

### Requirement: Limits are never extended

The bridge SHALL make no change a sandbox doesn't need. An auto-stop that is on and at or below the idle limit, an auto-delete already set, or a deadline no later than the lifetime that applies to the sandbox from now SHALL stay as it is, so the bridge never lengthens a sandbox's life.

#### Scenario: A sandbox that already has its limits

- **WHEN** a sandbox has auto-stop 30, auto-delete 60 and a deadline an hour away
- **THEN** the bridge makes no request for it

#### Scenario: A build sandbox's deadline is kept

- **WHEN** the sandbox of a `build` run the bridge started has auto-stop 30, auto-delete 60 and a deadline 300 minutes away, and the limits are the defaults
- **THEN** the bridge makes no request for it

### Requirement: A succeeded run's sandbox is deleted

When a run the bridge started has succeeded, the bridge SHALL delete the sandboxes labelled with that run's ID, after handling the run's result. The sandbox of a run that failed or died SHALL be left to its limits, so Nate can look at it before Daytona deletes it.

#### Scenario: Triage finishes

- **WHEN** a triage run for issue 42 succeeds and the bridge has handled its result
- **THEN** the bridge deletes the sandbox labelled with that run's ID

#### Scenario: A failed run's sandbox

- **WHEN** a triage run for issue 42 fails
- **THEN** the bridge doesn't delete its sandbox

#### Scenario: The sandbox is already gone

- **WHEN** a run succeeds and Daytona has no sandbox labelled with its ID
- **THEN** the bridge logs nothing about it and carries on

### Requirement: The limits are settings

The idle limit, the delete delay, the lifetime and the build lifetime SHALL default to 30, 60, 180 and 360 minutes, and SHALL be read from the bridge's settings when set there (`SANDBOX_IDLE_MINUTES`, `SANDBOX_DELETE_MINUTES`, `SANDBOX_LIFETIME_MINUTES` and `SANDBOX_BUILD_LIFETIME_MINUTES`). A value that isn't a whole number of minutes from 1 to 1440 SHALL stop the bridge from starting, with an error naming the setting.

#### Scenario: A longer lifetime for previews

- **WHEN** the settings set the lifetime to 1440 minutes
- **THEN** new sandboxes get a lifetime of 1440 minutes

#### Scenario: A longer build lifetime

- **WHEN** the settings set the build lifetime to 600 minutes
- **THEN** new build runs' sandboxes get a lifetime of 600 minutes, and other sandboxes keep 180

#### Scenario: A bad setting

- **WHEN** the settings set the idle limit to `0`
- **THEN** the bridge doesn't start, and its error names the idle limit

#### Scenario: A bad build lifetime

- **WHEN** the settings set the build lifetime to `2000`
- **THEN** the bridge doesn't start, and its error names the build lifetime

### Requirement: The Daytona key stays private

The bridge SHALL use a Daytona API key of its own, from its settings, separate from the key in Fabro's vault. It SHALL send the key only in a request header, and SHALL NOT print it. A missing key SHALL stop the bridge from starting, with an error naming the setting.

#### Scenario: No key in the settings

- **WHEN** the settings have no Daytona key
- **THEN** the bridge doesn't start, and its error names the setting

#### Scenario: The key never appears in output

- **WHEN** Daytona refuses a request
- **THEN** nothing the bridge logs contains the key

### Requirement: Failures are logged and retried

When Daytona refuses a change for one sandbox, the bridge SHALL still handle the others, and SHALL log which sandbox and which change failed. When Daytona's sandbox list can't be read, the bridge SHALL log it and try again at the next check. When there is nothing to change, it SHALL log nothing. Checking sandboxes SHALL NOT delay the bridge's checks on its runs.

#### Scenario: Daytona refuses one sandbox

- **WHEN** Daytona answers an error for the first of two new sandboxes
- **THEN** the second still gets its limits, and the log names the first and the limit that failed

#### Scenario: The list can't be read

- **WHEN** Daytona's sandbox list answers 503
- **THEN** the bridge logs it and checks again two minutes later

#### Scenario: Nothing to do

- **WHEN** every sandbox already has its limits
- **THEN** the bridge logs nothing
