## 1. Catch-up every 5 minutes

- [x] 1.1 In `bridge/src/bridge.ts`:
  - `catchUp({ periodic })` skips the task-tracking sync and `catchUpHolders` when periodic;
  - in periodic mode, issues and comments under 2 minutes old are skipped (in `feedback.ts`'s `catchUp`, the `/approve` check and the `clarify` check);
  - the "to try again" lines go through `logOnce`.

  Verify with tests for every scenario of "Catch-up also runs every 5 minutes", "A repeat leaves new events to their webhooks", "Some catch-up steps run only on start" and "Retry hints are logged once", keeping every "caught up on start" scenario passing.
- [x] 1.2 In `main.ts`, the 5-minute timer inside the poll's guard. Verify by test or by reading that the guard is shared, then `bun test` and the type check.

## 2. The moved-draft retry

- [x] 2.1 In `store.ts`:
  - the `retry` column on `runs`, added with `ALTER TABLE`;
  - `startRevision` passes `retry`.

  Verify that a store made by today's schema gains the column and survives reopening.
- [x] 2.2 In `status.ts`, the `branch-moved` refusal reopens the feedback and starts one revision marked as a retry, or says today's text when the run was one. Add `FEEDBACK_REPLIES.branchMovedRetrying`. Verify with "Revised again on the new head", "Moved again" and "Other feedback waiting", keeping "The branch moved" passing.

## 3. Docs

- [x] 3.1 Update **catch-up** in `docs/dictionary.md` (on start and every 5 minutes, and what the repeats skip), `bridge/README.md`, and `deploy/spark/README.md` where it describes catch-up on restart (it doesn't, so it is unchanged). Verify each quoted reply is the code's text.

## 4. Live check

- [ ] 4.1 With Nate's G4 and go-ahead, merge and deploy. Then:
  - restart nothing, and confirm from the log that a repeat runs every 5 minutes;
  - on the next waiting draft, confirm a comment is answered by its webhook, not twice.

  If a delivery fails in the following days (`gh api repos/natea/newenglandmusic/hooks/<id>/deliveries`), confirm a repeat handled it.
  - 11 November 2026: merged (b61a1b5) and deployed; the bridge restarted at 21:21:36 UTC. Archived the same day with this check left as a follow-up: a repeat logs nothing when it finds nothing, so it is confirmed when one handles a missed delivery.
