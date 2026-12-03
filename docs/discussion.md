# intentable: discussion capture

Source material for an OpenSpec proposal in this repo. This file covers the explore session of 30–31 October 2026: a meeting with a fellow builder, the decisions Nate made afterwards, the research, and what the first Fabro change in nycnoise taught us. The fuller write-up of the plan is in [plan.md](plan.md), and the diagrams are in [diagrams/](diagrams/).

> **This is a record of the session of 30–31 October 2026, kept as it was.** What was built has moved on, and [plan.md](plan.md) has the current state. The main differences:
> - Fabro and the bridge run on the DGX Spark, not Nate's Mac.
> - G2 doesn't wait for a sketch pick, though a sketch is picked before design work is built.
> - Sketches are part of the proposal and published with its page, not kept on an assets branch, and Impeccable's picker isn't used.
> - Alex and Sam are to have write access, so GitHub can assign them an issue while a question waits on them (`add-issue-assignment`). The bridge's intake list still decides who can start a run.
> - intentable has its own repository and OpenSpec changes, and `add-issue-bridge` is archived.
> - The agents still use a Claude subscription, but Fabro's provider check also needs an Anthropic API key in its vault.

Status at the time: exploration only. intentable had no OpenSpec change yet. The only built work was the `add-fabro-runs` change in nycnoise, described below.

## 1. Where this started: a meeting with a fellow builder (30 Oct 2026)

**Intake framework.** AI observations fall into three types:
- **Bugs:** clear behavior that contradicts the spec.
- **Artifact issues:** gray areas, where it's unclear whether the behavior belongs in the spec, is a future feature, or happens too rarely to act on. These are closed for now.
- **Questions:** asynchronous questions from the AI to the developer, answered when there's time. They are a first-class entity, as in Nimbleist's UI.

Questions come from two places: the AI's own analysis ("fix it this way or that way?") and feature requests, as in OpenSpec's explore flow.

**The full feedback loop.** The AI reads the spec (with acceptance criteria), the code, the logs and live usage:
- A log anomaly becomes a bug in the repair loop.
- Users doing something the spec didn't anticipate becomes a feature request, written up with mockups for a person to review.
- A person approves, the AI builds, a test URL goes up, then the change ships.

The loop can recurse and keep improving itself without a developer at the terminal. The known risk is that without scope or priority pressure it works on things nobody wants. Earlier, for example, it kept finding things to remove that weren't worth removing. Products that aren't text-based would need event analytics such as PostHog to observe usage; privacy concerns are set aside for now. Comparable products include Devin and other agent fleets. The goal is to generalize the the first project approach to any kind of application.

**The current inner cycle, as Nate and a fellow builder practice it:**
1. OpenSpec explore and propose.
2. Three adversarial subagents check the proposal with narrow context, over a few rounds.
3. Apply on a branch.
4. An immediate refactoring pass against known Claude tendencies.
5. GitHub Copilot and Claude Code review until they agree, then merge.
6. Deploy. Auto-deploy exists only for that first project.

**Spec VS Code plugin.** It shows active changes with task progress, archived changes, a graph of which specs reference which, and each spec's history.

**The archiving problem.** Completed changes get left unarchived, which causes ordering problems when they depend on each other. The fix discussed: an AGENTS.md reminder to archive after each change, with archiving mandatory before merge.

**Impeccable.** Design skills: new layouts, critique and polish. It asks clarifying questions, generates 7 layout options and presents 3 at random as interactive HTML sketches at 1440×900, using design tokens taken from the live site and real data. The choices are Build This, comment ("like A but…") or Reroll.

**NYC Notes / New England Music Project.** This is the nycnoise fork, deployed on Render. Its aim is curated music discovery rather than raw event listings.

**Weekly artifact.** A 7-day summary rendered in the site's own theme. It draws on git, the OpenSpec archive, Claude Code sessions, Granola, email and WhatsApp. It could be fed back into the loop as context.

