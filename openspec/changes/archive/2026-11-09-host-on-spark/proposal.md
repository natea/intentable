## Why

intentable runs on Nate's MacBook: the Fabro server, the bridge and the Tailscale Funnel address GitHub sends webhooks to. When the lid is closed, Alex and Sam's issues wait, and nothing limits the Daytona sandboxes Fabro leaves running. Nate asked to move it to his DGX Spark as a test host now, and later to Render or Railway, so it must stop depending on the Mac.

## What Changes

- **Run Fabro and the bridge on the DGX Spark** (`spark.example.ts.net`, Ubuntu 24.04, arm64) as services that restart on failure and on reboot, and keep running when nobody is logged in.
  - Fabro's documented way is Docker Compose with its image. Its Railway guide says the arm64 image is "not currently usable", so the first task tries it on the Spark. If it doesn't work, Fabro's native `aarch64-unknown-linux-gnu` binary runs as a systemd user service instead.
  - The Fabro server listens on `127.0.0.1` and is reached from Nate's devices over the tailnet only, never the public internet.
- **The webhook moves to the Spark's own Tailscale Funnel** on port 8443, turned on at cutover. The Spark's existing tailnet-only address on port 443 stays as it is. The bridge moves off port 8787, which is taken on the Spark.
- **The bridge starts runs over Fabro's REST API instead of the `fabro` command.** It reads the workflow's folder from natea/newenglandmusic through GitHub's API, registers it as a workflow version, creates the run and starts it.
  - **It sends the same run intent as the CLI,** as the CLI's own source shows, and the CLI transmits no settings from `project.toml` or `settings.toml`.
  - **What is lost:** the bridge refuses workflows that use child workflows, which the CLI registers first. No planned workflow uses them.
  - **A new rule in the workflow contract:** a workflow keeps the files it refers to inside its own folder.
  - **What is gained:**
    - the bridge no longer needs the `fabro` binary, git or Nate's home directory, which a Render or Railway service won't have;
    - inputs go as JSON strings, so the TOML quoting workaround goes away;
    - a test branch set in `FABRO_WORKFLOW_REF` is also the run's target, so its workflows run against its own code (Nate's decision, 2 November 2026);
    - an unreachable Fabro or GitHub is now reported on the issue like any other start failure.
  - **BREAKING (settings):** the bridge's GitHub token also needs Contents: Read on natea/newenglandmusic.
- **The bridge reads its settings from a private file or from its environment,** so Render or Railway can give them as secret variables. It refuses a settings file other users can read.
- **The bridge limits Daytona sandboxes itself.**
  - It gives each sandbox that its own Fabro server started an idle stop, a delete delay and a lifetime. That covers runs Nate starts by hand too, and leaves other people's Fabro sandboxes in your organization alone.
  - It deletes a run's sandbox once the run has succeeded. A failed run's sandbox stays until its limits end it, so Nate can look first.
  - It uses its own Daytona key.
  - This replaces the uncommitted `add-sandbox-limits` draft and its macOS-only job, which Nate turned down.
- **Run links point at the tailnet address of Fabro's web UI,** not `127.0.0.1`, so the link in an issue comment opens for Nate.
- **A cutover:**
  - back up the bridge's database and copy it to the Spark, so intake account pins and handled replies carry over;
  - set the Fabro vault secrets again on the new server;
  - push nycnoise's `daytona` environment to it;
  - point the GitHub webhook at the Spark;
  - once the Spark has handled a real issue, stop the Mac's Fabro server and Funnel.
- **A guide** for the Spark setup and the cutover, replacing the Mac instructions in `bridge/README.md`.

Out of scope:
- moving to Render or Railway;
- the triage and clarify workflows;
- nycnoise's `[run.scm]` in `.fabro/project.toml`, which the CLI never sends, to be fixed in a nycnoise change of its own.

## Capabilities

### New Capabilities

- `bridge-hosting`: where the bridge and its Fabro server run, how they survive restarts, which address is public and which stays on the tailnet, and where the bridge's settings and secrets come from.
- `sandbox-limits`: which Daytona sandboxes the bridge limits, the limits and their settings, when it deletes a sandbox, and how it keeps its Daytona key private.

### Modified Capabilities

- `issue-intake`:
  - "Runs carry the issue and target the fork" now describes the API request, not a `fabro` command, and refuses workflows with child workflows;
  - "Missed events are caught up on start" also starts runs recorded as created but not started.
- `run-status`:
  - "A run that could not start is reported" now covers a refusal, an unreachable server or a 5xx at any of the API's three steps, and never starts the abandoned run later;
  - "Run start is reported" links to the tailnet address of Fabro's web UI.

`question-relay` keeps its requirements, but the idle limit stops the sandbox of a run that waits longer than 30 minutes for an answer. That is Nate's open question 1, in design.md.

## Impact

- **Bridge code:**
  - `bridge/src/fabro.ts` is replaced by API calls in `fabro-api.ts`, plus a workflow reader in `github.ts`;
  - new `sandboxes.ts` for Daytona;
  - `config.ts`, `main.ts` (the request handler moves out of `main()`), `bridge.ts`, `store.ts` (a run's started flag) and `status.ts`;
  - most tests, and the test kit's fakes.
- **New files:** service definitions, a setup script, a cutover script, a check script and a guide in `deploy/spark/`.
- **The workflow contract** in `docs/dictionary.md` and `bridge/README.md`: files stay in the workflow's folder, and no child workflows.
- **On the Spark:**
  - Bun, Fabro and the `fabro` command;
  - `~/.intentable/` (settings, database);
  - `~/.fabro/` or a Docker volume (Fabro's state);
  - lingering for `natea`, Tailscale operator rights, and a Funnel route on port 8443.
- **Outside the repo:**
  - a new Daytona key in your organization;
  - Contents: Read added to the bridge's GitHub token;
  - the GitHub webhook's URL changes;
  - the Mac's Fabro server and Funnel stop.
- Runs stop while the Spark is down or rebooting, as they did while the Mac slept. Catch-up picks up missed issues and replies on the next start.
