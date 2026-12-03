## 1. The Spark and Fabro's image

- [x] 1.1 On the Spark, check that `natea` may use `tailscale serve` and `funnel` (operator), and that Funnel is allowed: a throwaway `tailscale funnel --bg --https=8443 http://127.0.0.1:9`, removed straight after with `tailscale funnel --https=8443 off`. Never use `reset`; leave the route on 443 untouched. If either check fails, stop and ask Nate for `sudo tailscale set --operator=natea`, or for the `funnel` attribute in the admin console. Record the result here.
  - 2 November 2026: `natea` is not Tailscale's operator ("Access denied: serve config denied"), so Funnel couldn't be tried. Nothing was changed; the 443 route is as it was. Nate then set the operator and lingering on the Spark. The throwaway Funnel route on 8443 came up ("Available on the internet") and was removed with `--https=8443 off`; the 443 route stayed as it was. **Funnel is allowed for the Spark.**
- [x] 1.2 Run `ghcr.io/fabro-sh/fabro:0.400.0-nightly.0` (linux/arm64) on the Spark with:
  - a throwaway volume;
  - no Docker socket;
  - port 32276 bound to `127.0.0.1`;
  - `FABRO_DEV_TOKEN` from a mode-600 file.

  Check that the server starts and answers. Record which route the design takes, image or native binary, and remove the throwaway container and volume. A dry run of `hello` needs an installed server, and the install asks for Nate's GitHub token, so that check is 7.2.
  - 2 November 2026: the image is published for linux/arm64 and runs on the Spark. It stayed up with no restarts, `/health` answered 200, and it entered install mode as a fresh server does. **The design takes the image route: Docker Compose.** The throwaway container, volume and token files were removed. The image's install token appeared once in the agent's output; it was valid only for that container, on the Spark's `127.0.0.1`, and was destroyed with it.
