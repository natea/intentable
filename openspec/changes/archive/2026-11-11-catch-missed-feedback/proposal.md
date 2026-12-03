## Why

On 11 November 2026 two of Nate's comments on issue 26 went unanswered, and the issue looked frozen:
- **19:06, "can we add an embeddable bandcamp player?".** Its revision run started at 19:12, aimed at the draft branch's head. At 19:16 a hand-made commit (53e9f17, keeping round 1's sketches) moved `change/add-band-discovery-swipe`. At 19:22 the bridge refused the revision, as "A draft that moved isn't overwritten" says, and asked for a new comment: "Comment again to have it revise the new draft."
- **19:28, "please add Spotify back…".** GitHub's webhook delivery failed: "context deadline exceeded (Client.Timeout exceeded while awaiting headers)". Nothing answered within GitHub's 10 seconds. The bridge logged nothing at that minute, so the request never reached it or never got its answer back through Funnel. It is the only failed delivery since the webhook was made on 9 November. GitHub doesn't redeliver on its own, and the bridge looks for missed comments only when it starts. The comment waited until Nate's next one, at 19:48, started a revision.

Nate asked "can we allow more than one sketch revision?". Several revisions already work: issue 26 had four that day. The author proposed fixing these two gaps instead, and Nate answered "yes, please look into both."

## What Changes

- **Catch-up runs every 5 minutes, not only on start.** The bridge already handles, on start, every event it might have missed:
  - new issues;
  - replies to questions;
  - `/approve`;
  - feedback and picks on waiting drafts;
  - spec and build starts.

  It now does that every 5 minutes while it runs too. So a webhook GitHub couldn't deliver is answered within about 5 minutes. A comment younger than 2 minutes is left to its webhook, so the two never handle the same comment at once. Catch-up's "to try again" log lines are written once per issue, not every 5 minutes. Two steps stay at start only:
  - the task-tracking sync;
  - giving unassigned issues their holder, so a person who unassigns an issue on purpose isn't overruled 5 minutes later.
- **A revision whose draft moved is tried again, once.** When a revision can't be used because the draft branch moved while it ran, the bridge puts its feedback back in the queue and starts a new revision on the branch's new head. The issue is told: "The draft changed while the agent worked, so the agent is revising the new draft." If the second revision also finds the branch moved, the bridge says today's message and asks for a new comment.

Out of scope:
- why Funnel or the Spark didn't answer within 10 seconds at 19:28. The Spark's Tailscale logs need root to read, and the delivery's response body needs a token with `admin:repo_hook`. Catch-up covers a missed delivery whatever its cause;
- redelivering failed webhooks through GitHub's API, which needs a new token permission (Webhooks), and catch-up makes it unnecessary;
- any limit on the number of revisions: there is none, and none is added.

## Decisions at G2

Nate confirmed the proposal on 11 November 2026, answering its open questions:
1. **Every 5 minutes**: "that seems like the right internal".
2. **The whole catch-up, not only feedback**: "sure, cover every event."
3. **One automatic retry** for a moved draft: "we'll see if one is enough."

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `issue-intake`: catch-up also runs every 5 minutes, leaving comments younger than 2 minutes to their webhooks.
- `design-feedback`: a revision refused because the draft moved is tried again once, on the new head.

## Impact

- **Code:**
  - `bridge/src/main.ts`, a 5-minute timer calling catch-up, inside the poll's guard;
  - `bridge.ts` (`catchUp` with a periodic mode: no task-tracking sync or holders, the 2-minute rule, log lines once);
  - `feedback.ts` (`catchUp` and the 2-minute rule);
  - `status.ts` (the moved-draft retry);
  - `store.ts` (a revision run's `retry` flag);
  - the moved-draft text in `feedback.ts`.
- **GitHub:** about a dozen more API calls every 5 minutes.
- **Docs:** `bridge/README.md` (catch-up), `docs/dictionary.md` (**catch-up**), `deploy/spark/README.md`, which mentions catch-up on restart.
