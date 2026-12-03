## Context

See proposal.md for why. The Fabro server (0.400.0-nightly.0) runs on Nate's Mac at `http://127.0.0.1:32276` with dev-token auth. What nycnoise's `add-fabro-runs` established, and this design relies on:
- Fabro runs only environments stored on its server. nycnoise's `daytona` environment is put there by `bin/fabro-environment`, and runs select it with `--environment daytona`.
- nycnoise's `origin` is the upstream nycnoise/nycnoise, so every run must name natea/newenglandmusic as its target.
- Every model step must be a Claude Code (ACP) step, signed in with a Claude subscription token, so runs need no API key.
- Workflows need `on_failure="exit"`, or a failed step still ends the run as a success.
- Fabro 0.400 leaves Daytona sandboxes running after a successful run. They are billed to your Daytona organization.

What Fabro offers the bridge, checked against the 0.400 CLI, its source and its generated API client:
- **Starting runs:** `fabro run OWNER/REPO[@REF]:WORKFLOW` fetches the workflow with git. Without `@REF` it uses the default branch. The command takes `--target`, `--environment`, repeatable `--input` and `--label`, and with `--detach --json` it prints `{"run_id": …}`.
- **Run status:** `GET /api/v1/runs/{id}` returns the run's status, its failure reason, its labels and links. A missing run is a 404.
- **Questions:** `GET /api/v1/runs/{id}/questions` lists each waiting question with its type (yes_no, multiple_choice, multi_select, freeform, confirmation), its options and whether it allows free text.
- **Answers:** `POST …/questions/{qid}/answer` takes one of these shapes, answering 400 for a bad option and 409 if the question is already answered:
  - `{kind:"yes"}`;
  - `{kind:"no"}`, which carries no text;
  - `{kind:"selected", option_key}`;
  - `{kind:"multi_selected", option_keys}`;
  - `{kind:"text", text}`, which a yes-or-no or multiple-choice question accepts only when it allows free text.
- **Artifacts:** `GET /api/v1/runs/{id}/artifacts` lists collected files by stage and retry, and the stage artifact download route returns their content. Fabro collects after every stage, so a file can appear in several versions.
- **Statuses:** succeeded (possibly with a partial-success reason), failed (including cancelled), dead, blocked (waiting for a human), paused, removing, and the starting and running kinds.

## Goals / Non-Goals

**Goals:**
- One small service, easy to run on the Mac now and move to a server later.
- Every behaviour testable without GitHub, Fabro or Daytona.

**Non-Goals:**
- No queue and no horizontal scaling: a handful of people file issues.
- No multi-select answers, no gates G2 and G4, no sketches or previews yet. Later changes add them, each with its own rule for who may answer.
- No automatic sandbox clean-up. The bridge knows every run it starts, so it is the natural place for it, but that is a change of its own (see Risks).

## Decisions

**GitHub comments are where Alex and Sam answer (Nate's decision, 31 October 2026).** The plan left open whether they answer in GitHub comments or in a chat client over MCP (Hexis, or an intake MCP server). Nate chose GitHub comments for now. They keep one place for Alex and Sam to go, and keep the issue as the record. MCP access may be added later, beside the bridge, writing into the same issues.

**Only Alex and Sam trigger runs (Nate's decision, 31 October 2026).** natea/newenglandmusic is public, and a webhook signature proves only that GitHub sent the event, not who wrote it. Runs spend Daytona time billed to your organization and subscription usage. They also put issue text in front of an agent whose Fabro token can push to the fork, which deploys to Render. Nate decided:
- only Alex and Sam's issues get triaged;
- anyone else may still open issues, but not trigger anything;
- Alex and Sam don't get write access, so they can't push to main while the loop is being honed.

He asked for GitHub's triage role, which would allow this without write access. But natea/newenglandmusic belongs to a personal account, where the triage role doesn't exist: a collaborator always gets write access. So, carrying out Nate's decision, the bridge keeps its own list of GitHub usernames, `INTAKE_USERS` in its configuration, and starts runs and takes answers only from them (agent's decision). No repository permission changes. Usernames are matched without regard to case, and the bridge records each listed user's numeric GitHub ID on first sight, so a renamed or reclaimed login can't take a listed user's place.

Nate's own account is also on the list (agent's addition), so he can file issues himself and open the test issue in the manual check. He can take it off by editing `INTAKE_USERS`. Moving the repository into a GitHub organization would make the triage role available; that is a later option, since it touches Render and the repository's address.