- [x] 1.3 Add `docs/dictionary.md` entries:
  - **settings** (the bridge's settings file or environment; "configuration" kept as the older word in existing scenario names), including the **run link address** (`RUN_LINK_BASE`);
  - **Fabro sandbox**;
  - **sandbox limits** (idle stop, delete delay, lifetime);
  - **workflow version**.

  Add the new rules to **workflow contract**: files inside the workflow's folder, and no child workflows. Use these names in the code, and verify every term in this change's requirement names appears in the dictionary.

## 2. Settings

- [x] 2.1 Read settings from `~/.intentable/bridge.env` when it exists, and otherwise from the environment:
  - the dev token from `FABRO_DEV_TOKEN`, or from `FABRO_DEV_TOKEN_FILE`, which holds either the raw token or the line `FABRO_DEV_TOKEN=<token>`;
  - `PORT`, default 8790, with the bind address and port taken from the settings by code `main()` calls;
  - `RUN_LINK_BASE`;
  - `DAYTONA_API_KEY`;
  - the three `SANDBOX_*_MINUTES` limits: defaults 30, 60 and 180, whole minutes from 1 to 1440.

  Add tests for "The default port", "Settings from the environment", "A longer lifetime for previews", "A bad setting" and "No key in the settings".
- [x] 2.2 Refuse to start when the settings file is readable by its group or by others, naming the file and `chmod 600`, and never printing a secret, token or key. Update the config tests' file helper to write mode-600 files. Add a test for "A settings file others can read" covering 644 and 640.

## 3. Starting runs over Fabro's API

- [x] 3.1 Read a workflow folder from GitHub's contents API: every file, recursing, as text, keyed by its path from the repository root. Read it at `FABRO_WORKFLOW_REF`, or at the default branch's head commit, which is looked up too. Extend the fake GitHub in the test kit. Add a test for "Test branch from configuration".
- [x] 3.2 Build the package and register it: the entrypoint is the graph `workflow.toml` names, `workflow.fabro` by default; no dependencies; a graph naming a child workflow is refused before posting. Then create the run with target `{kind: "git", repo, branch, sha}`, environment `daytona`, the inputs as JSON strings and the run label. Extend the fake Fabro. Add tests for "Triage run for issue 42", "Issue text that looks like a value" and "A workflow with child workflows".
- [x] 3.3 Record each run as created and not started before the start call, mark it started after, count a 409 as started, and post the "agent is looking" comment only once it has started. At catch-up, start every run still recorded as not started. Migrate the `runs` table with `ALTER TABLE runs ADD COLUMN started INTEGER NOT NULL DEFAULT 1`, so old rows count as started. Add a test for "A run created but not started". Keep the existing tests passing for:
  - "Issue opened while the bridge was down";
  - "Reply written while the bridge was down";
  - "Catch-up skips pull requests and busy issues".
- [x] 3.4 Turn every failure into a start failure, then report it, roll back the state, forget the delivery, and mark a created run finished. That covers a refusal at any step, an unreadable workflow, an unreachable server and a 5xx, including a `fetch` error or a GitHub client error. Once start has answered 2xx or 409, a failed "agent is looking" comment is only logged, and the run stays watched. Add tests for "Run could not start", "The workflow is missing", "Fabro can't be reached" and "Start refused after the run was created".
- [x] 3.5 Remove the CLI path:
  - delete `bridge/src/fabro.ts` with `tomlString` and `runIdFrom`, moving `RunStartError` and `RunInputs` to `fabro-api.ts`;
  - change `BridgeDeps.fabro` to the API client;
  - delete the test kit's stub `fabro` command, `test/fabro.test.ts` and the stub's part of `test/kit.test.ts`;
  - rewrite the `h.cli.calls()` assertions in `intake.test.ts`, `labels.test.ts` and `relay.test.ts`, and the harness options `fabroFails` and `runIds` used in `intake.test.ts` and `status.test.ts`, against the fake Fabro's recorded requests.

  Add a test for "No `fabro` command on the host" that starts a run with an empty `PATH`. Verify `bun test` and the type check are clean.

- [x] 3.6 When `FABRO_WORKFLOW_REF` is set, look up that branch's head commit, read the workflow there, and make the run's target that branch at that commit; otherwise the default branch, as now. Extend "Test branch from configuration" to check the target. Correct `bridge/README.md`'s "targeting the default branch". The Spark gets it at the next planned bridge restart (add-triage-clarify's live check), not before, so catch-up doesn't comment on #9 again.

## 4. Run links

- [x] 4.1 Build run links from `RUN_LINK_BASE`, and add tests for "Triage starts" and "The link uses the web address"

## 5. Sandbox limits

- [x] 5.1 Add a Daytona client: list sandboxes by label with paging, set auto-stop, auto-delete and lifetime, and delete, with the key sent in a header only. Add a fake Daytona API to the test kit. Add tests for "A sandbox Fabro doesn't manage", "Another Fabro server's sandbox", "Fabro doesn't answer about a sandbox's run", "More sandboxes than one page" and "The key never appears in output".
- [x] 5.2 Every two minutes, on a timer and guard separate from the run poll, apply the three limits to the server's sandboxes:
  - skip `error`, `destroying` and `destroyed`;
  - give archived sandboxes the lifetime only;
  - never lengthen a limit.

  Add tests for "A sandbox being destroyed", "A new sandbox from Fabro", "A preserved sandbox", "A longer idle stop is lowered", "A negative auto-delete", "A stopped sandbox", "An archived sandbox" and "A sandbox that already has its limits".
- [x] 5.3 Log a refused change by sandbox and limit and keep going, log a failed list and retry at the next check, and log nothing when nothing changes. Add tests for "Daytona refuses one sandbox", "The list can't be read" and "Nothing to do".
- [x] 5.4 Delete a succeeded run's sandboxes after its result is handled, and leave failed and dead runs' sandboxes alone. Add tests for "Triage finishes", "A failed run's sandbox" and "The sandbox is already gone".

## 6. Running on the Spark

