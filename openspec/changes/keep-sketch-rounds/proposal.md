## Why

On 11 November 2026 Nate commented on issue 26: "i like C, but instead of the photo…". The revision it started (commit 8ceb932) followed the fork's spec prompt. It deleted sketches A and B, rewrote C under its own letter, and the bridge committed that. The draft's comment from the day before then broke:
- its A and B thumbnails and links pointed at Pages files that no longer existed;
- its C thumbnail showed the new C under the old label, "Photo stack with bottom sheet".

Pages serves only what is on the draft branch now, and thumbnails are rendered when the Spek job publishes, never committed. So a design that was turned down, or the version a revision replaced, disappears from view, though it is still in git.

Nate asked: "is it possible to snapshot those so we have a history of the previous designs which were rejected?" The author offered:
- snapshot each round before a revision changes it, keeping rejected and replaced designs both;
- record the feedback that ended the round;
- keep them viewable on Pages;
- point the old comment at them.

Nate answered "yes". For issue 26 this was done by hand: commit 53e9f17 on `change/add-band-discovery-swipe` added `sketches/round-1-a.html`, `round-1-b.html`, `round-1-c.html`, `round-1-options.json` and `round-1-feedback.md`, and the old comment was edited to link them. This change makes the bridge do it for every revision.

## What Changes

- **A revision that changes the sketches keeps the round it replaces.** When a revision changes or removes a sketch (`sketches/<letter>.html`) or `sketches/options.json`, the bridge's revision commit also adds the round as it stood before:
  - each sketch, as `sketches/round-<n>-<letter>.html`;
  - `sketches/round-<n>-options.json`;
  - `sketches/round-<n>-feedback.md`, which names the comments that ended the round, with their authors, links and text.

  Rounds are numbered from 1 on each change.
- **The Spek job publishes them with thumbnails, as it does today.** The names are flat, in `sketches/`, because `bin/publish-spek-page` publishes only the `.html` files directly in that folder. No change on the fork's side is needed for that.
- **The round's comment is edited to point at them.** When the revision's comment is posted, the bridge edits the comment that offered the round:
  - its sketch links and thumbnails go to the `round-<n>-` files;
  - its question ("Reply here with a, b or c.") becomes a line saying the round is no longer open, linking the revision's comment.

  The comment then shows the designs it was posted with.
- **Kept rounds are left alone.** They are never offered for picking, which already holds, since only one-letter sketches are. A revision run's changes to them are left out of its commit. The fork's spec prompts say to leave `round-*` files as they are.

Out of scope:
- a "Previous rounds" section on the proposal page. Spek shows the change's markdown, and a sketch may link only `#` fragments, so an index page couldn't link the rounds. For now the edited comments are the index;
- revisions that change only the proposal, not the sketches: the comment's sketches still exist, so nothing is kept;
- builds, and the sketches of the first draft: there is no earlier round to keep.

## Open questions for G2

1. **Flat names, `round-1-a.html`, rather than a `rounds/1/` folder.** A folder reads better on the branch, but `publish-spek-page` and its thumbnail job would have to publish subfolders. Flat names need no change on the fork and match what issue 26 already has.
2. **The whole round is kept**, including sketches the revision didn't touch, so the old comment's links all work and each round reads on its own.
3. **The feedback's text in `round-<n>-feedback.md`.** The comments are public on the issue already. A file on a branch notifies nobody, and the bridge's rule against comment text applies to commit messages, where a closing keyword could reach a build's checks.
4. **Which comment is edited.** Today one comment carries the sketch table. The unconfirmed proposal `post-draft-before-page` moves it to a second comment, the page's comment. Whichever lands second edits the comment that holds the table.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-feedback`: a revision that changes the sketches commits the round it replaces beside them; the round's comment is edited to point at the kept round; a revision's changes to kept rounds are left out of its commit.

## Impact

- **Code:**
  - `bridge/src/drafts.ts` (`publishRevision`: the round's files, and leaving out changes to kept rounds);
  - `status.ts` (the revision's waiting comment carries the round's comment and number, and edits it when posted);
  - `github.ts` (`editComment`, a `PATCH` of `/issues/comments/<id>`);
  - `comments.ts`;
  - `store.ts` (the waiting draft's round comment and number);
  - the tests' fake GitHub.
- **The fork:**
  - `.fabro/workflows/spec/propose.md` and `revise.md` gain one line: leave `sketches/round-*` files as they are;
  - no change to `publish-spek-page` or `check-intentable-result`, which already publish and check every `.html` in `sketches/`.
- **GitHub:** one comment edit per round; an edit sends no notification. The token's Issues: Read and write covers it.
- **Pages:** more sketches per change to publish and screenshot, three per round at most.
- **Depends on:** `add-design-feedback` being archived first, since this modifies one of its requirements.
- **Docs:** `docs/dictionary.md` (**round**, **kept round**), `bridge/README.md`, and `docs/diagrams/4-sketch-pick.mmd`.