**Next steps from the meeting:**
- Archive reminder in AGENTS.md.
- Review the cycle skill for anything specific to its first project.
- Connect with Eugene about curated NYC jazz discovery.

## 2. Decisions Nate made (in order)

| # | Decision | When |
|---|---|---|
| D1 | The first target app is the New England Music Project (`~/Documents/code/nycnoise`, GitHub `natea/newenglandmusic`), built with Alex and Sam as non-technical contributors. | 30 Oct |
| D2 | intentable is Nate's own tooling, shared with Alex and Sam. It is not a product. | 30 Oct |
| D3 | Features and bugs are captured as GitHub issues using Conor Luddy's label and template workflow. | 30 Oct |
| D4 | A webhook tells intentable about new issues. It diagnoses bug vs feature and clarifies requirements with the person who filed the issue (OpenSpec explore stance). | 30 Oct |
| D5 | Features that need screens go through Impeccable sketches. The artifacts appear in an intentable dashboard alongside the OpenSpec docs, possibly viewed with Spek. | 30 Oct |
| D6 | Builds run as deterministic workflows with steering and human-in-the-loop gates. | 30 Oct |
| D7 | **Fabro (fabro.sh) instead of Cloudflare.** Revisit Cloudflare only if integrating with Fabro proves too tricky. | 31 Oct |
| D8 | Claude Code runs on a Claude subscription token or an API key (`CLAUDE_CODE_OAUTH_TOKEN` in Fabro's vault, `ANTHROPIC_API_KEY` empty), not an API key. | 31 Oct |
| D9 | The GitHub token in Fabro is fine-grained, scoped to `natea/newenglandmusic`, **with write access** (Contents and Pull requests read/write), because Fabro is meant to push branches and open PRs. | 31 Oct |
| D10 | Work in nycnoise follows the change cycle: a reviewed OpenSpec proposal, gate G2, then apply. This came after Nate caught the agent building the Fabro setup without a proposal. | 31 Oct |
| D11 | `add-fabro-runs` (nycnoise) was approved at G2. Nate wants an intentable proposal for the bridge next. | 31 Oct |

## 3. The proposed loop

```mermaid
flowchart TD
  A["Alex or Sam opens a GitHub issue"] --> W["Webhook to the intentable bridge, which starts a Fabro run"]
  W --> T{"Triage: type and clarity labels"}
  T -->|"clarity below 4"| C["Clarify loop, one question at a time"]
  C <-->|"comments"| Q["Alex or Sam answers"]
  C -->|"clarity 4 or more"| S
  T -->|"clarity 4 or more"| S["Spec: openspec propose and 3 reviewers"]
  S --> D{"needs-design?"}
  D -->|"yes"| I["Impeccable sketches A, B, C"] --> P["Alex or Sam picks one"] --> G2
  D -->|"no"| G2["Gate G2: Nate confirms proposal"]
  G2 --> B["Build in a Daytona sandbox: apply, refactor, PR"]
  B --> R["Fabro preview URL from the sandbox"]
  R --> L["Alex or Sam: looks right?"]
  L -->|"not quite"| B
  L -->|"yes"| G4["Gate G4: Nate confirms, archive, merge"] --> X["Deploy"]
```

**Roles:**
- **Alex and Sam** file issues, answer questions, pick sketches and judge previews. They work only in GitHub and never need a terminal.
- **Nate** owns gates G2 (proposal) and G4 (implementation).
- **A fellow builder** contributed the cycle and reviews how it generalizes.
- **The agent** does everything else.

### Issue protocol

The protocol uses Conor's labels and template sections: Context, Proposed Changes, Blast Radius, Implementation Steps, Definition of Done and Verification Plan.
- `clarity:1–5`: agents act only at 4 or above.
- `risk:1–5` and `blast:1–5`: how much review a change gets.
- `type:bug|feature|refactor|chore|spike`
- `size:XS–XL`: split anything above M.
- `needs-design`, `ai-shippable`, `P1–P5`, `parallel:*`, `seq:*`

We add **state labels**, which Conor doesn't have because he drives work by hand. The agent can read and write them.

```mermaid
stateDiagram-v2
  direction LR
  [*] --> triage: issue opened
  triage --> needs_info: clarity below 4
  needs_info --> needs_info: question and answer
  needs_info --> spec_review: clarity 4 or more
  triage --> spec_review: clarity 4 or more
  spec_review --> needs_design: needs-design
  needs_design --> spec_review: sketch picked
  spec_review --> building: Nate confirms G2
  building --> preview_ready: PR and preview up
  preview_ready --> building: not quite
  preview_ready --> merged: Nate confirms G4
  merged --> [*]
  triage --> parked: artifact issue
  parked --> [*]
```

`parked` holds the meeting's "artifact issues". Labels drift as the code changes, so they need periodic reconciliation (Conor's issue-drift-sync idea).

