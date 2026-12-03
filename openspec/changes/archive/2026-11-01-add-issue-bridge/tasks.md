## 1. Project setup

- [x] 1.1 Create the Bun project in `bridge/` (TypeScript, `bun test`, no runtime dependencies), with config loading from `~/.intentable/bridge.env` (including `INTAKE_USERS` and the optional `FABRO_WORKFLOW_REF`) and `~/.fabro/dev-token` that fails clearly when a value is missing and never prints one. Verify `bun test` runs and a test for missing config passes.
- [x] 1.2 Add the SQLite store (`bun:sqlite`) for handled deliveries, started runs, posted questions and handled comments, with a temporary database in tests. Verify its tests pass.
- [x] 1.3 Add the test kit: signed fixture payloads, a fake GitHub API, a fake Fabro API and a stand-in `fabro` executable. Verify a smoke test uses all four without network access.
- [x] 1.4 Write `docs/dictionary.md` with the terms the design lists, and use them in the code's names. Verify every term in the specs' requirement names appears in it.

## 2. Issue intake

- [x] 2.1 Check signatures and answer 202 before any work, and add tests for "Bad or missing signature" and "Valid signature"
- [x] 2.2 Ignore events the bridge doesn't handle, and add tests for "Another repository", "Ping", "Comment on a closed issue" and "Other actions and pull requests"
- [x] 2.3 Deduplicate deliveries, forgetting a delivery whose run couldn't start, and add tests for "Redelivered event" and "Redelivery after a failed start"
- [x] 2.4 Check the author against the intake list before starting a run, matching usernames without regard to case and recording each listed user's numeric ID on first sight, and add tests for "Someone not on the list opens an issue", "A listed username now belongs to another account" and "Someone not on the list comments while waiting for information"
- [x] 2.5 Start runs through `fabro run` with the workflow and no branch (or `FABRO_WORKFLOW_REF` when set), `--environment daytona`, `--target natea/newenglandmusic`, the five issue inputs and the `issue=<number>` label, without a shell. Add tests for "Triage run for issue 42" and "Test branch from configuration".
- [x] 2.6 Route events: an opened issue gets `state:triage` and starts triage; an intake user's comment starts clarify only in `state:needs-info`, with no question waiting, no unfinished run and no bridge marker. Add tests for "Issue opened", "Reply while waiting for information", "Second comment while clarify is running", "Comment on an issue in another state" and "The bridge's own comment".
- [x] 2.7 Catch up on start, skipping pull requests and following the one-run rule, and add tests for "Issue opened while the bridge was down", "Reply written while the bridge was down" and "Catch-up skips pull requests and busy issues"

## 3. Label protocol

- [x] 3.1 Create missing labels at start, reading every page of the repository's labels first, with descriptions that name roles. Add tests for "Missing issue labels", "Missing state labels" and "More labels than one page".
- [x] 3.2 Move states one at a time along the allowed steps, refusing and reporting the rest in plain words. Add tests for "Moving from triage to needs-info", "Clarify finishes the questions", "A gated step is not allowed yet" and "Refused move".
- [x] 3.3 Read the state from GitHub labels each time, and add a test for "State changed by hand"

## 4. Run status

- [x] 4.1 Comment when a run starts, with the run link marked as Nate's, and when it can't start, removing the `state:triage` added for the attempt. Add tests for "Triage starts" and "Run could not start".
- [x] 4.2 Poll watched runs every 10 seconds, treating each Fabro status as the design's table says. On success, read the last step's highest-retry `.intentable/result.json`, check it, apply nothing if the move is refused, then apply labels (replacing each group's label), state and message. Add tests for "Triage asks for more information", "Clarify finds the issue clear", "Result missing" and "Result names a state label".
- [x] 4.3 Report failed, dead and missing runs in plain words without changing labels, and stop watching them. Add tests for "Run fails" and "Run removed from Fabro".

## 5. Question relay

- [x] 5.1 Post each waiting question once, oldest first, with lettered choices and reply instructions. Add tests for "Multiple-choice question" and "Question already posted".
- [x] 5.2 Send answers in Fabro's shapes: multiple choice by option key or as text when free text is allowed, yes and no, "not quite: …" as text or as no, and free text. Add tests for "Choice by letter", "Free text allowed", "Not quite, with free text allowed", "Not quite, without free text" and "Free-text reply".
- [x] 5.3 Report replies that don't fit, answers Fabro rejects and multi-select questions in plain words, keeping the question waiting. Add tests for "Reply that doesn't fit", "Multi-select question" and "Fabro rejects the answer".
- [x] 5.4 Take answers only from the intake list, and add tests for "Another intake user answers" and "Someone not on the list replies"
- [x] 5.5 Comment the answer Fabro accepted, and add a test for "Answer confirmed"

## 6. Guide and live check

- [x] 6.1 Write `bridge/README.md`. It covers:
  - what the bridge does, and the intake list (Alex and Sam can't change labels by hand without write access, so that stays with Nate);
  - the `bridge.env` values and the GitHub token's permissions;
  - how to start the bridge and expose it with Tailscale Funnel;
  - how to add the repository webhook (`issues` and `issue_comment` events, the secret);
  - the workflow contract for nycnoise;
  - deleting leftover Daytona sandboxes.

  Verify by following it on Nate's Mac.
- [x] 6.2 Manual check with a stand-in `triage` workflow on a branch of natea/newenglandmusic. The workflow writes a fixed result and asks one multiple-choice question. For this check only, set `FABRO_WORKFLOW_REF` to that branch. Open a test issue as someone on the intake list and another as someone who isn't, and verify:
  - the bridge starts one run, for the listed person's issue only;
  - it posts and relays the question;
  - it applies the labels and state, and comments the result.

  Record the issue and run IDs here, and delete the run's Daytona sandbox afterwards.

  Done 1 November 2026, on branch `intentable-bridge-check` (deleted afterwards), with `natea` as the only intake user:
  - Issue #7 (run 01M6AH7C942KVWHB0ANGE9MVNH) found four bugs, each fixed with a test that fails without the fix: inputs need quoting as TOML strings, `fabro run --json` prints multi-line JSON, question IDs like `ask#2` need escaping in URLs, and Fabro accepts answers with 204.
  - Issue #8 (run 01M6AJ4WTVAAFD14HGCESQTJHB) ran clean: `state:triage` and the start comment, the question with lettered choices, the reply "A", "received the answer", then `type:feature`, `clarity:2`, `state:needs-info` and the result message.
  - Not on the list: catch-up left Alex's issues #5 and #6 untouched on every start; Nate accepted that as the check.
  - Closing #7 and #8 with a comment showed the bridge reacting to comments on closed issues; fixed with a new scenario.
  - Following the README worked: the settings file, Tailscale Funnel, the webhook (its ping answered 202), and `bun start`.
- [x] 6.3 Run `bun test` for the whole bridge and verify it passes
