# intentable on the DGX Spark

How Fabro and the bridge run on the Spark (`spark.example.ts.net`, user `natea`), and how the bridge moves there from the Mac. This is the test host; Render or Railway come later. The change behind it is `openspec/changes/host-on-spark/`.

| What | Where | Who can reach it |
|---|---|---|
| Fabro's server | Docker container on `127.0.0.1:32276` (`compose.yaml`) | the bridge, on the Spark |
| Fabro's web UI | `https://spark.example.ts.net:8444` | Nate's devices, over the tailnet |
| The bridge | systemd user service on `127.0.0.1:8790` (`bridge.service`) | GitHub, through Funnel on port 8443, from cutover on |

The Spark's existing tailnet service on port 443 is left alone.

## Secrets never go through the chat

- **The bridge's settings** live in `~/.intentable/bridge.env` on the Spark, mode 600. Copy the Mac's file with `scp -p ~/.intentable/bridge.env natea@spark.example.ts.net:.intentable/bridge.env`, then add the new lines on the Spark, in an editor or with `read -s` so nothing echoes:

  ```bash
  read -rs -p "Daytona key: " k && printf 'DAYTONA_API_KEY=%s\n' "$k" >> ~/.intentable/bridge.env; unset k
  cat >> ~/.intentable/bridge.env <<'EOT'
  FABRO_DEV_TOKEN_FILE=~/.intentable/fabro.env
  RUN_LINK_BASE=https://spark.example.ts.net:8444
  OWNER_LOGIN=natea
  EOT
  chmod 600 ~/.intentable/bridge.env
  ```

  The bridge refuses to start if its group or others can read the file, or if `OWNER_LOGIN` (the GitHub login whose `/approve` is gate G2) is missing. An older settings file needs that line added.
- **Fabro's startup secrets** (`FABRO_DEV_TOKEN`, `SESSION_SECRET`) are made by `setup.sh` in `~/.intentable/fabro.env`, mode 600. Docker Compose reads them from there, and so does the bridge.
- **Fabro's vault** holds the Claude token, the GitHub token and Fabro's own Daytona key. Set each on the Spark with `fabro secret set NAME`, which prompts for the value.

## Nate's steps before setup