## 4. Runtime architecture (Fabro)

```mermaid
flowchart TD
  GH["GitHub issue or comment"] -->|"webhook"| BR
  subgraph HOST["Nate's Mac first, a small server later"]
    BR["intentable bridge (TypeScript on Bun)"]
    subgraph FAB["Fabro server"]
      API["REST API: runs, questions, answers, preview, PRs"]
      WF["Workflows in the nycnoise repo: clarify, spec, design, build"]
      UI["Web UI and Slack: Nate's gates"]
    end
    DASH["intentable dashboard"]
  end
  BR -->|"fabro run with issue inputs"| API
  BR -->|"answer questions"| API
  API --> WF --> SBX
  subgraph DT["Daytona sandbox, one per run"]
    SBX["Claude Code via ACP, openspec, the change-cycle skills, Django tests"]
    PRV["Django and throwaway Postgres, Impeccable mocks"]
  end
  SBX --> PRV
  PRV -->|"signed preview URL, up to 24h"| BR
  SBX -->|"push run branch, open PR"| GHPR["GitHub PR"]
  BR -->|"questions, sketches, preview links as comments"| GH
  API --> DASH
```

**What Fabro provides** (docs.fabro.sh, checked against the 0.400 source):
- A workflow graph made of agent, command and human-gate stages.
- A vault for secrets, and run events and checkpoints.
- A web UI.
- **Interviews:** yes/no, multiple choice and freeform gates with timeouts and defaults, answered in the UI, in Slack or through REST.
- **Steering:** mid-run corrections from the CLI, UI or API.
- Daytona sandboxes.
- **Signed preview links** to any sandbox port, valid for up to 24 hours.
- Automatic run branches and pull requests.
- A GitHub App mode with short-lived tokens.
- Skills found automatically in the repo.

**What Fabro doesn't do, which is why intentable needs a bridge:**
- Fabro's GitHub webhook route only logs events.
- Automations start only on a schedule or an API call, and neither carries an issue number.
- Interviews are answered in Fabro's UI, Slack or REST, never in GitHub.

**What the bridge must do:**
1. Receive the `issues` and `issue_comment` webhooks (a public URL through Tailscale Funnel while it runs on the Mac).
2. Start a run with the `fabro run` command (the REST API needs a packaged workflow version, which the command builds), passing the issue number and text as workflow `inputs` and a `label` linking the run to the issue.
3. Post each pending Fabro question as an issue comment, and turn replies ("B", "yes", "not quite: …") into answers through the questions API.
4. Post sketch and preview links and run status back to the issue, and keep the state labels current.
5. Make the clarify loop **one short run per new comment**: the agent reads the whole thread, then asks the next question or raises `clarity`, so no run sits idle for days.

**Subscription constraint (D8).** Every model stage must be a Claude Code (ACP) stage, because Fabro's own prompt stages call the provider API directly and would need a key. Usage counts against the subscription's limits.

