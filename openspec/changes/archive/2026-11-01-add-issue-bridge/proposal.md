## Why

Alex and Sam should be able to ask for a feature or report a bug on the New England Music Project site by opening a GitHub issue, answer the agent's questions in the issue's comments, and never touch a terminal. Fabro runs the agents, but it can't hear about issues or talk in them:
- its GitHub webhook route only logs events;
- its automations start only on a schedule or an API call, and neither can say which issue a run is for;
- its human gates are answered in Fabro's web UI, in Slack or through its API, never in GitHub.

intentable needs a small bridge between GitHub issues and Fabro runs. This is the first step of the outer loop in docs/plan.md: intake, triage and the clarify loop. The spec, design and build stages, and Nate's gates G2 and G4, come in later changes.

## What Changes

- **Add the intentable bridge,** a TypeScript service on Bun that runs next to the Fabro server, on Nate's Mac first.
- **Intake:** the bridge receives GitHub's `issues` and `issue_comment` webhooks for natea/newenglandmusic, checks their signature and answers at once, then handles them. It ignores other repositories, other event types and actions, pull requests, its own comments and duplicate deliveries.
- **Only the intake list starts runs:** an issue or comment starts a run, or answers a question, only if its author is on the bridge's intake list: Alex, Sam and Nate. Anyone else can still open issues, but triggers nothing. No one gets write access: GitHub's triage role doesn't exist on a personal account's repository, so the list lives in the bridge's configuration.
- **Starting runs:** a new issue gets `state:triage` and starts the target repo's `triage` workflow. A comment from someone on the list, on an issue waiting for information, starts `clarify`, unless a question is waiting or a run for the issue hasn't finished. Each run carries:
  - the issue's number, title, body, author and comment thread as inputs;
  - a label naming the issue;
  - the `daytona` environment;
  - the fork as its target, never the upstream repository.
- **Catch-up:** GitHub doesn't retry failed deliveries, so when the bridge starts it triages open issues that have no state, and starts clarify for replies it missed.
- **Label protocol:**
  - Conor Luddy's issue labels (type, clarity, risk, blast, size, priority, `needs-design` and `ai-shippable`) and eight state labels, which the bridge creates when missing.
  - The moves triage and clarify may make between states. The moves through Nate's gates come later.
  - The bridge is the only automated writer of state labels.
- **Question relay:** each question a triage or clarify run waits on is posted to the issue, with lettered choices. A reply from someone on the list becomes Fabro's answer: a choice, yes or no, or text. "not quite: …" is sent as text where the question allows it, and as no where it doesn't.
- **Run status:** plain comments when a run starts, can't start, succeeds, fails or disappears, with run links marked as Nate's. Labels and state move according to the workflow's result file.
- **The workflow contract:** the inputs, result file, question types and failure policy that nycnoise's `triage` and `clarify` workflows must follow, so they can be written as a separate change.
- **A dictionary:** `docs/dictionary.md` with the terms this change introduces (rule E2).
- **Testing rule for intentable:** every spec scenario has an automated test run with `bun test`, using recorded GitHub payloads and a fake Fabro (its API, and a stand-in for the `fabro` command). No test calls GitHub, Fabro or Daytona.

Out of scope, each a later change:
- the `triage` and `clarify` workflows themselves, in nycnoise;
- spec, design and build workflows;
- sketches, previews, and gates G2 and G4 through the bridge;
- clean-up of leftover Daytona sandboxes;
- the dashboard and Spek publishing;
- an intake MCP server or Hexis;
- a production host and GitHub App mode;
- Conor's `parallel:*` and `seq:*` labels and the issue template.

## Capabilities

### New Capabilities

- `issue-intake`: which GitHub events the bridge accepts and from whom (the intake list), how it verifies, acknowledges and deduplicates them, how it catches up after downtime, and how it starts one Fabro run per issue event with the issue's inputs, the run label, the environment and the fork as target.
- `label-protocol`: the issue labels, the state labels, the moves this change allows between states, and the bridge as the only automated writer of state labels.
- `question-relay`: how a waiting question becomes an issue comment, who may answer, and how each kind of reply becomes Fabro's answer.
- `run-status`: the comments and label moves the bridge makes when a run starts, can't start, succeeds, fails or disappears, and the workflow result file that drives them.

### Modified Capabilities

(none)

## Impact

- New code in this repo: the bridge under `bridge/`, its tests, a short guide, and `docs/dictionary.md`.
- New settings outside the repo, in `~/.intentable/bridge.env`: the GitHub webhook secret, a GitHub token for the bridge to comment and label, and the intake list.
- On natea/newenglandmusic:
  - a webhook pointing at the bridge, which Nate adds by following the guide;
  - the label set, which the bridge creates;
- The bridge needs a public HTTPS address for GitHub's webhooks. On Nate's Mac that is Tailscale Funnel, and the loop only works while the Mac is awake.
- Depends on nycnoise: its `triage` and `clarify` workflows, written to the contract here, and `add-fabro-runs` for the `daytona` environment.
- Runs spend subscription usage and Daytona time in your organization. The first start triages older open issues from people on the list, such as Alex's #5 and #6.
