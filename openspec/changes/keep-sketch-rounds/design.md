## Context

`DraftPublisher.publishRevision` (`bridge/src/drafts.ts`) reads the run's changed files from Fabro, keeps those under `openspec/changes/<name>/`, and reads the folder at the targeted commit (`before`). It checks that the result's `files` match the folder after the change, writes one commit with `commitTree`, and fast-forwards the branch. `status.ts` then stores a `waiting_drafts` row for the revision's comment. `postReadyDrafts` posts it once the pages serve the revision's text, and records the comment's ID in the draft's state (`setDraftState({ commentId })`). So when a revision is committed, the draft's state still holds the ID of the comment that offered the round being replaced.

The fork's prompt (`propose.md`, revision step 2) has the agent delete the unpicked sketches and rewrite the picked one under its letter. `bin/publish-spek-page` publishes every `.html` directly in `sketches/`, with a thumbnail rendered beside it, and replaces the published folder whole. `check-intentable-result` checks every `.html` there for safety, and lists the change folder's files as the result's `files`. `sketches()` and `offeredLetters()` in `drafts.ts` take only one-letter names.

No `editComment` exists in `github.ts`. The unconfirmed `post-draft-before-page` proposes one too.

## Goals / Non-Goals

**Goals:**
- every design a comment showed stays viewable, with its thumbnail, after a revision replaces it;
- the comment that showed it still shows it, and says the round is over;
- the feedback that ended a round is kept beside it.

**Non-Goals:**
- a page listing a change's rounds;
- keeping anything from builds or from the first draft;
- recovering rounds lost before this change, beyond issue 26's, which was kept by hand.

## Decisions

**The bridge keeps the round, not the agent.** The bridge already has the round's files at the targeted commit (`before`) and writes the commit. Having it copy them is deterministic, and costs no prompt rule the agent might miss. The prompts gain one line, so the agent doesn't trip over the files: "Leave files in `sketches/` whose names start with `round-` as they are."

**When.** A round is kept when the run changed or removed a one-letter sketch or `sketches/options.json`. Every sketch of the round is copied, touched or not, so the old comment's links all work.

**Names.** The names are `sketches/round-<n>-<letter>.html`, `round-<n>-options.json` and `round-<n>-feedback.md`. `<n>` is one more than the highest `round-<n>-` already in `before`. They are flat because the publisher and its thumbnail job read only `sketches/*.html`. A `rounds/<n>/` folder would need both changed on the fork, and issue 26's backfill already uses the flat names. Being in `sketches/`, kept rounds are subject to the after-G2 rule like any sketch, which allows them.

**The feedback file:**

```
# Round <n>

The sketches the draft offered at <targeted commit>, as they were. A revision replaced them in answer to:

## [<author>'s comment](<link>)

> <text, each line quoted>
```

It contains one section per comment the revision answers, from `store.feedbackOf(runId)`, which holds the author and body. The text is quoted so its own headings don't break the file. The commit message keeps only links, as today.

**Leaving kept rounds alone.** In `publishRevision`, any file of the run under `sketches/round-` is dropped from `set` and `removed` before the checks. The comparison of `result.files` with the folder after the change ignores `sketches/round-*` on both sides, since the checker lists whatever the agent left. The kept round's files are added to `set` after the checks, so the result's list never has to name them.

**The edit.** A revision's waiting row gains:
- `round` (n);
- `round_comment` (the draft's `commentId` read before the commit).

The row also waits for the kept round's thumbnails. They are published in the same Spek job as the revision's pages, but a reader of the edited comment should see them. When the revision's comment is posted, the bridge writes a `round_edits` row:
- comment ID;
- issue;
- change;
- round;
- the revision comment's URL;
- time.

It then drops the waiting row, as today. Each poll, every `round_edits` row:
1. reads the comment, through a new `GitHub.getComment`;
2. rewrites it;
3. `PATCH`es it through a new `GitHub.editComment`;
4. on success, drops the row; past a day, drops it with a log line.

The edit lives in its own table, so the waiting row's posting stays as it is and the revision's comment can't go twice.

**The rewrite** is a pure function in `drafts.ts`:
- every `PAGES_BASE/changes/<change>/sketches/<letter>.(html|png)` URL, with any `?v=…`, becomes `sketches/round-<n>-<letter>.<ext>`;
- the line holding the comment's question becomes the round line;
- the alt texts and labels stay.

The comment's question is one of `drafts.ts`'s two texts, "Reply here with …" and "Reply with <x> to use this design…", so the rewrite finds the line by the exported text builders, not a guess. If neither is found, as for an older comment, the round line is put above the table. The footer and marker are kept, since the read body already has them, so no helper is needed in `comments.ts` beyond what `post` does.

**Issue 26.** Its round 1 was kept by hand in 53e9f17, and its draft comment edited. Its next revision finds `round-1-*` in `before` and keeps round 2.

## Risks / Trade-offs

- [More to publish] → each round adds up to three sketches for the Spek job to copy and screenshot. Revisions are capped at a few per change, and the thumbnails take seconds.
- [The agent edits a kept round anyway] → the change is dropped from the commit, so the round stays as it was. The run's own checks pass, since kept rounds are safe sketches.
- [The rewrite misses a link the comment holds in another form] → a link left alone points at the current sketch, which is today's behaviour. The tests use the comment texts `drafts.ts` builds.
- [A revision of a revision before its comment is posted] → `One revision at a time` already holds new feedback until the comment is out, so the round comment read at commit time is the latest.
- [A comment edited as `natea`] → like every bridge comment, until the planned GitHub App. An edit sends no notification.
- [Overlap with `post-draft-before-page`] → both add `editComment`. Whichever lands second reuses the first's. If that change lands, the round's comment is the page's comment, the one holding the sketch table, so `round_comment` must be that ID.

## Migration Plan

1. Archive `add-design-feedback`, whose requirement this modifies.
2. Merge the fork's prompt line, then this change. Deploy the bridge. `round_edits` is a new table, and the waiting row's new columns are added with `ALTER TABLE`, as the store does today. A row from before has no round and edits nothing.
3. Rollback: redeploy the previous commit. Kept rounds stay on branches as plain files. Today's bridge never offers them, since their names aren't one letter.
