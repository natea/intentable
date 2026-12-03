## 0. Before

- [x] 0.1 Archive `add-design-feedback` (its requirement "A revision is committed on top of the draft branch" is modified here), after its live check 6.2.

## 1. The round in the commit

- [x] 1.1 In `bridge/src/drafts.ts`, `publishRevision`:
  - drops the run's changes to `sketches/round-*`;
  - compares the result's files without them;
  - when a one-letter sketch or `options.json` changed or was removed, adds round `<n>` from `before`, with `round-<n>-feedback.md` built from the answered comments.

  It returns the round number, or none. Verify with tests for every scenario of "A revision keeps the round it replaces", "Kept rounds are numbered in order" and "Kept rounds are left as they are", and the three of "A revision is committed on top of the draft branch".
- [x] 1.2 Pass the answered comments' authors, links and bodies from `status.ts` to `publishRevision`. Verify with "The feedback kept".

## 2. The edit

- [x] 2.1 Add `GitHub.getComment(id)` and `GitHub.editComment(id, body)`, with the routes in the tests' fake GitHub, which records edits. Verify with a `github.test.ts` test of each request.
- [x] 2.2 In `store.ts`:
  - `waiting_drafts` gains `round` and `round_comment` with `ALTER TABLE`;
  - add a `round_edits` table and its methods.

  Verify that a store made by today's schema gains the columns, a fresh store accepts the same row, and both survive reopening the file.
- [x] 2.3 In `drafts.ts`, the pure `roundComment(body, change, round, revisionUrl)`. Verify with tests on a draft comment and a revision comment as `draftLine` builds them, and on a comment with neither question.
- [x] 2.4 In `status.ts`:
  - the revision's waiting row records the round and the draft's comment ID, and also waits for the kept round's thumbnails;
  - posting it writes a `round_edits` row;
  - each poll works through `round_edits`.

  Verify with "Issue 26's draft comment edited", "The edit refused, then accepted", "No comment recorded", "Round thumbnails not yet published" and "An edit refused for a day", and a restart between the post and the edit. Then `bun test` and the type check.

## 3. The fork

- [x] 3.1 In nycnoise, on a `change/keep-sketch-rounds` branch, add to `.fabro/workflows/spec/propose.md` (revision step 2) and `revise.md` (step 4): "Leave files in `sketches/` whose names start with `round-` as they are." Open its PR for Nate's G4, to merge before the bridge deploys. (natea/newenglandmusic#72)

## 4. Docs

- [x] 4.1 Add **round** and **kept round** to `docs/dictionary.md`, and say in **sketch** that a kept round's sketches aren't offered. Describe keeping rounds and the edit in `bridge/README.md` and in `docs/diagrams/4-sketch-pick.mmd`'s notes.

## 5. Live check

- [ ] 5.1 With Nate's G4 and go-ahead: merge, deploy, and on the next revision that changes sketches, check that:
  - the commit holds `round-<n>-*`;
  - Pages serves them with thumbnails;
  - the round's comment is edited to them once the revision's comment is out.

  On issue 26, that is round 2.
