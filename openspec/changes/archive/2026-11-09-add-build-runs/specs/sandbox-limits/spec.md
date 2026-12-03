## MODIFIED Requirements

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

### Requirement: Limits are never extended

The bridge SHALL make no change a sandbox doesn't need. An auto-stop that is on and at or below the idle limit, an auto-delete already set, or a deadline no later than the lifetime that applies to the sandbox from now SHALL stay as it is, so the bridge never lengthens a sandbox's life.

#### Scenario: A sandbox that already has its limits

- **WHEN** a sandbox has auto-stop 30, auto-delete 60 and a deadline an hour away
- **THEN** the bridge makes no request for it

#### Scenario: A build sandbox's deadline is kept

- **WHEN** the sandbox of a `build` run the bridge started has auto-stop 30, auto-delete 60 and a deadline 300 minutes away, and the limits are the defaults
- **THEN** the bridge makes no request for it