**This change stops short of Nate's gates.** The label protocol allows only the moves triage and clarify make. `spec-review → building` (G2) and `preview-ready → merged` (G4) are left out until the changes that build those gates, each with an owner-only answering rule. The relay answers only questions from triage and clarify runs, which the bridge started.

**Bun's built-in server and SQLite, no framework (agent's decision).** The bridge is a webhook endpoint, a poller and a few GitHub calls. `Bun.serve` and `bun:sqlite` cover that with no dependencies, which also suits Nate's stack, TypeScript on Bun. The alternative, Hono or Elysia, would add a dependency for a single route.

**Start runs with the `fabro` CLI, everything else over REST (agent's decision).** Creating a run over REST needs a registered workflow version, which the CLI builds by packaging the workflow's files. Rebuilding that packaging would tie the bridge to Fabro's internals. So the bridge runs `fabro run natea/newenglandmusic:<workflow> --environment daytona --target natea/newenglandmusic --detach --json` with the inputs and label. It never goes through a shell, so issue text can't inject a command. Fabro reads each `--input` value as a TOML literal (`value = <text>`), so an issue whose thread is `[]`, whose title looks like a date, or whose text is `true` would arrive as an array, a date or a boolean, and arrays and dates are refused. The bridge therefore passes every input as a quoted TOML string, with its escapes, so the workflow always receives the exact text (found in the live check, 1 November 2026). The CLI fetches the workflow with git using the user's own git setup, so the bridge runs as Nate, with his home directory.

**Answer the webhook first, work after (agent's decision).** GitHub marks a delivery failed if it gets no answer within 10 seconds, and starting a run can take longer: it fetches the issue thread, checks the intake list and runs `fabro`. The bridge checks the signature, records the delivery, answers 202, and only then does the work. If the run can't start, it forgets the delivery, so that redelivering it from GitHub's webhook settings retries the start.

**Catch up on start, because GitHub doesn't retry (agent's decision).** GitHub doesn't redeliver failed deliveries on its own, so anything sent while the bridge or the Mac was down is lost. On start, the bridge looks at open issues:
- one opened by an intake user that has no state label gets triage;
- one in `state:needs-info` whose latest comment is an unhandled reply from an intake user gets clarify.

Pull requests, which GitHub's issue list also returns, are skipped, and the one-run-per-issue rule applies. Nate chose to work the backlog this way: on the first start this includes older issues from intake users, such as Alex's #5 and #6.

Redelivering through GitHub's hook-deliveries API was the alternative. It needs more permissions, and it misses events from before the webhook existed.

**One run per issue at a time.** A comment starts clarify only when no run the bridge started for the issue is unfinished, so two quick replies can't start two runs racing to set labels. A comment while a question is waiting is a candidate answer and never also starts a run.

**Where state lives (agent's decision).** GitHub labels are the source of truth for an issue's state. The bridge keeps a small SQLite file outside the repo, `~/.intentable/bridge.db`, for what GitHub doesn't hold: delivery IDs, the runs it started with their issue and workflow, the questions it posted with their comment IDs, and the comments it has handled. Fabro's `issue=<number>` run label is a second record, but Fabro's run list can't filter by label, so recovering from it means scanning every run.

**Poll Fabro instead of streaming its events (agent's decision).** Every 10 seconds the bridge checks each run it is watching, and treats the statuses this way:

| Status | What the bridge does |
|---|---|
| blocked, waiting for a human | relays the waiting question |
| succeeded, even partly | reads the result |
| failed, dead, or a 404 | reports it and stops watching |
| paused or removing | waits, since Nate is handling it in Fabro |

With a few runs at a time, polling costs little, survives restarts without reconnecting, and is easy to test.

**The workflow result is a file, checked before use (agent's decision).** Workflows write `.intentable/result.json`, list it in `[run.artifacts] include`, and keep `.intentable/` in `.gitignore`. That keeps checkpoints from committing the file, which would otherwise end up on main and be collected again by later runs. Workflows write the file in their last step only, so the bridge takes that step's entry with the highest retry. Artifact entries carry a stage ID and a retry number but no time, so ordering by stage is unreliable, and a single writing step avoids the problem. It refuses anything outside the label set. A file has a fixed shape the bridge can check. Parsing the agent's last chat message would break whenever its wording changed.

**The workflow contract for nycnoise.** A workflow the bridge starts:
- declares the five inputs;
- uses `on_failure="exit"`;
- writes the result file;
- asks questions only as yes-or-no, confirmation, multiple choice or free text;
- never puts an issue input in a command step's `script`, because Fabro substitutes inputs into scripts, and issue text there would run as shell inside the sandbox.

**Credentials, all outside the repo (agent's decision).** The bridge reads `~/.intentable/bridge.env` (mode 600):
- `GITHUB_WEBHOOK_SECRET`, which checks signatures;
- `GITHUB_TOKEN`, a fine-grained token for natea/newenglandmusic with Issues read and write, and Metadata. It is separate from the token in Fabro's vault, which the bridge can't read and which can push code;
- `INTAKE_USERS`, the GitHub usernames whose issues and replies the bridge acts on;
- `FABRO_WORKFLOW_REF`, empty normally, set to a branch only for testing a workflow before it reaches the default branch.

It reads Fabro's dev token from `~/.fabro/dev-token`, the way nycnoise's `bin/fabro-environment` does. Fabro also offers GitHub sign-in for its API, but a dev token is all a single local service needs. No credential is logged.

**Plain comments, run links for Nate (agent's decision).** Alex and Sam aren't technical, so comments say what happened in plain words: the agent is looking at it, it has a question, it stopped and Nate will look. They don't pass on Fabro's raw error text, which could expose paths or addresses on a public repository, and they don't name internal state moves. Run links point at Fabro on Nate's Mac, so they are marked as his.

**Comments under Nate's name, marked (Nate's decision, 31 October 2026).** The bridge's GitHub token is Nate's, so its comments appear under his name, which Nate accepted. Every bridge comment ends with a hidden marker, `<!-- intentable-bridge -->`, and comments carrying it are never treated as replies. Later, a GitHub bot account with its own personality will give the bridge its own name.

**The dictionary starts here.** This is intentable's first code, so it adds `docs/dictionary.md` (rule E2). It defines: bridge, intake user, issue label, state label, state, run label, waiting question, workflow result, workflow contract and bridge marker.

**Testing.** Every spec scenario has a `bun test` case, and none contacts the network:
- recorded GitHub webhook payloads, signed in the test with a test secret;
- a fake GitHub API and a fake Fabro API, served with `Bun.serve` on a random local port, which record calls and answer from fixtures;
- a stand-in `fabro` executable on the test's `PATH`, which records its arguments and prints a run ID;
- a temporary SQLite file per test.

## Risks / Trade-offs

- **The loop runs on a Claude subscription,** which `add-fabro-runs` allowed only for smoke tests and early runs. Nate decided on 31 October 2026 to use it for now. → Usage counts against the subscription's limits. Switching to an API key later is a vault change, not a code change.
- **Sandboxes are left running after successful runs**, and the bridge starts runs unattended. → Until a clean-up change lands, Nate deletes leftover `petri-…` sandboxes in your organization's Daytona dashboard, as nycnoise's guide says. Limiting runs to the intake list keeps the number down.
- **The bridge stops when Nate's Mac sleeps, and GitHub doesn't retry.** → Catch-up on start handles new issues and replies. Moving to an always-on host is the plan's open decision.
- **Comments appear under Nate's name.** → The hidden marker keeps the bridge from replying to itself. Alex and Sam should be told that comments ending with the intentable footer come from the bridge.
- **Fabro is a nightly build, and its API may change.** The artifact routes are marked as internal. → The fake Fabro in the tests documents every call the bridge depends on. A live check against the real server is a manual task.
- **Issue text reaches agent prompts as workflow inputs.** → Only intake users' text is used. The contract keeps inputs out of command scripts, and the bridge never passes issue text to a shell. How the workflows treat inputs as data is the nycnoise change's concern.
- **End-to-end runs need nycnoise's `triage` and `clarify` workflows on the fork's default branch.** `.fabro/` isn't on natea/newenglandmusic's main yet, and pushing to main deploys to Render. → The manual check uses a stand-in workflow on a branch, named with `@<branch>` in a test run only.

## Migration Plan

Nothing to migrate. To roll back: stop the bridge, remove the repository webhook, and delete `~/.intentable/`.

## Open Questions

None. Nate settled the four questions put to him on 31 October 2026: GitHub comments for now, an intake list instead of write access, comments under his name, and a Claude subscription for now.