- [x] 6.1 Move the request handler out of `main()`. The bridge answers `/webhook`, `/health` (`ok`) and 404 for anything else. Add a test for "Other paths on the public address".
- [x] 6.2 Add `deploy/spark/`:
  - `bridge.service`;
  - `compose.yaml` or `fabro.service`, as 1.2 decided;
  - `setup.sh`: the operator check, lingering, folders, units (with the bridge left stopped), and the tailnet route for Fabro's web UI on 8444, but no Funnel. It never takes or prints a secret;
  - `cutover.sh`, run from the Mac: the checks and the backup on the Mac, the copy, starting the bridge and the Funnel route on 8443 over `ssh` to the Spark. It pauses for Nate's go-ahead before changing the webhook, which it then does with `gh`;
  - `check-run.ts`: starts a named workflow and runs one sandbox check through the bridge's own code, with no webhook and no catch-up, a scratch store instead of `~/.intentable/bridge.db`, and no GitHub writes.

  Add tests for "The service definitions" and "The Funnel route" that read those files.
- [x] 6.3 Write `deploy/spark/README.md`, the setup and cutover guide. It explains how Nate moves secrets without the chat (`scp -p` and `chmod 600`, an editor or `read -s` on the Spark, `fabro secret set`), and how to log the `fabro` command in. Rewrite `bridge/README.md`'s settings, address, workflow contract and leftover-sandbox sections to match. Check that every command in the guide matches `deploy/spark/`.

## 7. Live checks on the Spark

- [x] 7.1 Nate's steps, which need his accounts:
  - the Tailscale operator, if 1.1 needs it;
  - the Daytona key (your organization, `write:sandboxes` and `delete:sandboxes`);
  - Contents: Read on the bridge's GitHub token;
  - installing the Spark's Fabro through its install page at `https://spark.example.ts.net:8444`, with the GitHub token, and no LLM key, since runs use the Claude subscription token;
  - the vault secrets on the Spark's Fabro with `fabro secret set NAME`;
  - `bridge.env` copied and extended.

  Then run `setup.sh`, push nycnoise's `daytona` environment from the Spark, and start Fabro only. The bridge service stays stopped.
  - 2 November 2026: done. Fabro's install needed its own Daytona key with Write and Delete on Sandboxes and Snapshots (the guide now says so), and the `fabro` command needed `[cli.target]` in `~/.fabro/settings.toml` (now in `setup.sh`). The vault holds `CLAUDE_CODE_OAUTH_TOKEN`, `GITHUB_TOKEN` and `DAYTONA_API_KEY`; the `daytona` environment was created. The fork had no `.fabro/` on GitHub, because nycnoise's `main` had never been pushed there; with Nate's go-ahead it was pushed (2dec070..503401b), adding only the add-fabro-runs commits.
- [x] 7.2 Compare version IDs, the live check for "The same workflow as the CLI would send": register `hello` with `check-run.ts`, and with `fabro run natea/newenglandmusic:hello --environment daytona --dry-run`, and check the IDs are equal. Record both IDs here.
  - 2 November 2026: `--dry-run` forces Fabro's local provider, which the Spark's server has turned off, so the CLI side used `fabro create natea/newenglandmusic:hello --environment daytona --target natea/newenglandmusic`, which registers and creates exactly as `fabro run` does but doesn't start the run. Both gave `dce730949dd951206e7af9476b33ae20e5f23d081afb12e964bc36ad3893fca5`, for the fork's `main` at 503401b. The CLI's run 01M6ERZ0GHCV3AN2M9Z79JSD9K stays submitted and has no sandbox.