1. `sudo tailscale set --operator=natea` on the Spark, so `natea` can serve and funnel without root.
2. If `setup.sh` says lingering is off: `sudo loginctl enable-linger natea`.
3. A Daytona API key for the bridge, at <https://app.daytona.io/dashboard/keys>:
   - switch to **your** organization first, since a key belongs to the organization that is active when it is made, and the bridge sends no organization header;
   - **Create Key**, named `intentable-bridge (Spark)`, expiring in about a year;
   - Permissions: **Restricted**, then on the Sandboxes row select **Write** and **Delete**. Read is always granted. Leave every other row unselected;
   - copy the key, which Daytona shows once, and add it on the Spark with `read -s`, as above.

   ![Daytona's Create API Key dialog as it should look: Restricted, with Write and Delete selected on the Sandboxes row and nothing else](images/daytona-bridge-key.png)
4. Give the bridge's fine-grained GitHub token for natea/newenglandmusic **Contents: Read and write** and **Pull requests: Read and write**, besides Issues: Read and write. Leave Workflows off. For deploys and previews (`add-delivery-board`) it also needs **Deployments: Read**. The board needs a token of its own, because a fine-grained token can't reach a project owned by a user: make a **classic** token at github.com/settings/tokens with only the **`project`** scope, and put it in `~/.intentable/bridge.env` as `BOARD_TOKEN`. Then run `bun ~/intentable/deploy/spark/check-board.ts 6`, which should print "project 6 is ready", and put `BOARD_PROJECT=6` there too. Previews are found by their GitHub deployment environment, `preview-pr-<number>`; if the fork's preview names it differently (Render does), set `PREVIEW_ENVIRONMENT`, with `{pr}` for the number.

## Set up

From the Mac, in this repository:

```bash
SPARK=natea@spark.example.ts.net deploy/spark/setup.sh
```

It copies `bridge/` and `deploy/` to `~/intentable` on the Spark, installs Bun and the `fabro` command (checking its checksum), makes `~/.intentable/fabro.env`, starts Fabro's container, and serves its web UI to the tailnet. It turns on no Funnel route, and installs the bridge without starting it. Run it again after pulling changes; it only does what's missing.

Then, on the Spark:

1. **Install Fabro:** open `https://spark.example.ts.net:8444`. The page first asks for the one-time install token. The log line with the install URL hides it, but the plain banner below shows it; this prints just the token, in your own terminal:

   ```bash
   ssh natea@spark.example.ts.net 'docker logs intentable-fabro-fabro-1 2>&1 | grep -A2 "paste the install token" | tail -1'
   ```

   Then the install walks through six steps:

   ![Fabro's install steps: server URL, object store, sandbox, LLMs, GitHub, review](images/fabro-install-steps.png)

   1. **Server URL:** `https://spark.example.ts.net:8444`, the tailnet address.
   2. **Object store:** local disk, which lives in the container's volume.
   3. **Sandbox:** Daytona, with **Fabro's own** Daytona key, not the bridge's: made under your organization as `fabro (Spark)`, Restricted, with Write and Delete on both **Sandboxes** and **Snapshots**. The install refuses a key without the snapshot scopes ("missing required scopes: write:snapshots, delete:snapshots"). **Uncheck "Allow local sandboxes"**: the local provider runs directly on the Fabro host with no isolation, and nothing here uses it.

      ![The sandbox step as it should look: Daytona selected, "Allow local sandboxes" unticked, Fabro's Daytona key entered](images/fabro-install-sandbox.png)
   4. **LLMs:** skip. Runs use the Claude subscription token, set as a vault secret below.
   5. **GitHub:** a personal access token: the fine-grained token for natea/newenglandmusic only, with Contents and Pull requests read and write.
   6. **Review:** check it, then let it write its files. Fabro restarts into normal mode.
2. **Log the `fabro` command in.** `setup.sh` points it at the container's server in `~/.fabro/settings.toml` (`[cli.target]`, `http://127.0.0.1:32276/api/v1`); without that, it looks for a local server and says "no settings.toml configured". It only takes the token as an argument, so on the Spark it shows briefly in the process list:

   ```bash
   fabro auth login --server http://127.0.0.1:32276 --dev-token "$(sed -n 's/^FABRO_DEV_TOKEN=//p' ~/.intentable/fabro.env)"
   ```
3. **Set the vault secrets:** `fabro secret set CLAUDE_CODE_OAUTH_TOKEN`, `fabro secret set GITHUB_TOKEN`, `fabro secret set DAYTONA_API_KEY`.
4. **Push nycnoise's `daytona` environment:** from a checkout of natea/newenglandmusic on the Spark, run `FABRO_DEV_TOKEN="$(sed -n 's/^FABRO_DEV_TOKEN=//p' ~/.intentable/fabro.env)" bin/fabro-environment daytona`.

## Live checks

On the Spark, with the bridge still stopped:

```bash
bun ~/intentable/deploy/spark/check-run.ts hello --register-only
fabro create natea/newenglandmusic:hello --environment daytona --target natea/newenglandmusic
bun ~/intentable/deploy/spark/check-run.ts hello
```

The first two must register the same workflow version ID: the first prints it, and for the second it is in `GET /api/v1/runs/<run id>/state`. (`--dry-run` would need Fabro's local provider, which is off; `fabro create` registers and creates without starting.) The third starts `hello` through the bridge's own code and shows its sandbox getting its three limits, then being deleted when the run succeeds. It touches no issue and no database.

## Cutover

With Nate's go-ahead, stop the Mac's bridge and run, from the Mac:

```bash
SPARK=natea@spark.example.ts.net WEBHOOK_ID=<your webhook id> deploy/spark/cutover.sh
```

It:
- prints the webhook's current address, which is the rollback address;
- checks that the Mac's bridge has stopped, and has no unfinished runs or unanswered questions;
- backs up its database with `sqlite3 .backup`, copies the backup to the Spark, and keeps it on the Mac as `~/.intentable/bridge-cutover.db`;
- starts the Spark's bridge and turns on Funnel from port 8443 to it;
- asks again, then points the repository webhook at `https://spark.example.ts.net:8443/webhook` and checks GitHub's ping gets a 202.

Once the Spark has handled a real issue, and with Nate's go-ahead, stop the Mac's Funnel (`tailscale funnel --https=443 off`) and Fabro server (`fabro server stop`).

**Rollback, for the first day:** point the webhook back at the printed address, copy `~/.intentable/bridge-cutover.db` back to `~/.intentable/bridge.db` on the Mac, and start the Mac's Fabro server and bridge.

## Day to day

- Bridge logs: `journalctl --user -u bridge -f`; restart with `systemctl --user restart bridge`.
- Fabro logs: `docker logs -f intentable-fabro-fabro-1`.
- After changing the bridge: run `setup.sh` from the Mac again, then `systemctl --user restart bridge` on the Spark.
