# intentable: proposed plan

Revised 9 November 2026 to match what is built. Prepared for Nate, Alex and Sam.

## Summary

intentable is a development loop that turns a GitHub issue into a deployed change, with people stepping in only where their judgment matters. We will test it on the New England Music Project site (natea/newenglandmusic, the nycnoise checkout), with Alex and Sam contributing as non-technical collaborators.

For now it is our own tooling, shared between Nate, Alex and Sam. It is not a product.

The loop has two halves:

- **The inner loop** is the change cycle Nate and a fellow builder already run by hand: OpenSpec explore and propose, three adversarial reviewers, apply one task group at a time, a refactoring pass, code review, archive, merge, deploy.
- **The outer loop** is new: requests and bugs arrive as GitHub issues, an agent clarifies them with whoever filed them, and the inner loop runs without anyone sitting at a terminal.

## Where it stands (9 November 2026)

- **Working:** an issue goes through the bridge to triage, clarifying questions and a written proposal, with design sketches when it needs screens. Nate's `/approve` comment on a published proposal records G2 and starts the build, which ends at a pull request, and sub-issues show the proposal's progress on its issue. Issue 14 went from G2 to pull request #16, which Nate merged on 9 November. Fabro and the bridge run on the DGX Spark.
- **Merged and archived:** the spec stage (`add-spec-runs` here, `add-spec-workflow` in nycnoise), on Nate's G4 of 3 November, and the move to the Spark (`host-on-spark`), both archived on 9 November. Issues 9, 11 and 14 have drafts from it. Their remaining live checks are follow-ups: a real send-back, the reboot test, and the thumbnails job on real sketches. So are G2 and the build (`add-build-runs` here, `add-build-workflow` in nycnoise) and the sub-issues (`add-issue-task-tracking`), merged with Nate's G4 and archived on 9 November.
- **Built, not yet deployed:** assigning each issue to whoever holds it, Nate while the agent works on it or it waits on him, and the person who opened it while a question waits on them (`add-issue-assignment`, confirmed at G2 on 9 November). Its live check comes with Alex and Sam getting write access, at Nate's word.
- **Proposed:** GitHub sign-in for Fabro (`add-fabro-github-signin`, not yet reviewed).
- **Not built:** acting on a sketch pick, previews, G4 through the loop, and the dashboard.

## Who does what

- **Alex and Sam** bring requests and bugs, answer clarifying questions, pick between design sketches, and say whether a preview looks right. They never need a terminal.
- **Nate** owns two gates: confirming a proposal before it is built (gate G2) and confirming the implementation before it is merged (gate G4).
- **A fellow builder** contributed the change-cycle skills and workflow rules the inner loop is built on, and reviews how the cycle generalizes.
- **The agent** does everything else: triage, questions, specs, reviews, code, pull requests and status updates.

## The end-to-end pipeline

[[DIAGRAM_1]]

1. Alex or Sam opens a GitHub issue from a template.
2. A webhook notifies the intentable bridge, which starts a Fabro run to triage the issue: bug or feature, plus first-guess labels for clarity, risk and blast radius.
3. If the issue is not clear enough (clarity below 4), the agent asks one focused question at a time in the issue's comments until it is. This follows the OpenSpec explore stance.
4. Once the issue is clear, the agent writes an OpenSpec proposal, and three fresh reviewers check it for risk, spec fit and fidelity to decisions already made.
5. If the change needs screens, Impeccable produces three sketches, and the issue comment asks which to use.
6. Nate confirms the proposal (gate G2) by commenting `/approve` on the issue. This doesn't wait for a pick, but a sketch is picked before any design work is built.
7. The agent builds the change in a Daytona sandbox, one commit per task group, and runs a refactoring pass. The bridge checks its commits, puts them on the change's branch and opens a pull request. A build that stops early is only reported.
8. The sandbox serves the changed site with a throwaway database, and Fabro posts a preview link. Alex or Sam checks it and says “yes” or “not quite”.
9. Nate confirms the implementation (gate G4). The change is archived into the living specs, merged and deployed.

## Issues and labels: the protocol

