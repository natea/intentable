## Context

See proposal.md for why. What the design rests on, checked on 2 November 2026:

- **The Spark** (raw probe in the review notes):
  - `spark-ca4b`, Ubuntu 24.04.4 on aarch64; user `natea`, in the `docker` group;
  - Docker, git, Node and Tailscale 1.102.2 installed; no Bun and no Fabro;
  - lingering is off for `natea`;
  - port 8787 is in use, and 32276, 8790, 8443 and 8444 are free;
  - Tailscale serves `https://spark.example.ts.net/` (port 443) to the tailnet only, proxying `127.0.0.1:8642`, which this change must leave alone;
  - 112 of 121 GB of memory are in use by other work.
- **Fabro's documentation** (Deployment, Self-host with Docker, Railway, Security):
  - the server should run in a container under Docker Compose, with one replica, a persistent `/storage` and a pinned version;
  - integration secrets go in its vault, and only startup secrets such as `FABRO_DEV_TOKEN` in the environment;
  - it serves plain HTTP and should stay on a private network;
  - Tailscale Services can't receive GitHub webhooks, but Funnel can.
  - The Railway guide says the arm64 image is "not currently usable", although the registry lists linux/arm64 for both `nightly` and `0.400.0-nightly.0`.
- **Fabro's releases** include `fabro-aarch64-unknown-linux-gnu` for 0.400.0-nightly.0, the version the Mac runs. The image runs `fabro server start --foreground --bind 0.0.0.0:$PORT`, and the server's external address is set by `--web-url` at install.
- **Fabro's source** (shallow clone at 9d96890):
  - `fabro run` registers the workflow's version or versions, posts one run intent and starts the run (`lib/apps/fabro-cli/src/commands/run/create.rs`).
  - **The package:** the entrypoint is the graph file, and every key is a path from the repository root, such as `.fabro/workflows/hello/workflow.fabro`. It holds the graph, `workflow.toml` and the files they refer to (`fabro-manifest/src/workflow_bundler.rs`, `workflow_version_collector.rs`). The server refuses a package whose `workflow.toml` names another graph than the entrypoint, or that lacks a file the workflow refers to (422). Files nothing refers to are allowed, but change the version ID.
  - **The run intent:** holds the version ID, a target tagged `kind: "git"` with `repo`, `branch` and `sha`, `environment_id`, and `args` (inputs, labels, model, provider, dry run, auto-approve, preserve sandbox). Unknown fields are refused. With no branch given, the CLI fills in the default branch and its head itself.
  - **Settings:** the CLI warns that settings in `project.toml` and `settings.toml` are not sent.
  - **Statuses:** a created run is `submitted`, and starting a run that isn't `submitted` answers 409.
  - **The web address:** Fabro's canonical-host redirect skips `/api/*` and `/health`.
- **Daytona's API** (OpenAPI spec):
  - `GET /api/sandbox` filters by labels and pages with a cursor;
  - `POST /api/sandbox/{id}/autostop/{minutes}` (0 turns it off);
  - `.../autodelete/{minutes}` (negative turns it off, 0 deletes on stopping);
  - `.../ttl/{minutes}`, re-anchored from now, which destroys the sandbox even if stopped or archived;
  - `DELETE /api/sandbox/{id}`;
  - the scopes `write:sandboxes` and `delete:sandboxes`.

  Fabro's sandboxes carry `sh.sandbox-driver.managed: true` and `petri.run: <run id>`.
- **The bridge's store** runs in WAL mode. On the Mac, `bridge.db-wal` currently holds changes not yet in `bridge.db`.

## Goals / Non-Goals

**Goals:**
- One bridge, and one way of starting runs, that works on the Spark now and on Render or Railway later. The settings it reads from a file on the Spark it reads from the environment there.
- Each step of the cutover can be checked before the next. The Mac stays the fallback until the Spark has handled a real issue.

**Non-Goals:**
- High availability: one Spark, one bridge, one Fabro server.
- Backups of Fabro's run history. The bridge's database is copied once, at cutover.
- Child workflows, which no planned workflow uses.
- Any change to how nycnoise's workflows behave, beyond the rule on where their files live (below).

## Decisions