**Cloudflare, the fallback (D7).** The design is kept in [diagrams/2-architecture-cloudflare.mmd](diagrams/2-architecture-cloudflare.mmd):
- Agents SDK with one Durable Object per issue.
- Workers AI for triage, and AI Gateway holding the key.
- Workflows for gates. Whether a Workflow can wait on a human event was never confirmed.
- Sandbox containers up to 4 vCPU, 12 GiB and 20 GB. They stop after at most 6 hours idle and their disk is wiped. Snapshots are in beta. Needs Workers Paid.
- R2 and Pages for the dashboard, and McpAgent for an intake MCP server.

## 5. Design sketches: how Alex and Sam pick

Impeccable's decision step writes static HTML mocks (one file per option, inline CSS, no scripts, 1440×900) and `payload.json` with each option's label, thesis and risk. Its picker is a local server tied to the agent's session.

- **Quick pick in GitHub:** the sandbox screenshots each mock at desktop and phone sizes. The bridge posts one comment showing A, B and C with their thesis and risk, and Alex or Sam replies with a letter.
- **Look closer:** the same comment links to Impeccable's picker, served from the sandbox through a Fabro preview link, with Pick, "like A but…" and Reroll. A pick there and a letter in GitHub answer the same Fabro question.
- The issue stays the record of what was picked and why. A Reroll costs a sandbox run, so the bridge posts "working on it".

[diagrams/4-sketch-pick.mmd](diagrams/4-sketch-pick.mmd) has since been redrawn to match what is built.

## 6. Preview environments

- **First choice: Fabro sandbox previews.** Django runs with a throwaway Postgres and seeded data inside the build sandbox, and the bridge posts the signed link before the "looks right?" gate. Production is never touched. A link dies when an idle sandbox stops (Daytona's default is 2 hours), so replying "preview" restarts the sandbox and posts a new link.
- **Render PR previews are blocked as configured.** A preview copies the base service's env vars, including the production `DATABASE_URL`, and `bin/build.sh` runs `migrate` on every build. The first preview of a PR with a migration would migrate the **production** database. Render previews need their own database (blueprint preview environments) or a build that skips migrations when `IS_PULL_REQUEST` is true. Add them only if reviewers keep hitting expired sandbox links.

## 7. Other tools looked at

- **Hexis** (bevel.software, Apache-2.0): an MCP hub for skills and context, backed by git. Alex and Sam could connect to it to use the OpenSpec skills. It can't land artifacts in the repo or dashboard, and script execution is unconfirmed. Deferred to "later", along with an intake MCP server.
- **Spek** (spekhq/spek): a read-only OpenSpec viewer. A GitHub Action builds a static page. A candidate for the dashboard's spec view.
- **Fabro + Daytona:** Daytona is where agents run and where previews are served. Fabro's Modal page is an LLM provider, not a sandbox.

## 8. The change-cycle kit

These files are in this repo:
- Skills in `.claude/skills/`: `dev-change-cycle`, `dev-review-proposal`, `dev-finish-change` and `project-setup`.
- Rule files in `_workflows/`: openspec-git G1–G7, openspec-handoff C1–C6, engineering-practice, refactoring, parallel-sessions and host-environment.
- `_design_rules/design-rules.md`.

The mechanics carry over. To adopt them for nycnoise:
- Add a "Change cycle" section to AGENTS.md (owner: Nate; pr review: copilot; backlog: issues).
- Replace the author's name with a role, "the owner" (the kit's own rule E3).
- Fix the `_workflows/` paths, which don't exist on Nate's Mac.
- Add `docs/dictionary.md` (E2) and `_memory/` for handoffs (C1–C6).
- Leave out host-environment and project-setup.
- Decide on G7, which bans commit trailers such as Co-Authored-By.

The three-reviewer check (risk, spec fit, fidelity) proved its worth on `add-fabro-runs`: it caught a real upstream-push risk (see below).

