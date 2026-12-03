## Context

`main.ts` runs `bridge.catchUp()` once after `Bun.serve` starts, then polls runs every 10 seconds behind a `polling` guard. `catchUp` (`bridge/src/bridge.ts`) walks the open issues. By state, it:
- starts triage for an unlabelled intake issue;
- takes a latest unhandled `/approve`;
- in `spec-review` or `needs-design`, calls `feedback.catchUp`, which handles the intake comments after the draft's latest comment that `commentHandled` hasn't seen, then starts pending feedback;
- starts a missing spec run;
- in `building`, catches up the build;
- in `needs-info`, claims the latest reply for `clarify`.

It ends with the task-tracking sync of published drafts and `catchUpHolders`. Every path is guarded by a store claim (`claimComment`, `commentHandled`, `hasUnfinishedRun`, `hasSpecAttempt`, `claimBuild`). A webhook's own handling runs after the 202 is sent, in `done`, which takes seconds.

A revision refused for a moved branch goes through `refuse` in `status.ts`. That posts `FEEDBACK_REPLIES.branchMoved` and calls `afterRevision`, which starts any pending feedback. The refused run's feedback stays answered by that run. `Bridge.retryRevision` (used by `deploy/spark/retry-revision.ts`) reopens a run's feedback with `store.reopenFeedback(runId)`.

## Goals / Non-Goals

**Goals:**
- an event whose webhook GitHub couldn't deliver is handled within minutes, without a restart;
- a revision lost to a moved branch is redone without anyone commenting again.

**Non-Goals:**
- finding why Funnel or the Spark timed out on 11 November;
- redelivering webhooks through GitHub's API;
- limiting revisions.

## Decisions

**One catch-up, two modes.** `catchUp({ periodic })`. Periodic skips the task-tracking sync and `catchUpHolders`. On start nothing changes. The holders are left out because a repeat would undo a person's deliberate unassignment. The sync is left out because it writes issue bodies, and its webhooks aren't the ones that go missing.

**The 2-minute rule.** In periodic mode:
- an issue whose `created_at` is less than 2 minutes ago is skipped;
- in `feedback.catchUp`, and in the `/approve` and `clarify` checks, a comment whose `created_at` is less than 2 minutes ago is skipped. In `feedback.catchUp` this means stopping there, since comments are handled in order.

A webhook's handling takes seconds, so 2 minutes leaves it room without letting a comment wait long. The store's claims already stop most double handling. The rule closes the gap where a webhook and a repeat both see a comment before either claims it, and `startRevision`'s busy check races its own run record.

**The timer.** In `main.ts`, a 5-minute `setInterval` only marks catch-up as due. The 10-second poll, inside its `polling` guard, runs `catchUp({ periodic: true })` after `watcher.poll()` when it is due. So the two never overlap, and a slow poll delays a repeat rather than skipping it. Errors are logged as on start. The interval is a constant beside `POLL_SECONDS`.

**Log lines once.** The "to try again" lines (spec attempt or build attempt without a run, a handled `/approve` with no G2, a stalled build) go through `logOnce(key, line)`, keyed by issue and kind. It is an in-memory set, so a restart logs each once more, which is wanted.

**The moved-draft retry.** In `status.ts`, the `branch-moved` refusal checks the run's new `retry` flag:
- **not set:** reopen the run's feedback (`reopenFeedback`), post `FEEDBACK_REPLIES.branchMovedRetrying`, and call `afterRevision`. That starts one revision with all pending feedback, the reopened and any that came in meanwhile, at the branch's head, and records it with `retry: true`.
- **set:** today's text and nothing else.

`startRevision` takes an optional `retry` and passes it to the run record. The store gains a `retry` column on `runs`, added with `ALTER TABLE` as `revision` was. Any other refusal is unchanged.

## Risks / Trade-offs

- [More GitHub calls] → one issue list, and one comment list per issue with a state, every 5 minutes: a dozen calls against 5,000 an hour.
- [A repeat acts on something a person meant to leave] → only on events that would have been handled had the webhook arrived. Holders are left out for that reason.
- [A comment handled by both its webhook and a repeat] → the 2-minute rule and the store's claims. A webhook delayed more than 2 minutes and the repeat could still race. GitHub gives up after 10 seconds, so a delivery that late is a redelivery by hand.
- [A retry on a branch someone moved on purpose] → the feedback is applied to their new draft, which is what a new comment would have done.

## Migration Plan

1. Merge and deploy the bridge. The `retry` column is added on start.
2. Rollback: redeploy the previous commit. The extra column is ignored.