**The Spark first, Render or Railway later (Nate's decision, 2 November 2026).** The Spark is a test host. The requirements "The bridge needs no Mac and no Fabro command" and "Settings come from the file or the environment" keep the bridge free of it. The move to Render or Railway still needs its own change, for the service and the Fabro deployment.

**The webhook on the Spark's own Funnel (Nate's decision, 2 November 2026), on port 8443 (agent's decision).**
- Port 443 already serves another tailnet-only service at `/`, and putting Funnel there would publish it to the internet. Funnel only allows ports 443, 8443 and 10000.
- Funnel sends the whole of port 8443 to the bridge, which answers only `/webhook` and `/health` (`ok`). A path-mapped route was the alternative. It needs a check of how Tailscale rewrites the path, and gains nothing, because `/health` says nothing.
- The route is turned on at cutover, not at setup. The only earlier Funnel use is task 1.1's check that Funnel is allowed, which is undone with `tailscale funnel --https=8443 off`, never `reset`, which would also remove the 443 route.
- On Linux, `tailscale serve` and `funnel` need root or `tailscale set --operator=natea`. The setup checks for this, and setting the operator is Nate's step.

**Fabro's web UI on the tailnet at port 8444 (agent's decision).**
- `tailscale serve --bg --https=8444 http://127.0.0.1:32276` makes it reachable from Nate's devices only.
- The server's external address is `https://spark.example.ts.net:8444`: `FABRO_WEB_URL` in the container on the image route, `--web-url` at install on the binary route. Its links and host checks then match that address. Nate installs it through its install page at that address, with his GitHub token.
- The bridge's setting `RUN_LINK_BASE` makes its run links match too. It is named apart from Fabro's own `FABRO_WEB_URL`, so the two don't get confused when both become platform variables.
- Alternatives:
  - a Tailscale Service, as Fabro's guide shows, needs a service definition in the tailnet's admin console;
  - binding Fabro to the tailnet address skips HTTPS.