## 9. What the first change taught us: `add-fabro-runs` (nycnoise)

**Where it stands:**
- The proposal was retroactive (the setup came first), checked by the three reviewers until all three said yes on one revision, then approved by Nate at G2.
- The worktree is `~/Documents/code/nycnoise-add-fabro-runs`, branch `change/add-fabro-runs`.
- **13 of 21 tasks are done**, in commits f2fe8e4 (proposal), bf48c13, 6096e3e and 9078742. The full suite passes (1,374 tests).
- **It is paused on a decision for Nate** about where the Daytona environment is defined (see the first finding below).

**Setup done along the way:**
- Fabro was upgraded from 0.234 to **0.400.0-nightly.0**, and the checkout was fast-forwarded by about 2,100 commits.
- The vault secrets file was converted for the new server, with a backup at `~/.fabro/storage/vaults/default/secrets.json.pre-0.400-backup`. The server runs on port 32276.
- `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) and a fresh write-scoped `GITHUB_TOKEN` are in the vault.
- `fabro doctor` still fails on the Anthropic API key (invalid) and Gemini (out of credits). Neither is needed.

**Findings that the intentable design must account for:**
1. **Fabro 0.400 ignores environments defined in `workflow.toml`** (`[environments.*]`, `[run.environment]`). `fabro run` uses only server-side environments: one passed with `--environment`, or one named `default` (`fabro-cli/src/commands/run/create.rs:155`). Preflight does validate the file's table, which hides the problem.

   The options put to Nate:
   - (1, recommended) Keep the definition in the repo as `.fabro/environments/daytona.json` and push it to `/api/v1/environments` with a small script.
   - (2) Create the environment by hand in the web UI.
   - (3) Like option 1, but name the environment `default`.

   **The bridge will have to manage server-side environments in any case.**
2. **Run settings in `project.toml` aren't sent to the server.** The CLI still applies `[run.scm]` locally when it picks the target repository.
3. **Upstream push risk.** nycnoise's `origin` is upstream `nycnoise/nycnoise`. A clone-based run started without `--target` takes its target from `origin` and can push a branch there. `[run.scm] provider/owner/repository = github/natea/newenglandmusic` makes Fabro stop on the mismatch instead. That guard blocks writes only: `fabro preflight` still runs a read-only `git ls-remote` against `origin`, and `preflight` has no `--target`. **Any run the bridge starts must pass `--target natea/newenglandmusic` (or the API equivalent).**
4. **`--target` is rejected for local-environment runs.** Local runs work from the checkout folder.
5. **Automatic pull requests need a clone-based Docker or Daytona environment.** Local runs must set `run.pull_request.enabled = false`.
6. **An expired GitHub token breaks sandbox clones even for public repos,** because Fabro writes the token into the sandbox's git config.
7. **`hello` became a shell command with no model,** so smoke tests don't need an API key (follows from D8).
8. **nycnoise requires an automated Django test for every spec scenario.** Live Fabro or Daytona runs therefore can't be spec scenarios: specs describe checked-in configuration, and live runs are manual verification tasks. The intentable proposal should decide its own rule here.
9. **Process lesson:** the session drifted from explore mode into building without a proposal. intentable's own work should start from an OpenSpec change.

## 10. Proposed sequence

1. **Fabro ready:** mostly done. Finish `add-fabro-runs`, which needs the environment decision, the live `claude-max` Daytona run and the guide.
2. **nycnoise loop-ready:**
   - a Daytona image with Python, Postgres, Node and Claude Code ACP;
   - a seed-data command for previews;
   - the Change cycle section, adapted rules, dictionary and `_memory/`;
   - the label set and issue template;
   - the archive reminder in AGENTS.md.
3. **Bridge, intake and clarify** (the first intentable change): the bridge on Bun behind Tailscale Funnel, triage, state labels, and the clarify loop in issue comments.
4. **Spec and design:**
   - a spec workflow (openspec propose, three parallel reviewers, gate G2);
   - Impeccable sketches posted as screenshot comments;
   - the picker through a preview link.
5. **Build and preview:**
   - a build workflow (apply task groups, refactor, PR);
   - a sandbox preview with "looks right?" in the issue;
   - gate G4 with merge.
6. **Dashboard:** per-issue timeline from Fabro run events, Spek specs, sketches and preview links.
7. **Later:**
   - an intake MCP server or Hexis;
   - log and usage monitoring that files issues;
   - the weekly artifact as context;
   - moving Fabro off the Mac;
   - GitHub App mode.

## 11. Candidate scope for the first intentable proposal

This is a suggestion only. The user asked for "an intentable proposal for the bridge".

- **Name:** `add-issue-bridge`
- **Capabilities (new specs):**
  - `issue-intake`: webhook verification, mapping events to runs, starting one Fabro run per issue event with issue inputs, run labels and `--target` to the fork.
  - `label-protocol`: the Conor labels plus the state machine, and the bridge as the only writer of state labels.
  - `question-relay`: Fabro questions become issue comments, and comment replies become answers, covering yes/no, multiple choice and freeform, plus "not quite: …".
  - `run-status`: status, sketch and preview links posted to the issue.
- **Out of scope for this change:**
  - the Fabro workflows themselves (they live in nycnoise as separate changes);
  - the dashboard;
  - MCP intake;
  - a production host.
- **Design questions to settle in design.md:**
  - Bun HTTP server vs a framework.
  - Where state lives: Fabro run labels and GitHub labels as the source of truth, rather than a separate database.
  - Webhook secret handling.
  - Idempotency against duplicate webhook deliveries.
  - How the bridge authenticates to Fabro (dev token vs an API token).
  - Who may answer a gate: only the issue author, or any collaborator.
  - Tailscale Funnel exposure.
  - Testing without calling GitHub or Fabro: recorded payloads and a fake Fabro API.

## 12. Open questions

1. Where Alex and Sam answer clarifying questions: GitHub comments through the bridge (recommended), or a chat client over MCP.
2. Fabro on Nate's Mac (the loop stops when the Mac sleeps) or a small always-on server.
3. Whether the sketch picker through a preview link is in v1, or screenshots only.
4. `natea/newenglandmusic` is public, so issues, requirement threads and sketches are public. Is that OK, or does intake need a private repo?
5. Alex and Sam need GitHub accounts with access to the repo.
7. Scope and priority pressure so an unattended loop doesn't chase unwanted work.
8. Whether "not quite" on a preview can reopen requirements, or only the build.
9. Rule G7 (no commit trailers): adopt or not.
10. The Daytona environment definition for `add-fabro-runs`: options 1, 2 or 3 above.
11. Whether intentable gets its own git repo. This folder isn't a git repository today.

## Sources

- Conor Luddy: [GitHub labels skill](https://www.conor.fyi/llm/github-labels-skill), [How I work, April 2026](https://www.conor.fyi/writing/working-april-26)
- Fabro: [docs.fabro.sh](https://docs.fabro.sh) (automations, GitHub, preview, interviews, steering, environments, Daytona), local checkout `~/Documents/code/fabro`
- Impeccable: [image generation docs](https://impeccable.style/docs/image-generation/)
- Hexis: [bevel.software/hexis](https://www.bevel.software/hexis), [GitHub](https://github.com/Bevel-Software/Hexis)
- Spek: [spekhq/spek](https://github.com/spekhq/spek)
- Render: [service previews](https://render.com/docs/service-previews#pull-request-previews-git-backed)
- Cloudflare (fallback): [llms.txt](https://www.cloudflare.com/llms.txt), [Sandbox docs](https://developers.cloudflare.com/sandbox)
- In nycnoise: `openspec/changes/add-fabro-runs/` (proposal, spec, design, tasks), `.fabro/`, `render.yaml`, `bin/build.sh`
