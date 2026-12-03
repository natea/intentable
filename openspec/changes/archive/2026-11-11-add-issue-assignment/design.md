## Context

Issues have a state label, which the bridge moves, and no assignee. `moveState` in `labels.ts` makes the moves, `RunWatcher` in `status.ts` applies results and reports failures, `QuestionRelay` in `relay.ts` posts questions and takes answers, and `Bridge` in `bridge.ts` starts runs and does catch-up.

What GitHub answered on 3 and 4 November 2026:
- `GET /assignees/natea` says yes; `alex` and `sam` say no, and so does `GET /issues/6/assignees/alex`, though Alex wrote issue 6 and commented on it.
- Only `natea` is a collaborator, and no invitations are pending. A personal repository has no triage role.
- The ruleset "Protect main branch" is active, with `include: []` as its branch condition, and `GET /rules/branches/main` returns nothing. An empty condition targets nothing, so `main` isn't protected from force-push or deletion today, despite what `add-spec-runs` recorded. It has no bypass actors.

## Goals / Non-Goals

**Goals:** the Assignees box says whose turn it is; the person asked gets a notification; a bot user with write access can later become the issue owner by changing one setting.

**Non-Goals:** enforcing who may reply, since replies are still governed by the intake list; holders for later stages; assigning sub-issues.

## Decisions