We will adopt Conor Luddy's label taxonomy (conor.fyi/llm/github-labels-skill) and his issue template sections: Context, Proposed Changes, Blast Radius, Implementation Steps, Definition of Done and Verification Plan.

The labels work as a protocol the agent can read:

- **clarity:1 to clarity:5** is the gate for the clarify loop. The agent only starts building at clarity 4 or above.
- **risk:1 to 5** and **blast:1 to 5** decide how much review a change gets.
- **type:bug, type:feature, type:refactor, type:chore, type:spike** decide the approach.
- **needs-design** routes the issue to Impeccable.
- **ai-shippable** marks issues safe to build unattended (clarity 4 or above, low risk).
- **size:XS to size:XL**: anything larger than M is split first.

Conor's taxonomy has no state labels, because he drives the work by hand. A webhook-driven system needs to know where each issue is, so we add a small set of state labels:

[[DIAGRAM_3]]

The parked state is where gray-area "artifact issues" go: behavior where it's unclear whether it belongs in the spec. They are closed for now but stay findable.

Labels drift as code changes, so something must reconcile them periodically (Conor's issue-drift-sync idea).

## Runtime architecture on Fabro

We build the loop on Fabro (fabro.sh), version 0.400. The earlier Cloudflare design is kept in docs/diagrams/2-architecture-cloudflare.mmd.

[[DIAGRAM_2]]

- **Fabro server** runs the workflows, holds the API keys in its vault, keeps every run's events and checkpoints, and has a web UI. It runs in Docker on the DGX Spark, which is the test host. Its web UI is open only over Nate's private Tailscale network. Render or Railway may come later.
- **Workflows live in the nycnoise repo** as Fabro graphs: triage, clarify and spec today, with build to come. Each stage is an agent, a command or a human gate.
- **Agents are Claude Code**, run through Fabro's ACP backend inside the sandbox. the change-cycle skills and the OpenSpec skills are checked into the repo's skills folder, where Fabro finds them automatically.
- **A Claude subscription token or an API key.** Claude Code can run on either. With a subscription: `claude setup-token` creates a long-lived subscription token, Nate stores it in Fabro's vault as CLAUDE_CODE_OAUTH_TOKEN, and the workflow passes it into the sandbox with ANTHROPIC_API_KEY left empty. Every model stage therefore has to be a Claude Code (ACP) stage. Fabro still refuses to run a workflow with a model in it unless it has a provider, so the Spark's vault also holds an Anthropic API key, used at most for small extras such as run titles. Usage then counts against the subscription's limits. With an API key, set ANTHROPIC_API_KEY instead; nothing in the bridge changes.
- **Daytona sandboxes** (one per run, already configured) clone the repo and run openspec and Claude Code. Today's runs push nothing: the bridge commits a finished proposal to its draft branch. The build workflow will need a way to push and open a pull request; Fabro's GitHub App mode, which mints short-lived tokens, is one option.
- **Human gates** are Fabro's built-in interviews: yes/no, multiple choice or freeform, with optional timeouts and default answers. They can be answered in the web UI, in Slack or through the REST API. G2 itself is recorded in nycnoise by an empty commit, "Confirm proposal <name> (G2)".
- **Steering:** Nate can send a running agent a mid-course correction from the CLI, web UI or API, without stopping the run.

**What Fabro doesn't do, and the bridge.** Fabro accepts GitHub webhooks but currently only logs them, and automations start only on a schedule or an API call, which can't carry an issue number. So we wrote a small intentable bridge (TypeScript on Bun) that:

- receives the GitHub webhooks for issues and issue comments;
- starts a Fabro run for the issue with the `fabro run` command (which packages the workflow; the REST API alone can't), passing the issue number and text as workflow inputs and a label linking the run to the issue;
- posts each pending Fabro question to the issue as a comment, and turns replies such as "B", "yes" or "not quite: the date is wrong" into answers through the questions API;
- commits a succeeded spec run's proposal to its draft branch;
- posts sketches and run status back to the issue, and updates the state labels (preview links come with the build stage).

This keeps GitHub as the only place Alex and Sam need to go, while Nate can also use Fabro's web UI or Slack. The clarify loop can be one short run per new comment: the agent reads the whole thread, then either asks the next question or raises the clarity label, so no run sits waiting for days.

The bridge's public URL for GitHub's webhooks is Tailscale Funnel on the Spark, port 8443.

## Where the specs, sketches and dashboard live

The Cloudflare design kept these in R2 and Pages. Without Cloudflare, GitHub holds everything that has to outlast a sandbox, so links keep working whatever the host is doing:

- **Spek** builds the specs and open changes into static pages with its GitHub Action, published on the fork's GitHub Pages: one for main on a schedule, and one for each `change/<name>` branch on every push. The bridge links straight to the change's page when it posts a draft. Anyone can read these pages.
- **Impeccable sketches:** the HTML files are part of the proposal, in `openspec/changes/<name>/sketches/`, so they are committed with its draft and published beside its page, with a half-size screenshot of each. The issue comment shows the screenshots and links the HTML.
- **Run logs and history** stay in Fabro, which keeps every run's events, checkpoints and artifacts. The bridge links each issue to its runs.
- **The intentable dashboard** (not built) would be a page served by the bridge. For each issue it shows the timeline from Fabro's run events and the GitHub labels, with links to the Spek page, the sketches and the preview. It is only reachable while the bridge is running; a static copy on GitHub Pages can come later if that matters.

## Design sketches: how Alex and Sam pick

The spec workflow uses Impeccable's decision step, unattended, to write three self-contained HTML sketches (inline CSS, no scripts, fixed at 1440×900) and an `options.json` with each option's label, thesis and risk. A checker refuses anything in a sketch that could run code or load from elsewhere, because an agent writes them from issue text.

[[DIAGRAM_4]]

- **The comment:** the bridge waits until the page and screenshots are live, usually about two minutes, then posts one comment with A, B and C side by side, each option's thesis and risk, and the question "Which design should we use?".
- **The pick isn't built:** replying a, b or c is what the comment asks for, but the bridge doesn't act on it yet. That stage has to settle who picks, and it may be dropped later.
- **Sketches are static.** Their links go nowhere today. CSS `:target` panels work within the current rules, so a sketch could switch between views with no scripts, if the sketch prompt asks for it. Anything beyond that needs a deployed site.
- Impeccable's own picker, with Reroll through a preview link, isn't used.

## Preview environments

Fabro can hand out a signed preview link to any port in a running Daytona sandbox, valid for up to 24 hours. The build workflow starts Django with a throwaway Postgres and seeded demo data in the same sandbox, and the bridge posts the link to the issue before the "looks right?" gate.

- This never touches production, so it sidesteps the Render problem below.
- A link only works while the sandbox is running. Daytona stops idle sandboxes after a set time (two hours by default), so a reviewer who comes back the next day needs a fresh link. Replying "preview" on the issue can restart the sandbox and post a new one, at the cost of a short wait.
- Daytona bills for running sandboxes; the idle timeout keeps that down.

**Render, if we also want long-lived previews:** a Render preview copies the base service's environment variables, including DATABASE_URL, and bin/build.sh runs migrations on every build. As configured today, the first preview of a pull request with a migration would migrate the production database, and anything saved on a preview would land on the live site. Before turning Render previews on, they need their own throwaway database (Render's blueprint preview environments) or a build that skips migrations when IS_PULL_REQUEST is true and points at a seeded staging database.

Plan: start with Fabro sandbox previews. Add Render previews later only if reviewers keep hitting expired links.

## The change-cycle kit

The kit's skills (dev-change-cycle, dev-review-proposal, dev-finish-change, project-setup) and rule files (openspec-git, openspec-handoff, engineering-practice, refactoring, parallel-sessions, host-environment, design-rules) carry over well. The mechanics are not specific to the the first project project. To adopt them for this project:

- Add a "Change cycle" section to the project's AGENTS.md (owner: Nate; pr review: copilot; backlog: issues).
- Replace the author's name with a role ("the owner") in the rule files, which is the kit's own rule E3.
- Rewrite the _workflows/ paths, which don't exist on Nate's machine.
- Add docs/dictionary.md (rule E2) and a _memory/ folder for handoffs (rules C1 to C6).
- Leave out host-environment.md and project-setup, which describe one person's own machines and projects.
- Decide on rule G7, which bans commit trailers such as Co-Authored-By.

## Proposed sequence

1. **Get Fabro ready (done):** Fabro 0.400 on the Spark, with the tokens in its vault and Claude Code running in Daytona. It uses a GitHub token; GitHub App mode comes with `add-fabro-github-signin`.
2. **Make nycnoise loop-ready (partly done; the rest comes with step 5):** a Daytona image with Python, Postgres, Node and the Claude Code ACP adapter; a seed-data command for previews; the Change cycle section in AGENTS.md; the adapted rule files; the dictionary and memory folder; the label set and the issue template.
3. **Bridge, intake and clarify (done):** the intentable bridge on Bun behind Tailscale Funnel, issue triage, state labels, and the clarify loop in issue comments.
4. **Spec and design (merged):** the spec workflow (openspec propose, three parallel reviewers, up to five rounds), the Spek pages on GitHub Pages, and Impeccable sketches with thumbnails in the comment. Progress shows as sub-issues (`add-issue-task-tracking`). Next: acting on a pick.
5. **Build and preview**, in two changes:
   - **G2 and the build (merged):** `/approve` as G2, and the build run up to the pull request (`add-build-runs` here, `add-build-workflow` in nycnoise).
   - **After the pull request (built, `add-delivery-board`):** the issue moves to `awaiting-merge` when the build's pull request opens, `preview-ready` once the pull request's preview is up (with its address and links to the pages to check), `merged` when Nate merges it, and `deployed` once Render reports a deploy holding the merge commit, with a comment that it's live and the close (Nate, 9 November 2026, refined 12 November 2026). Every move also sets the issue's State on Nate's project board.
   - **Previews (next, in the fork):** a preview made when the pull request opens, on Cloud Run and Neon (`add-cloud-run-previews`) or Render (`add-preview-environments`), reported as the GitHub deployment `preview-pr-<n>`, and the build naming the pages to check. Merging is the approval, so there is no "looks right?" or G4 in the issue (Nate, 18 November 2026).
6. **Dashboard (not started):** a page served by the bridge with each issue's timeline from Fabro's run events, and links to the Spek page, sketches and previews.
7. **Later:** an intake MCP server or Hexis for Alex and Sam, monitoring logs and live usage to file issues automatically, and feeding the weekly summary back in as context. Two identity changes, planned on 9 November: an Intentable GitHub App, so the bridge posts as its own bot user instead of Nate, and GitHub sign-in to Fabro for Alex and Sam instead of the dev token. With the app, `main` can block direct pushes from the sandbox while Nate still pushes.

## Open decisions

- Where Fabro's web UI lives, so that people with the right GitHub credentials can follow a run: Tailscale Funnel on the Spark, or moving to Railway or Render.
- Whether sketches should be clickable, and who picks one: Alex or Sam, or whoever asked.
- What scope or priority keeps an unattended loop from working on things nobody wants (the earlier "finding things to remove" problem).
- Whether a "not quite" on a preview can reopen the requirements, or only the build.
- What data a preview runs on (Nate, 9 November 2026: he wants to test against a copy of the live production database, not demo data). The recommendation for the preview change: a cleaned snapshot of production's Render database. Venues, acts and events stay as they are; emails, password hashes and submissions are replaced; outgoing email and the internal API are off. Open: how often the snapshot is refreshed (nightly, or once per preview), where it is kept, and the read access to production it needs.
- Whether to adopt rule G7's ban on commit trailers.

## Sources

- Conor Luddy, GitHub labels skill: conor.fyi/llm/github-labels-skill
- Conor Luddy, How I work, April 2026: conor.fyi/writing/working-april-26
- Hexis: bevel.software/hexis and github.com/Bevel-Software/Hexis
- Spek: github.com/spekhq/spek
- Impeccable image generation: impeccable.style/docs/image-generation
- Fabro: docs.fabro.sh (automations, GitHub, preview, interviews, steering, agents and skills), and the local checkout at ~/Documents/code/fabro
- Render service previews: render.com/docs/service-previews
- Daytona: docs.fabro.sh/integrations/daytona
- Cloudflare Sandboxes (fallback): developers.cloudflare.com/sandbox
