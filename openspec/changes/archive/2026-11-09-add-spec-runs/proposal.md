## Why

When `triage` or `clarify` moves an issue to `spec-review`, the person who asked is told a proposal comes next, but nothing writes it. nycnoise's `add-spec-workflow` adds a `spec` workflow that writes the proposal and has it reviewed, in a sandbox that pushes nothing. The bridge has to start that workflow and put its draft where Nate can read it: a `change/<name>` branch on the fork, which gets a Spek page. This is step 4 of the plan.

## What Changes

- **Spec review starts a spec run.** When a run's result moves an issue to `spec-review`, the bridge starts the target repository's `spec` workflow for it once the result is applied. It uses the same inputs, run label and target rules as the other runs.
  - Catch-up starts one for an open issue in `spec-review` that has no `spec` attempt recorded.
  - Each issue gets at most one attempt, recorded before the run is started, so even a start failure counts. Nate has two small commands: one clears the attempt and starts a new run, which the bridge then publishes as usual; the other publishes a succeeded run's draft again without a new run, for when only the publishing failed.
- **The bridge commits the draft.** When a `spec` run succeeds, the bridge:
  - reads the change name from its result, and the change's files from Fabro's record of what the run changed. The first plan read them from artifacts, but the live check on issue #9 showed Fabro didn't collect them. This depends on Fabro keeping that record, which it does after the sandbox is deleted;
  - checks the name, the paths and the file list, and that neither the branch nor the change folder already exists;
  - creates the branch `change/<name>` on natea/newenglandmusic from the commit the run read, with one commit, "Draft proposal <name>". The commit adds the files under `openspec/changes/<name>/`, and its body is the run's `review.md`.

  The draft rule in nycnoise's `AGENTS.md` is kept: a "Draft" commit is pushed before G2. The bridge pushing the draft is the design Nate asked for on 2 November 2026 ("the draft is pushed on a change/<name> branch… the bridge posts the link for Nate's G2"). The push starts the fork's Spek workflow, which publishes the proposal page and any sketch thumbnails.
- **An issue that isn't ready goes back** (Nate's decision, 2 November 2026). A `spec` result with `needs-info`, a clarity of 1 to 3 and one question moves the issue back to `needs-info` with that question, through a new allowed move, `spec-review` → `needs-info`. Nothing is committed, and the issue gets a fresh spec attempt when it next reaches `spec-review`.
- **The bridge posts the result, once the pages are live** (Nate's decisions, 2 November 2026). It adds the result's labels at once (only `needs-design` is possible). It then holds the comment until the proposal page and thumbnails are live, about two minutes, so the notification carries them. The comment is the run's message, then a line for Nate with inline links: straight to the change on its page (`…/changes/<name>/#/changes/<name>`), the branch, and the run. The issue stays in `spec-review`.
  - If the reviewers didn't pass the draft (`reviewed: not-passed`), the line says so.
  - If the draft has sketches, which nycnoise's workflow adds when the proposal needs screens, the comment shows them as linked thumbnails, with each option's label, rationale and risk, and asks the person to reply a, b or c. Nothing acts on the reply yet.
  - If the pages aren't live after 10 minutes, the comment goes out without the images.
  - If the draft is refused, or anything fails before the branch exists, the bridge commits nothing. It comments that the agent's draft couldn't be published and Nate will look at it, and changes no labels. After the branch exists the draft is published, so a failed label is only logged, and a refused comment is tried again on each poll for a day.
- **The bridge only creates branches.** It never force-updates or deletes a branch. Later stages, such as recording G2, may fast-forward a draft branch under their own changes.
- **The run's base and change are remembered.** The bridge stores the commit each run targets, so the draft branch starts from the code the agent read, not from a later `main`. It also stores the change a spec run wrote, so later stages can find the issue's draft branch.
- **Issue #9 first.** Catch-up starts a spec run for each issue already in `spec-review`, issue #9 included (Nate's choice, 2 November 2026). That run is the live check.
- **BREAKING (settings):** the bridge's GitHub token also needs Contents: Read and write on natea/newenglandmusic, to create the draft branch. Nate changes the token; the bridge never asks for more than that repository.
- **Dictionary:** adds `spec run`, `spec attempt`, `draft branch`, `proposal page`, `review summary`, `proposal files`, `sketch` and `thumbnail`; `workflow result` gains the spec fields.

Out of scope:
- recording G2 from the issue, and any move out of `spec-review`;
- revising a draft after comments;
- acting on the reply a, b or c, which is the picking stage (the sketches themselves come with the draft, from nycnoise's workflow);
- the workflow itself, which is nycnoise's `add-spec-workflow`.

Depends on `host-on-spark`, not yet merged: it builds on that change's API run starts, its run target and its sandbox deletion. This branch is cut from it. nycnoise's `add-spec-workflow` must be on the fork's `main` before the bridge runs without its test branch setting.

## Capabilities

### New Capabilities

- `proposal-drafts`: how the bridge turns a succeeded `spec` run into a `change/<name>` branch on the fork and tells the issue where to read it.

### Modified Capabilities

- `issue-intake`: issues reaching `spec-review` start a `spec` run, catch-up starts one for an issue with no attempt, and Nate can retry one. The requirements are added; the existing ones are unchanged.
- `label-protocol`: the move `spec-review` → `needs-info` is allowed, for a `spec` run that sends an issue back.
- `run-status`: a spec run's result is applied as `proposal-drafts` says (the draft first, then labels and message), a Fabro failure while reading any run's result is reported instead of only logged, and the workflow result file gains `change`, `reviewed` and `files`.

## Impact

- **Code:**
  - `bridge/src/store.ts`: the `spec` workflow, spec attempts, a run's target commit and change, and waiting comments (`waiting_drafts`);
  - `bridge/src/drafts.ts`: checking a spec result, reading its files and committing the draft;
  - `bridge/src/fabro-api.ts`: Fabro's record of a run's files;
  - `bridge/src/labels.ts`, `config.ts`, `main.ts`: the new move, the Pages address and the wiring;
  - `bridge/src/bridge.ts`: starting `spec` after a move to `spec-review`, and in catch-up;
  - `bridge/src/status.ts`: the spec result, the draft, and its held comment;
  - `bridge/src/github.ts`: creating a branch with one commit through the Git Data API;
  - `bridge/src/workflow.ts`: returning the run's target, and its caller `deploy/spark/check-run.ts`;
  - `deploy/spark/retry-spec.ts` and `deploy/spark/republish-draft.ts`: the two commands for Nate;
  - tests beside each.
- **Settings:** the token's Contents permission on the fork goes from Read to Read and write.
- **Docs:** `bridge/README.md` and `docs/dictionary.md`.
