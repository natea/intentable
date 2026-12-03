## Why

An issue on natea/newenglandmusic shows "Assignees: No one" through its whole life, so nobody can see at a glance whose turn it is. Nate wants the issue assigned to Nate while the agent is working on it or it waits on Nate, at least until the bridge has its own GitHub identity, and reassigned to the person who submitted it when more clarification is needed.

GitHub only lets a personal repository's issues be assigned to people with write access. `alex` and `sam` aren't collaborators, so they have only the read access anyone has on a public repository, and GitHub answers that neither can be assigned, even on issue 6, which Alex wrote and commented on. Nate chose on 3 November 2026 to give them write access.

## What Changes

- **The bridge assigns an issue when its holder changes.** The issue owner, Nate for now, holds it from triage on, and whenever something needs Nate, such as a run that stops. When a result asks for clarification, or a run posts a question for the issue to answer, the submitter holds it, and the issue owner is removed. When a reply starts clarify or Fabro accepts it as an answer, it goes back to the issue owner.
- **The issue owner is a setting.** `ISSUE_OWNER`, default `natea`, so a bot user with write access can take over later by changing one value. A GitHub App would need more; see the design's risks.
- **The old holder goes only once the new one is assigned.** If GitHub won't assign the new holder, for instance before they accept the invitation, the issue stays with its current holder and the bridge logs it. Only catch-up retries a failed assignment, and assignment never stops a run, a move or a comment.
- **Other assignees are left alone.** The bridge only adds the new holder and removes the old one, so someone Nate adds by hand stays.
- **Catch-up assigns only what has no assignee.** A restart gives open issues in `triage`, `needs-info` or `spec-review` their holder if they have nobody, which covers issues 9, 11 and 13. It doesn't undo a hand-made assignment. Parked issues are left alone, so issues 5 and 6 stay as they are.
- **GitHub settings, each only when Nate says so:**
  - **Alex and Sam get write access** (Nate's decision).
  - **The ruleset gets its target.** "Protect main branch" has the two rules Nate chose on 2 November 2026, blocking force-push and deletion, but targets no branches, so today it protects nothing. It should target the default branch, with no bypass. This corrects it to what Nate chose, and changes no decision.
  - **Whether `main` also requires a pull request is Nate's question at G2.** Nate weighed that rule on 2 November and chose not to have it, before anyone else had write access. Without it, Alex and Sam can push directly to the branch Render deploys from. The design sets out the options.
- **Docs:** `bridge/README.md` no longer says intake users need no write access, and says what they can now do by hand. Other records that this change makes stale are corrected.

Write access doesn't change who can start a run. That is the intake list, which already holds `alex` and `sam` on the Spark.

Out of scope:
- assigning sub-issues (they have no holder of their own);
- the bridge's own GitHub identity, which is still the only way a rule can tell the bridge from Nate;
- closing the issue or who holds it from `building` on, which come with those stages.

Depends on `add-issue-task-tracking`, deployed but not merged; this branch is cut from it.

## Capabilities

### New Capabilities

- `issue-assignment`: who an issue is assigned to in each state, and what happens when GitHub won't assign them.

### Modified Capabilities

None. Assignment adds to what the existing requirements do and changes none of them.

## Impact

- **Code:** `bridge/src/assignment.ts` (new), `github.ts`, `status.ts`, `relay.ts`, `bridge.ts`, `config.ts`, `main.ts`, `deploy/spark/retry-spec.ts`, `deploy/spark/republish-draft.ts`, and the tests' fake GitHub.
- **GitHub:** repository collaborators and rulesets. The bridge's token already has Issues: Read and write.
- **Access:** with write access, Alex and Sam can change labels by hand, which the bridge reads as an issue's state, push any branch, which runs that branch's copy of any workflow triggered by a push, and push a G2 commit, which creates sub-issues. Without a pull-request rule they can also push to `main`, and with one that needs no approval they can merge their own pull requests. Either deploys production. See the design's risks and open question.
- **People:** Alex and Sam get a GitHub notification when an issue is assigned to them, as well as the one for the question.