**Docker Compose if the arm64 image works, the native binary under systemd if not (agent's decision, following Nate's request to check Fabro's documented way first).** Task 1.2 runs `ghcr.io/fabro-sh/fabro:0.400.0-nightly.0` on the Spark, and checks that the server answers and accepts a dry run of `hello`.
- **If it works:** `deploy/spark/compose.yaml` runs it with:
  - a named volume for `/storage`;
  - `restart: unless-stopped`;
  - port 32276 bound to `127.0.0.1`;
  - no Docker socket, since all our sandboxes are on Daytona;
  - `FABRO_DEV_TOKEN` pre-set from `~/.intentable/fabro.env`, mode 600 and owned by `natea`.

  That file holds the line `FABRO_DEV_TOKEN=<token>`, the form Compose reads. The bridge reads the token from the same file through `FABRO_DEV_TOKEN_FILE`, which accepts either a raw token or that one line. The token then doesn't change when the container is recreated, and doesn't sit in a root-owned volume.
- **If it doesn't:** `deploy/spark/fabro.service`, a systemd user unit, runs `fabro server start --foreground --bind 127.0.0.1:32276` from the release binary in `~/.local/bin`, with `Restart=on-failure`. The token stays in `~/.fabro/dev-token`.
- **Either way:** the `fabro` command is installed on the Spark and logged in with the dev token, for `fabro secret set` and the version-ID check.
- **The bridge** always runs as a systemd user unit, `deploy/spark/bridge.service`, under Bun, with `Restart=on-failure`, so it is started and logged one way (`journalctl --user -u bridge`). `loginctl enable-linger natea` makes user units start at boot without a login.

**The same Fabro version as the Mac (agent's decision).** 0.400.0-nightly.0, so the move changes one thing at a time. Upgrading to 0.403 is a separate step.

**Start runs over the API (Nate's request, 2 November 2026, to confirm no capability is lost; he then asked for this proposal).** The bridge makes the CLI's three calls itself.
1. **Read the workflow.** It looks up the head commit of `FABRO_WORKFLOW_REF` when that is set, or else of the default branch, then lists `.fabro/workflows/<workflow>/` at that commit through GitHub's contents API, and reads every file in the folder, recursing, as raw text.
   - **The package:** keys are paths from the repository root. The entrypoint is the graph `workflow.toml` names, by default `workflow.fabro` in the same folder.
   - **A new rule in the workflow contract:** a workflow keeps the files it refers to inside its own folder. A file referred to from elsewhere is missing from the package, and Fabro's 422 reports it as a run that couldn't start.
   - **What differs from the CLI:** the CLI packages only the files the workflow refers to. Sending the whole folder gives the same version ID when the folder holds only those, as `hello`'s does. The scenario "The same workflow as the CLI would send" checks it live on `hello`, as task 7.2, since a unit test would have to restate Fabro's hashing.
2. **Register it.** The bridge posts `{entrypoint, files, workflow_dependencies: {}}` to `/workflow-versions`, and takes `workflow_version_id` from the answer.
   - **Child workflows:** a graph naming one (`stack.child_workflow`) is refused before posting. Registering children first is the one thing the CLI does that the bridge won't, and no planned workflow uses them.
3. **Create the run, and start it.**
   - It posts the run intent: `workflow_version_id`, target `{kind: "git", repo: "natea/newenglandmusic", branch, sha}`: the same branch and commit the workflow was read from. A test branch set in `FABRO_WORKFLOW_REF` is therefore tested whole, its workflows and its code together (Nate's decision, 2 November 2026); without it, a test branch's workflows would run against `main`'s code, `environment_id: "daytona"`, and `args` with the five inputs as JSON strings and the label.
   - It records the run as created, with started set to 0, posts `/runs/{id}/start`, then sets started to 1 and posts the "agent is looking" comment. A 409 from start means it had already started, which counts as started.
   - **A refusal, or no answer:** a refusal from any step, an unreachable server, or a 5xx is a run that couldn't start. Errors from `fetch` and from the GitHub client are turned into that failure, as `fabro`'s exit status was before. If the run was already created, its record is marked finished, so nothing starts it later. The submitted run stays in Fabro, never started, which costs nothing because it has no sandbox.
   - **A crash:** only a crash between creating and starting leaves a record at started 0, and catch-up starts those.

`fabro.ts`, `tomlString`, `runIdFrom` and the test kit's stub `fabro` command are deleted. `RunStartError` and `RunInputs` move to `fabro-api.ts`.

**The bridge limits sandboxes (agent's decision; it replaces the launchd job Nate turned down).**
- **Every two minutes,** on a timer of its own, separate from the 10-second run poll, it lists sandboxes labelled `sh.sandbox-driver.managed=true`. For each one whose `petri.run` its Fabro server knows (`GET /runs/{id}` answers 200), it applies the three limits. A 404 means another server's sandbox. Any other answer, or no answer, skips the sandbox until the next check.
- **Only the Spark server's runs.** A Daytona organization can be shared, so the bridge leaves alone Fabro sandboxes that anyone else, or the Mac's server, starts. Sandboxes the Mac's server left behind aren't the Spark's, so Nate deletes any that remain by hand, after the agent checks your organization's Daytona dashboard for what is still there.
- **The settings:**
  - defaults of idle 30, delete 60 and lifetime 180 minutes, as in the draft;
  - a lifetime later than the setting is shortened, because Daytona re-anchors a lifetime from the moment it is set, so setting it again can only shorten it;
  - archived sandboxes get only the lifetime.
- **Deleting after a run:** once a run the bridge started has succeeded and its result is handled, the bridge deletes the run's sandboxes. Failed and dead runs keep theirs until the limits end them, so Nate can look first.
- **Alternatives:**
  - deletion alone wouldn't cover the bridge being down, or runs it didn't start;
  - limiting every Fabro sandbox in the organization would reach other people's work.

**Settings from a private file or the environment (agent's decision, so Render or Railway need no code change for settings).**
- The bridge reads `~/.intentable/bridge.env` when it exists, and otherwise its own environment. That is how a platform hands over secret variables.
- The settings file must not be readable by its group or by others (the `044` bits clear; `chmod 600` is the fix the error names), or the bridge doesn't start.
- The new settings:
  - `PORT`, default 8790;
  - `FABRO_SERVER`, default `http://127.0.0.1:32276`;
  - `RUN_LINK_BASE`, default `FABRO_SERVER`;
  - `FABRO_DEV_TOKEN`, or `FABRO_DEV_TOKEN_FILE`, default `~/.fabro/dev-token`;
  - `DAYTONA_API_KEY`;
  - `SANDBOX_IDLE_MINUTES`, `SANDBOX_DELETE_MINUTES` and `SANDBOX_LIFETIME_MINUTES`.
- `GITHUB_TOKEN` gains Contents: Read.
- The startup log line names the intake list, as it does now. It never names a secret, token or key.

**A Daytona key of its own (agent's decision).** It is created in your organization with `write:sandboxes` and `delete:sandboxes` only, apart from the key in Fabro's vault. Keychain storage was a Mac-only choice.

**Secrets reach the Spark without passing through the chat.**
- Nate copies the existing `bridge.env` with `scp -p` and sets mode 600.
- He adds the new Daytona key in an editor on the Spark, or with `read -s` appended to the file.
- He sets the vault secrets with `fabro secret set NAME`, which prompts.
- The setup script never takes or prints a secret.

**Testing.**
- Every scenario but one has a `bun test` case. The exception is "The same workflow as the CLI would send", which is task 7.2's live check.
- The test kit's fake server grows:
  - fake Fabro routes (workflow versions, runs, start, run lookup);
  - fake GitHub contents routes;
  - a fake Daytona API.
- The request handler and the address the server binds move out of `main()`, so the tests call the code production runs. The scenario "No `fabro` command on the host" runs with an empty `PATH`.
- Tests read the service definitions and scripts.
- The live checks run on the Spark through a check script that calls the bridge's own start and sandbox code, with no webhook and no catch-up. The bridge service stays stopped until cutover.

## Risks / Trade-offs

- **The Spark is busy with other work, and its memory is nearly full.** → Fabro and the bridge are small next to it. If the Spark runs out of memory, the services restart, and catch-up covers missed events.
- **Funnel may not be allowed for the Spark,** or `natea` may not be Tailscale's operator. → Task 1.1 checks both first, and the fixes are Nate's steps in the admin console and with `sudo`.
- **The bridge's package might still differ from the CLI's.** → The live comparison runs before cutover, and the Mac keeps running until then.
- **A workflow file referred to from outside its folder** makes the run fail to start. → The workflow contract says so, and the failure names the missing file in the bridge's log.
- **A run waiting on Alex or Sam for over 30 minutes has its sandbox stopped** by the idle limit. → This is Nate's open question 1, and `question-relay` is the capability it affects. With the agent's recommended answer, triage and clarify end with the question as their result, so no run waits. Otherwise the limits are settings.
- **A run Fabro created, whose ID the bridge never recorded** because it crashed in between, stays `submitted` in Fabro. → It never gets a sandbox. Catch-up starts a fresh run for the issue, as for any missed event.
- **Two bridges during cutover** could each handle a delivery. → The Spark's bridge service stays stopped until the Mac's has stopped and its database is copied. The webhook moves only after that.
- **The bridge database copy could miss recent changes.** → The copy is made with `sqlite3 bridge.db '.backup bridge-cutover.db'` after the Mac's bridge stops. That file is what goes to the Spark, and it's also the rollback copy.
- **Rows copied from the Mac** could point at Mac runs the Spark's Fabro doesn't know. → The cutover checks that no run is unfinished and no question unanswered (`SELECT count(*) FROM runs WHERE finished=0`, `... FROM questions WHERE answered=0`) before copying.
- **The Mac's Fabro run history stays on the Mac.** → The bridge only needs its own database.

## Migration Plan

1. Prepare the Spark:
   - Tailscale operator and the Funnel check;
   - Fabro, by whichever route the image check chooses, and the `fabro` command logged in;
   - Bun and lingering;
   - `~/.intentable/` and the tailnet route for Fabro's web UI.
2. Nate's steps:
   - set the vault secrets on the Spark's server with `fabro secret set NAME`;
   - create the Daytona key;
   - add Contents: Read to the bridge's token;
   - copy and extend `bridge.env`.

   Then push nycnoise's `daytona` environment with `bin/fabro-environment`, run on the Spark, where its dev token is.
3. Run the live checks with the check script, the bridge service stopped, and the Mac still handling the webhook.
4. Cutover, with Nate's go-ahead:
   - record the repository webhook's current URL;
   - stop the Mac's bridge;
   - check that no run is unfinished and no question unanswered;
   - back up its database and copy the backup to the Spark;
   - start the Spark's bridge, which catches up;
   - turn on its Funnel route;
   - change the webhook's URL;
   - check GitHub's ping gets a 202.
5. After the Spark has handled a real issue, and with Nate's go-ahead, stop the Mac's Funnel and Fabro server.

**Rollback:** point the webhook back at the recorded Mac URL, then start the Mac's Fabro server and bridge, with the backup taken at cutover. Issues handled on the Spark since then could be handled again, so rolling back is for the first day only.

## Open Questions

- Nate's question 1 from the sandbox-limits review: do triage and clarify end with their question as the run's result (the agent's recommendation), or wait at a human gate with longer limits? It changes only the limit settings and the nycnoise workflows, not this design.