**Write access for Alex and Sam** (Nate's decision, 3 November 2026, over unassigning with an @mention, or moving to an organization for its Triage role). It doesn't affect who can start a run. That is the intake list and its pinned account IDs, and the bridge doesn't read `author_association`. The Spark's list already holds both.

**Assign at changes, not on every poll.** A hand-made assignment should stick, so the bridge only acts when the holder changes, and catch-up only fills in nobody. If Nate clears the assignees on purpose, a restart fills them again. These are the author's decisions, not Nate's, as are the cases below where the agent can't go on, which Nate didn't list but which follow from "assigned to me".

**Who holds what.** A small `assignment.ts`: `holdBy(issue, holder)` and the rules that call it. Called with the issue owner from:
- `RunWatcher.runStarted`, for a triage or clarify run, which is the path a resumed run shares with a new one. A spec run starts on an issue the move to `spec-review` already assigned;
- `RunWatcher.apply`, straight after the move, for `spec-review`, and when the move is refused. Parked is left as it is, so it stays with the issue owner;
- `RunWatcher.publishDraft`, once the draft is published, since a question answered in Fabro during the run can leave it with the submitter while it waits for G2;
- `RunWatcher.runStartFailed`, `stopped`, `noResult` and `draftNotPublished`, which all say Nate will look at it;
- `QuestionRelay.relay`, for a question only Nate can answer, which is posted as one Nate will answer in Fabro;
- `QuestionRelay.answer`, when Fabro accepts an answer, or answers 409, or refuses it, and when the question has gone. A reply that doesn't fit changes nothing, because the question is still waiting on the submitter.

Called with the submitter from:
- `RunWatcher.apply`, straight after the move, when the result names `needs-info`. That includes clarify asking again, which is `needs-info` to `needs-info`, and changes no label. It comes before the labels, which can throw, and before the message;
- `QuestionRelay.relay`, after the checks that skip a question already posted, and before the question is posted.

`holdBy` comes before the comment, because a comment can throw and a finished run isn't retried, so the assignment would be lost. The one exception is a refused move, where `moveState` posts its own comment first, so a failed comment there loses the assignment. In `QuestionRelay.answer` it is queued straight after `markAnswered`, with no wait in between, so a poll can't queue the submitter first for the next question.

Which is the "old holder" is simple: moving to the submitter removes the issue owner, and moving to the issue owner removes the submitter. If they are the same person, it adds them and removes nobody. Logins are compared without regard to case, and `ISSUE_OWNER` is lowercased like the intake list.

**A question goes to the submitter, even if someone else replied.** If Sam's reply on Alex's issue leads to another question, Alex is assigned. The request said the person who originally submitted it. Sam can still answer, because any intake user can. This is the author's reading.

**Add, check, then remove.** `POST /issues/N/assignees` answers with the issue and, per GitHub's docs, leaves out anyone it can't assign rather than failing. So the bridge reads `assignees` in that answer, and calls `DELETE /issues/N/assignees` for the old holder only if the new one is listed. Adding and removing, rather than a `PATCH` that replaces the list, keeps anyone added by hand. Both calls use `strict`, because `call` doesn't throw on a 404.

**One change at a time for each issue.** An answer arrives on the webhook while polling runs on its own timer, so two changes can overlap, and each could remove the other's new holder, leaving nobody. `holdBy` runs them in a queue per issue, as `TaskTracker` does for a change.

**Failures don't stop anything.** Assignment is a visible hint, not part of the loop. `holdBy` catches and logs, so a failed assignment can't lose a question or leave a run unwatched. It reads the submitter inside the same protection. Only catch-up retries a failed assignment, and only if the issue has nobody, so otherwise the old holder stays until the next change. Until someone accepts the invitation, the issue stays with Nate, and a line in the log says so.

**The notification comes with the question.** The assignment happens first, so a person who opens GitHub from the email about being assigned finds the question has arrived or arrives within moments.

**Catch-up runs last, on a fresh list.** After its other work, and whether or not there is a task tracker, for each open issue with nobody that is neither a pull request nor one the bridge created, in `triage`, `needs-info` or `spec-review`: a question waiting from an unfinished run means the submitter; `needs-info` with no unfinished run means the submitter; anything else means the issue owner. So catch-up can't assign the submitter and then, moments later, the issue owner.

**The ruleset's target.** Point ruleset 26405745 at `~DEFAULT_BRANCH`, with its two rules and no bypass actors. A bypass applies to every rule in a ruleset, so adding one here would let Nate's account, and the bridge's token, which belongs to it, force-push or delete `main`. Merges to `main` are fast-forwards of the ref, so they still pass.

**Testing.** Bun tests with the fake `GitHub`, extended with `assignees` on issues, the two assignee calls and a set of people it won't assign. No real GitHub is touched. The live check is a manual task.

## Risks / Trade-offs

- **[Write access is wide]** Alex and Sam can now do more than this change needs. → They are known collaborators working in GitHub's web pages, so these are guards against mistakes, not against them.
  - They can change state labels by hand, and the bridge reads labels as state. A wrong label could start or strand work. In particular, removing `state:parked` from issue 5 or 6 means the next restart triages it, and setting `state:spec-review` starts a spec run.
  - They can push any branch, which runs that branch's copy of any workflow triggered by a push, and such a workflow can ask for a write token, as `spek.yml` does. The repository holds no secrets today, and the ruleset stops those tokens force-pushing or deleting `main`.
  - They can push the G2 commit, which creates sub-issues. G2 stays Nate's by agreement, and nothing about building may rest on that commit, as `add-issue-task-tracking` already says. That change's design says only Nate's account can push one, so it needs correcting.
  - They can merge to `main` unless the open question below rules it out, and a merge deploys production and can change `.fabro/workflows`. G4 is Nate's.
  - They can edit other people's comments, so `author: natea` in a run's `issue_thread` no longer proves Nate wrote the words.
- **[A rule can't tell the bridge from Nate]** The bridge and Fabro use `natea`, so no rule on `main` that exempts Nate stops them, as `add-spec-runs` records. → The bridge's create-only code is still the guard. Its own identity remains the follow-up, and now matters more.
- **[GitHub's silent refusal]** Reading the answer's `assignees` relies on GitHub's documented behavior. → A live task checks it with someone who can't be assigned, before they are invited.
- **[A holder can go stale]** A question posted to the issue that Nate answers in Fabro instead leaves the issue with the submitter until the run's next step, and a failed assignment stays until the next change. → Both are visible, and Nate can reassign by hand.
- **[A later identity for the issue owner]** The cases where the agent can't go on assign the issue owner, so if `ISSUE_OWNER` became a bot, the box would name the bot on Nate's turn. GitHub App bots also generally can't be assignees, though a bot user with write access could. → The change that adds the identity has to settle both. Today the two are the same person.
- **[The queue is per process]** `retry-spec.ts` and `republish-draft.ts` have their own queues, so they could overlap the running bridge. → Only Nate runs them, so this is left as it is.
- **[More notifications]** Each change of holder notifies. → It happens at most once per turn in the conversation, and an assignment Nate makes by hand sends Nate nothing new.
- **[Several intake users]** Assigning the submitter may be wrong when someone else on the list is the one who knows. → Nate can reassign by hand, and it sticks until the next change of holder.

## Migration Plan

1. Merge order: this change after `add-issue-task-tracking`.
2. Deploy. Catch-up assigns issues 9, 11 and 13 to Nate. Issues 5 and 6 stay parked with nobody.
3. Check GitHub's answer for an unassignable person (task 4.1), while Alex and Sam aren't collaborators.
4. At Nate's word, correct the ruleset's target, then apply Nate's answer to the open question, then invite `alex` and `sam` with write access. Nothing is invited before `main` is protected as Nate chooses.
5. Rollback: restore `~/intentable.before-*` on the Spark. Assignees already set stay, and do no harm.

## Open Questions

**Answered, 9 November 2026: option C.** Nate chose it with his G4. Task 4.3 applies it.

**For Nate at G2: does `main` also require a pull request, now that others have write access?** On 2 November 2026 Nate chose force-push and deletion blocking only, partly because a pull-request rule would block Nate's own direct merges. A separate ruleset with a bypass for repository admins (`bypass_mode: always`) can avoid that, which is a new fact. None of the options below has been tested live.

| Option | Alex and Sam can | G4 rests on |
|---|---|---|
| A. No pull-request rule, as chosen on 2 November | push directly to `main` | agreement |
| B. Second ruleset: pull request with one approval, and approvals dismissed on a new push | merge once the other one approves | agreement |
| C. As B, with a `CODEOWNERS` file naming Nate and code-owner review required | merge only with Nate's approval | the rule |

The author recommends C, since G4 is Nate's and a merge deploys production. It adds one file to the fork's `main`, which has to land before the rule, or code-owner review requires nobody, and that push runs CI and deploys. Dismissing approvals on a new push is what stops more commits being added after Nate approves. Whichever is chosen, the first ruleset keeps no bypass, and the bridge and Fabro are not stopped by it, since they are `natea`.
