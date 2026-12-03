## MODIFIED Requirements

### Requirement: Run start is reported

When the bridge starts a run for an issue, it SHALL comment on the issue in plain words that the agent is looking at it, naming the workflow, with a link to the run for Nate, who can open Fabro. The link SHALL start with the run link address in the bridge's settings, which is Fabro's web UI as Nate reaches it over the tailnet, not the address the bridge uses to reach the Fabro server.

#### Scenario: Triage starts

- **WHEN** the bridge starts a `triage` run for issue 42
- **THEN** issue 42 gets a comment that triage started, with the run's link marked as Nate's

#### Scenario: The link uses the web address

- **WHEN** the settings give the run link address as `https://spark.example.ts.net:8444` and the bridge reaches Fabro at `http://127.0.0.1:32276`
- **THEN** the run's link in the comment starts with `https://spark.example.ts.net:8444/runs/`

### Requirement: A run that could not start is reported

When the workflow's files can't be read from GitHub, the bridge refuses the workflow, or the Fabro server refuses, can't be reached or fails while registering the workflow, creating the run or starting it, the bridge SHALL:
- comment on the issue in plain words that the agent couldn't start and Nate will look at it;
- leave the issue's state as it was before the attempt;
- forget the delivery, so a redelivery retries it;
- never start later a run that Fabro created for the attempt.

#### Scenario: Run could not start

- **WHEN** Fabro refuses to create a `triage` run for issue 42
- **THEN** issue 42 gets that comment and loses the `state:triage` the bridge added for the attempt

#### Scenario: The workflow is missing

- **WHEN** natea/newenglandmusic has no `.fabro/workflows/triage/` and an intake user opens issue 42
- **THEN** issue 42 gets that comment and loses `state:triage`

#### Scenario: Fabro can't be reached

- **WHEN** the Fabro server isn't answering and an intake user opens issue 42
- **THEN** issue 42 gets that comment and loses `state:triage`, and a redelivery of the event tries again

#### Scenario: Start refused after the run was created

- **WHEN** Fabro creates a `triage` run for issue 42 and then refuses to start it
- **THEN** issue 42 gets that comment and loses `state:triage`, and the bridge never starts that run
