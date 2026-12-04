# intentable

intentable turns a GitHub issue into a merged change, with people stepping in only where their judgment matters. Someone opens an issue. An agent triages it, asks what's unclear, writes an OpenSpec proposal with design sketches when it needs screens, and builds it once the owner confirms, ending at a pull request.

Website: [intentable.app](https://intentable.app).

It started as our own tooling. We run it on the Stagehopper site ([natea/newenglandmusic](https://github.com/natea/newenglandmusic), a fork of nycnoise), where two non-technical collaborators bring requests without ever opening a terminal. These docs call them Alex and Sam.

## How an issue moves

1. **Intake.** Someone on the intake list opens an issue. GitHub sends a webhook to the **bridge**, which labels it `state:triage` and starts a Fabro run of the fork's `triage` workflow.
2. **Clarify.** If the issue isn't clear enough, the run asks one question on the issue and moves it to `state:needs-info`. Each reply starts a short `clarify` run, until the issue is clear.
3. **Propose.** At `state:spec-review` the `spec` workflow writes an OpenSpec change, and three fresh reviewers check it for risk, spec fit and fidelity. If the change needs screens, it also writes three HTML sketches. The bridge commits the draft to `change/<name>` on the fork, and the push publishes it as a page. The bridge then posts a comment with a link to that page and thumbnails of the sketches.
4. **Feedback and picks.** While the draft waits, a reply that is just a sketch's letter picks that sketch. Any other reply starts a revision run, which commits on top of the draft. Earlier rounds of sketches are kept.
5. **G2.** The owner confirms the proposal by commenting `/approve`. The bridge records this on the draft branch and creates one sub-issue per task group. Ticks in `tasks.md` keep the sub-issues up to date.
6. **Build.** With G2 recorded, and a sketch picked if there were sketches, the `build` workflow applies the change one task group at a time in a Daytona sandbox. The bridge checks the commits, puts them on the branch and opens a pull request.
7. **G4 and merge.** For now, the owner reviews, merges and deploys by hand.

Throughout, the bridge keeps each issue assigned to whoever holds it: the person who opened it while a question waits on them, and the owner otherwise.

The full design is in [docs/plan.md](docs/plan.md), and the diagrams are in [docs/diagrams/](docs/diagrams/). Every term above is defined in [docs/dictionary.md](docs/dictionary.md).

## Who does what

- **Alex and Sam** open issues, answer questions, give feedback on sketches, and pick one.
- **Nate**, the owner, confirms proposals (G2) and implementations (G4), merges and deploys.
- **Igor Sereda** wrote the change-cycle skills and rules the loop is built on (`_workflows/`, `_design_rules/` and the `dev-*` skills).
- **The agent** does the rest: triage, questions, proposals, reviews, sketches, code and pull requests.

Only people on the intake list can start runs. Anyone else can comment, and the bridge ignores them.

## What's here

| Path | What it is |
|---|---|
| [`bridge/`](bridge/) | The bridge: TypeScript on Bun. It receives GitHub's webhooks, starts and watches Fabro runs, relays questions, publishes drafts, records G2, opens build PRs and keeps labels, assignees and sub-issues in step. [bridge/README.md](bridge/README.md) is the full reference. |
| [`deploy/spark/`](deploy/spark/) | How Fabro and the bridge run on the DGX Spark: the Compose file, the systemd unit, setup and cutover scripts, and the owner's recovery commands (`retry-spec.ts`, `retry-revision.ts`, `retry-build.ts`, `republish-draft.ts`, `republish-build.ts`, `check-run.ts`). |
| [`openspec/`](openspec/) | intentable's own living specs (`specs/`), and its changes, open and archived (`changes/`). |
| [`docs/`](docs/) | The plan, the dictionary, the diagrams and earlier discussion. |
| [`site/`](site/) | The landing page at intentable.app, deployed to Cloudflare Workers. |
| [`_workflows/`](_workflows/), [`_design_rules/`](_design_rules/) | The rules every change follows: git and gates, handoffs, engineering practice and refactoring. |
| [`.claude/`](.claude/) | The OpenSpec commands and the change-cycle skills. |

The workflows themselves don't live here. `triage`, `clarify`, `spec` and `build` are Fabro graphs in the target repository's `.fabro/workflows/`, next to the code they change. The working example is [natea/newenglandmusic/.fabro](https://github.com/natea/newenglandmusic/tree/main/.fabro).

## Where it runs

Everything runs on the DGX Spark for now. Render or Railway may come later.

- **Fabro** runs in Docker on the Spark. It holds the keys in its vault, runs the workflows, and keeps every run's events and artifacts. Its web UI is reachable only over Nate's tailnet.
- **Each run** gets its own Daytona sandbox, billed to your organization. The agents inside are Claude Code, through Fabro's ACP backend, on a Claude subscription token or an API key.
- **The bridge** is a systemd user service. GitHub reaches its webhook through Tailscale Funnel. It catches up on anything it missed when it starts and every 5 minutes, so a missed delivery is picked up later.
- **Proposal pages and sketches** are published to the fork's GitHub Pages by Spek, one page per `change/` branch. They outlast the sandboxes, so the links in issue comments keep working.

The bridge posts and pushes as Nate for now. A GitHub App with its own bot identity is planned.

## Working on intentable

Changes to intentable follow the same cycle the loop runs for the fork, by hand:
1. **Explore and propose** with `/opsx:propose`, then have three reviewers pass it with `/dev-review-proposal`.
2. **Confirm (G2):** Nate confirms the proposal.
3. **Apply** with `/opsx:apply`, one commit per task group.
4. **Finish** with `/dev-finish-change`, which archives the change and merges after Nate's G4.

The rules are in `_workflows/openspec-git.md`. G2 and G4 are always Nate's.

To run the bridge's tests:

```bash
cd bridge && bun install && bun test
```

To deploy a change to the bridge, run this from the Mac:

```bash
bash deploy/spark/setup.sh
ssh natea@spark.example.ts.net 'systemctl --user restart bridge'
```

To follow its logs on the Spark, run `journalctl --user -u bridge -f`. Settings and secrets live in `~/.intentable/bridge.env` on the Spark (mode 600), never in the repository. [bridge/README.md](bridge/README.md#settings) lists them.

## Where it stands

- **Working:** intake, triage and clarifying questions; proposals with three-lens review and sketches; feedback, picks and revisions, with earlier rounds kept; `/approve` as G2, with sub-issues; builds up to the pull request; issue assignment; catch-up of missed webhooks.
- **Not built yet:**
  - a preview of the changed site in the sandbox, with a "looks right?" check on the issue;
  - G4 and the merge through the loop;
  - moving an issue to merged and closing it once its merge is deployed;
  - the dashboard;
  - the GitHub App identity, and GitHub sign-in for Fabro.

The open changes are under [`openspec/changes/`](openspec/changes/), and [docs/plan.md](docs/plan.md) keeps the longer roadmap.

## License

intentable is licensed under the [Apache License 2.0](LICENSE). The OpenSpec commands and skills in `.claude/` come from [OpenSpec](https://github.com/Fission-AI/OpenSpec) and keep its MIT license; see [NOTICE](NOTICE). The change-cycle workflows, design rules and `dev-*` skills are by Igor Sereda, used with permission.
