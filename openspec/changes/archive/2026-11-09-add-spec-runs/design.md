## Context

After `host-on-spark`, the bridge starts runs over Fabro's API. `RunStarter.create` reads the workflow at the head of the default branch, or of the test branch, registers it, and creates a run targeting that branch and commit. `RunWatcher` polls unfinished runs. On success it reads `.intentable/result.json` from the artifacts, applies it, and the bridge deletes the run's sandboxes.

nycnoise's `add-spec-workflow` defines what a `spec` run leaves. All of it is written only in its last stage:
- `.intentable/result.json`, for a draft with `change`, `labels` (none or `needs-design`), no state, `message`, `reviewed` and `files`, and for a send-back with the state `needs-info`, one `clarity:` label of 1 to 3, and `message`;
- `.intentable/review.md`, the review summary copied there by the last stage, whose first line is `Passed by the reviewers after <n> round(s).` or `Not passed by the reviewers after <n> rounds.`;
- the change's files, which Fabro records as what the run changed.

The run itself pushes nothing (Nate's decision, 2 November 2026). The bridge pushing the draft is Nate's own design for this stage, as he asked for it on 2 November 2026: "the draft is pushed on a `change/<name>` branch, which gets a Spek page; the bridge posts the link for Nate's G2". He also changes the token himself (task 4.1).

The fork's Spek workflow publishes a page for any push to `change/*` that touches `openspec/**`. A push made through the API with a personal token counts as a push; only pushes made with Actions' own token don't start workflows.

## Goals / Non-Goals

**Goals:**
- An issue reaching `spec-review` gets at most one `spec` attempt. A successful one lands on its draft branch, with a link on the issue.
- The bridge never force-updates or deletes a branch.

**Non-Goals:**
- G2 through the issue, revisions, making or choosing sketches, or moving issues out of `spec-review`.

## Decisions

**Who starts the spec run.**
- `RunWatcher.apply` returns whether it applied the result. When it did and the state is `spec-review`, `RunWatcher` calls a new `onSpecReview(issue)` hook. `main.ts` wires that hook to `Bridge.startSpec`.
- `startSpec` first calls `store.claimSpec(issue)`, which inserts into a new `spec_attempts` table keyed by issue and returns false if the row is already there. Only then does it run `startRun("spec", …)`.
- A failed start is therefore still an attempt. That includes a missing `spec` workflow on the default branch, which fails before any run ID exists.
- Catch-up adds one branch: an issue in `spec-review` with no attempt and no unfinished run starts one.
- `startSpec` logs when an attempt already exists, naming the retry command, so a skipped run isn't silent. `clarify` may have just told the person a write-up is coming.
- The run starts after the clarify result's message is posted (`apply` posts last), so its `issue_thread` input includes the summary the person was given.
- **Rounds:** five at most (Nate's decision, 2 November 2026; recorded in nycnoise's design). A run is up to 21 agent sessions.
- **Why only one attempt** (Nate's decision, 2 November 2026: "one attempt per issue for now", with revising after comments to come later): a run is costly (up to 21 agent sessions), and a failure needs Nate's eyes before a retry. There are two commands for Nate, both documented in `bridge/README.md`:
  - `bun ~/intentable/deploy/spark/retry-spec.ts <issue>` deletes the issue's attempt row and starts a new spec run through the same path, so the bridge watches it and publishes its draft. Use it when the run itself failed. It refuses an issue that isn't in `spec-review`, has a run going, or already has a published draft (my decision: a retry would cost a full run and could make a second branch under another name). So it can't redo a rejected draft, the "revise later" Nate has left for later.
  - `bun ~/intentable/deploy/spark/republish-draft.ts <run-id>` publishes a succeeded spec run's draft again from Fabro's record of it, without a new run. The store records only that a run finished, so the command asks Fabro for the run's status. Anything it can't publish, including a branch that already exists, it reports in the terminal, not on the issue. Use it when only the publishing failed, for example a 403 before the token's write permission was given.
- **An issue sent back** (Nate's decision, 2 November 2026: the agent may send an issue back to `needs-info` if it isn't ready). A `spec` result with `needs-info`, a clarity of 1 to 3 and a question is applied like a clarify result, through the new move `spec-review` → `needs-info`. It commits nothing and deletes the issue's `spec_attempts` row as soon as the move is made, so a failure posting the question can't block the issue later. That failure is only logged, and the question isn't retried, so the person hears nothing until Nate looks; a send-back run is cheap, and this needs GitHub to fail at that moment. I read "one attempt per issue" as one attempt each time the issue reaches `spec-review`. Otherwise an issue that went back for a question could never be written up. A failed run still uses the attempt.
- **A crash between claiming and starting** leaves an attempt with no run. Catch-up logs a spec attempt on an issue with no spec run recorded, naming the issue and the retry command, so it isn't silent.

**The run's base and change.**
- `RunStarter.create` now returns `{ runId, target }`. Its one other caller, `deploy/spark/check-run.ts`, is updated with it; it isn't type-checked by `tsconfig`, so a task names it.
- The store keeps `target_sha` and `change` in new nullable `runs` columns, added on start the way `started` was.
- The draft branch starts from `target_sha`. A `main` that moved on during the run then doesn't put unreviewed changes under the draft, and the proposal sits on the code it describes.
- A `spec` run with no stored commit can't occur after this change. Defensively, it is reported as "couldn't be published".

**Reading the draft.**
- `latestResult` finds the result entry. Its `stage_id` names the stage that wrote it: `finish`, which writes nothing else before.
- `.intentable/review.md` is the entry of that same `stage_id`, its highest retry.
- The proposal files come from `GET /runs/<id>/files`, Fabro's record of what the run changed, not from artifacts. The live check on issue #9 showed why: Fabro collected `.intentable/result.json` and `.intentable/review.md` but nothing under `.intentable/proposal/`, though the same glob library matches those paths. The likely cause, not confirmed, is that listing the shared root `.intentable` in a Daytona sandbox doesn't reach below its top level. The record held all 11 files.
- While the sandbox lives, that record gives each file's `contents`. Once it is gone it gives a `unified_patch` from the stored final diff, and the bridge rebuilds the file from that, refusing anything but one whole new file. So the record outlasts the usual sandbox deletion after success.
- Only files under `openspec/changes/<name>/` are taken, so a stray edit elsewhere is never committed. Each must be a whole new text file, the record must not be truncated (Fabro's caps include 5 MiB in all), and the paths, relative to the change folder, must equal the result's `files`.

**Writing the branch** (`GitHub.createBranchWithFiles`), through the Git Data API. It uses a raw request, since `call` throws on any non-OK status, and these statuses matter:
1. `GET /git/ref/heads/change/<name>`: a 200 means "branch exists".
2. `GET /contents/openspec/changes/<name>?ref=<sha>` must answer 404. Anything else means the change folder is already there, or the check couldn't be made.
3. `GET /git/commits/<sha>` for the base tree.
4. `POST /git/trees` with `base_tree` and one entry per file: `mode 100644`, with `content` as UTF-8 text. The nycnoise checker allows text files only.
5. `POST /git/commits` with that tree and the parent `<sha>`.
6. `POST /git/refs` for `refs/heads/change/<name>`. A 422 means the branch appeared in the meantime, and counts as "branch exists".

Any other failure in steps 1 to 6, or in reading the run's artifacts or files, is reported as "couldn't be published". The function has no code path that updates or deletes a ref.

**Publishing order.**
- `finished` marks the run finished first, so a failure after that must be reported there or it is lost. It checks the result and the files, commits the draft, records `change`, holds the comment and applies labels.
- A failure before the branch exists posts the "couldn't be published" comment and changes no label, and the run's sandboxes are deleted as usual. Nothing is lost: the files stay in Fabro's record and `republish-draft.ts` can publish them.
- Once the branch exists, the draft is published, and nothing is reported as "couldn't be published". A failed label is logged. A refused comment is tried again on each poll, and given up with a log line a day after publishing (my decision, so a permanent refusal doesn't log every 10 seconds for good). No command re-posts it after that; the branch and page are still there.

**The commit.**
- Subject: "Draft proposal <name>", matching nycnoise's draft rule ("Draft" in the subject).
- Body: `review.md`, cut to 60,000 characters, then a line naming the issue and the run.
- Author and committer: the token's account, `natea`, which GitHub sets when none is given.
- No co-author trailer: the agent wrote it in Fabro, and the run line records that.

**The comment.**
- The run's message comes first, for the person who asked.
- Then a line with inline links (Nate's requests, 2 and 3 November 2026; the proposal is open to anyone, the run isn't): "Anyone can [read the proposal](…/changes/<name>/#/changes/<name>) on the branch [`change/<name>`](…)", then the run. The link goes straight to the change, since the page opens on its overview. With `reviewed: not-passed`, it adds "The reviewers didn't pass it; their open findings are in the commit."
- With sketches named by one letter, the comment shows a table above that line: each header an inline link with the letter and the label from `options.json`, each cell a linked thumbnail from the Spek job, and above it "Which design should we use? Reply here with a, b or c." (Nate's requests, 2 November 2026). Labels are agent-written, so addresses and anything that could link, mention or break the table are removed. Only one-letter names count, because the name goes in the comment. Other files are still committed and published, just not offered.
- **The table shows each option's thesis and risk** (Nate's decision, 3 November 2026: "it will make it easier for the user to decide"), as `docs/plan.md` has it, under the thumbnail as "Why:" and "Risk:". They come from `options.json`. They sit outside any link, so besides what labels lose, an issue number and a `www.` address are removed, and each is cut at a whole word past 300 characters (my limit, to keep the columns readable). If the thumbnails never appear, the text still goes out. The plan's phone screenshots and "Look closer" picker link are left out: the links open the published HTML, and the picking stage can revisit them.
- Nothing acts on the reply yet: it stays in the thread for the picking stage. The sketches are part of the proposal Nate confirms at G2, and a sketch is picked before anything design-related is built (Nate's decisions, 2 November 2026).
- Impeccable's pick page was checked as a source of thumbnails: for HTML sketches it draws the file live in the browser and makes no image, and its comps need image generation. So the Chrome screenshot stays.

**The comment waits** (Nate's decision, 2 November 2026: send it after the thumbnails if the wait is small, so the notification contains them). On issue #11 the branch came at 03:41:05, the Spek job finished at 03:42:41 and the comment went out at 03:43:08, about two minutes, and the thumbnails added about 2 seconds to the job. The comment is held in the store, so a restart doesn't lose it, and each poll checks the page and thumbnails with a `HEAD` request. Labels go on at once. Three parts are my decisions:
- A draft with no sketches waits too, for its page, so its link doesn't 404. Nate's reason was the thumbnails.
- The wait ends after 10 minutes: five times the usual wait, long enough for a slow job and short enough that the person hears something.
- At that point the comment goes out with no images at all, even if some are live, since a partial table reads as broken. Its links work once the job has run.

**Existing `spec-review` issues** (Nate's decision, 2 November 2026: "yes, tackle issue #9"). Catch-up starts one spec run for each, issue #9 included, and that is the live check.

**Branch protection** (Nate's decision, 2 November 2026: protect `main` on the fork until the automated builds are proven reliable). The bridge's token belongs to Nate's account, so a rule GitHub enforces by account can't tell the bridge from Nate. What a ruleset on `main` can enforce without blocking Nate is no force-push and no deletion. That guards against accidents, while the bridge's create-only code is the guard against it writing `main`. It doesn't stop an automated push of ordinary commits to `main`. Rules that would, such as requiring a pull request, would also block Nate's own direct pushes and merges to `main`, which is how changes are merged today. Nate chose the first and set it on 2 November 2026: force-push and deletion blocked. That ruleset targeted no branches, so it protected nothing, as `add-issue-assignment` found. Since 9 November 2026 it targets the default branch, `~DEFAULT_BRANCH`, with no bypass, at Nate's request during `add-build-runs`. Telling the two apart needs the bridge to have its own identity, such as a GitHub App, as the plan already suggests. For now the bridge keeps using Nate's identity (Nate's decision, 2 November 2026). It will get its own later, so people can tell the bridge's comments from Nate's; that is for a later change. Nate sets the ruleset himself (task 4.1). Nate's answer, 9 November 2026, for `add-issue-assignment`: option C. `main` also requires a pull request with one approval, approvals dismissed on a new push, and code-owner review, with a `CODEOWNERS` file naming Nate, in a second ruleset that repository admins bypass, so Nate still merges directly.

**Token.** Creating a branch needs Contents: Read and write on natea/newenglandmusic, where `host-on-spark` asked for Read. Nate changes the fine-grained token's permission, for that repository only. I don't change GitHub settings.

**Order of deployment.** Without the test branch setting, the bridge reads `spec` from the fork's default branch. nycnoise's `add-spec-workflow` must therefore be merged to `main` before the bridge runs without `FABRO_WORKFLOW_REF`. Until then, any issue reaching `spec-review` would use up its one attempt on a start failure.

**Testing.**
- Bun tests use the existing fake `GitHub` and fake Fabro API, extended with refs, contents, trees and commits, and with chosen error statuses. They record every request. No real GitHub, Fabro or Daytona is touched.
- The SQLite store runs in memory.
- The live check is a manual task with Nate's go-ahead.

## Risks / Trade-offs

- **[Token scope grows]** Contents write lets the token push anywhere in the fork. → The code creates only new `change/` refs, tested by recording requests, and the token stays limited to the one repository. The ruleset on `main` blocks force-pushes and deletion, since 9 November 2026; before that it targeted no branches. A GitHub App for the bridge would let `main` refuse the bridge outright. Once others had write access, Nate added a pull-request rule (option C of `add-issue-assignment`, 9 November 2026), which his account, and so the bridge's token, bypasses as an admin.
- **[Replies during a spec run]** For up to three hours, a reply on an issue in `spec-review` starts nothing. This is unchanged behaviour, but the window is longer, so the README says so.
- **[Spek page late or failed]** → The comment waits up to 10 minutes, then goes out without images, naming the branch too. `spek.yml` never fails a commit.
- **[A lost database]** Attempts live only in `bridge.db`, and an issue stays in `spec-review` after publishing, so a bridge without its database would run every such issue again. → The later move off the Spark must carry the database over.
- **[The live check publishes]** Issue #9's draft is a real draft, published for good. With the test branch set, the draft branch starts from `change/add-spec-workflow`'s head. Its page therefore shows that branch's unmerged change too. Test pages are kept, like every page.

## Open Questions

None left. Decided, as recorded above: the bridge's own identity comes later; five rounds; sketches; issue #9; one attempt each time an issue reaches `spec-review`; `main`'s ruleset blocks force-push and deletion (in force since 9 November 2026, when it was given the default branch as its target); and, from `add-issue-assignment`, a pull request with Nate's code-owner review for everyone but admins (option C, 9 November 2026); a sketch is picked before design work is built, without G2 waiting for it.

These came after G2 (`0dcc0f6`), at Nate's request or from the live check: drafts read from Fabro's record of the run's files, the direct and inline links, the thumbnails, question, thesis and risk, the held comment, and what the review of the built change added: reporting a failed result read, clearing the attempt at the move, one-letter sketches, the give-up after a day, and retry refusing a published draft.

`docs/plan.md` was brought up to date on 3 November 2026, and `docs/discussion.md` is kept as a record of its session, with a note of what changed.
