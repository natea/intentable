# bridge-hosting Specification

## Purpose
Keep the bridge and its Fabro server running on a host other than Nate's laptop, the DGX Spark first and Render or Railway later, so Alex and Sam's issues are handled whether or not Nate's Mac is awake, with only the bridge reachable from the internet.

## Requirements

### Requirement: The services survive failures and reboots

The repository SHALL include service definitions for the bridge and the Fabro server on the Spark. Each SHALL restart after it exits with a failure, and SHALL start when the Spark boots, with nobody logged in.

#### Scenario: The service definitions

- **WHEN** the tests read the bridge's and Fabro's service definitions and the setup script
- **THEN** each service restarts on failure and starts at boot, and the setup script keeps `natea`'s services running without a login

### Requirement: Only the bridge is public

The bridge SHALL listen on `127.0.0.1` only, on the port in its settings, 8790 by default, and SHALL answer only `/webhook` and `/health`, where `/health` answers `ok` and nothing else. The only public address SHALL be a Tailscale Funnel route from the Spark's port 8443 to the bridge, turned on at cutover. The Fabro server SHALL listen on `127.0.0.1` only, and be reached from Nate's devices through the tailnet, never through Funnel.

#### Scenario: The default port

- **WHEN** the bridge's settings name no port
- **THEN** it listens on `127.0.0.1:8790`

#### Scenario: The Funnel route

- **WHEN** the tests read the setup script and the cutover script
- **THEN** the setup script turns on no Funnel route and serves Fabro's web UI to the tailnet only, and the cutover script's only Funnel route sends port 8443 to the bridge's port

#### Scenario: Other paths on the public address

- **WHEN** a request for any path but `/webhook` or `/health` reaches the bridge
- **THEN** it answers 404

### Requirement: The settings file is private

The bridge SHALL refuse to start when its settings file can be read by anyone but its owner, naming the file and `chmod 600`. It SHALL never print the webhook secret, a token or a key.

#### Scenario: A settings file others can read

- **WHEN** `~/.intentable/bridge.env` has mode 644, or mode 640
- **THEN** the bridge exits with an error that names the file and `chmod 600`, without starting

### Requirement: Settings come from the file or the environment

The bridge SHALL read its settings from `~/.intentable/bridge.env` when that file exists, and otherwise from its environment, so the same bridge runs on the Spark with a file and on Render or Railway with the platform's secret variables. Fabro's dev token SHALL come from the setting `FABRO_DEV_TOKEN`, or else from the file that `FABRO_DEV_TOKEN_FILE` names, `~/.fabro/dev-token` by default.

#### Scenario: Settings from the environment

- **WHEN** there is no `~/.intentable/bridge.env`, and the environment holds every required setting, including `FABRO_DEV_TOKEN`
- **THEN** the bridge starts with those settings

### Requirement: The bridge needs no Mac and no Fabro command

The bridge SHALL run with only Bun, its settings and network access to GitHub, the Fabro server and Daytona. It SHALL NOT need the `fabro` command, git, a macOS facility or Nate's own login.

#### Scenario: No `fabro` command on the host

- **WHEN** the bridge starts a run on a host with no `fabro` command on its path
- **THEN** the run starts