- [x] 7.3 Start `hello` with `check-run.ts` and let it finish. Watch its sandbox get its three limits, and be deleted once the run succeeds. Record the run ID and what Daytona showed.
  - 2 November 2026, run 01M6ESKP6ZY0ZKNJCTWTWPPNJ0: the sandbox `petri-01M6ESKP6ZY0ZKNJCTWTWPPNJ0-l0` came up with auto-stop 0, auto-delete -1 and no deadline. The bridge's check set the idle stop to 30, the delete delay to 60 and the lifetime to 180 (deadline 21:51:13Z); Daytona's list showed them a minute later. The run succeeded after 75 seconds, the bridge deleted the sandbox, and 20 seconds later the organization had no Fabro sandboxes left. Two problems found and fixed on the way: starting a run needs a JSON body (33fe602), and Fabro's vault had a Daytona key Daytona wouldn't accept, which Nate replaced. The earlier failed attempt (01M6ES0VQCX6V1QEQPJXYW1AY8) never got a sandbox.
- [ ] 7.4 Reboot test: restart the Spark, or log `natea` out, and check that Fabro comes back on its own and its web UI opens from the Mac over the tailnet. Once cutover has started the bridge, check the same for it in 8.2.
  - 2 November 2026: skipped at Nate's request, so not done. Docker's `unless-stopped` and the lingering user service are in place, but neither has been seen to survive a reboot.
  - 9 November 2026: still not done when the change was archived. Nate chose not to reboot the Spark now, since it also runs other services. It is a follow-up below.

## 8. Cutover

- [x] 8.1 With Nate's go-ahead, run `cutover.sh`'s steps:
  - record the repository webhook's current URL here;
  - stop the Mac's bridge;
  - check that no run is unfinished and no question unanswered;
  - back up `bridge.db` with `sqlite3 '.backup'` and copy the backup to the Spark;
  - start the Spark's bridge;
  - turn on the Funnel route;
  - change the webhook to `https://spark.example.ts.net:8443/webhook`;
  - check GitHub's ping gets a 202.
  - 2 November 2026: the rollback address was `https://mac.example.ts.net/webhook`. The Mac's bridge had no unfinished runs or unanswered questions; its database was backed up to `~/.intentable/bridge-cutover.db` and copied. The Spark's bridge started (intake list: natea) and its catch-up started nothing; Alex's issues #5 and #6 aren't on the intake list. Funnel on 8443 answered from the public internet (public DNS gives a Funnel relay, not the tailnet address), while 443 stayed tailnet-only. Nate asked about a Cloudflare Tunnel instead, to keep the `ts.net` name out of view, then chose Funnel for now. At 19:11Z the webhook was changed to `https://spark.example.ts.net:8443/webhook`, and GitHub's ping got 202. The script's prompt can't be answered from the agent's shell, so the webhook change and ping were made after Nate's go-ahead in the chat.
- [ ] 8.2 With Nate's go-ahead, once the Spark has handled a real issue:
  - stop the Mac's Funnel and Fabro server;
  - check the bridge survives a reboot of the Spark;
  - record the date of the cutover here;
  - keep the cutover backup as the rollback copy.
  - 2 November 2026: at Nate's request, before any real issue could be handled (no `triage` workflow exists yet), the Mac's Funnel on 443 was turned off and its Fabro server stopped. The Mac's other Tailscale routes were left alone. Not done yet: a real issue handled on the Spark, and the bridge's reboot check (7.4 was skipped). `~/.intentable/bridge-cutover.db` stays on the Mac as the rollback copy.
  - 9 November 2026: the Spark has since handled real issues, among them #14's triage, clarify and spec runs (6 and 7 November). Still not done when the change was archived: the bridge's reboot check, which waits with 7.4.

## Workflow follow-up

- Archived on 9 November 2026 with 7.4 and 8.2 open. Next time the Spark is restarted, check that Fabro and the bridge come back without a login, and that Fabro's web UI opens over the tailnet.

- Archive this change after Nate's G4.
- A later change moves the bridge and Fabro to Render or Railway.
- A nycnoise change removes or replaces `[run.scm]` in `.fabro/project.toml`, which Fabro never sends, and corrects the `fabro-runs` spec and its test.
- Check your organization's Daytona dashboard for sandboxes the Mac's Fabro left behind, which the Spark's bridge won't touch, and ask Nate to delete any that remain.
- Delete the superseded, uncommitted `openspec/changes/add-sandbox-limits/` once Nate agrees.
