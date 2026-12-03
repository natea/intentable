## MODIFIED Requirements

### Requirement: A revision is committed on top of the draft branch

For a usable revision, the bridge SHALL write one commit on `change/<name>`. Its parent is the commit the run targeted, and it holds the run's added, changed and removed files under `openspec/changes/<name>/` and nothing else, apart from the kept round of "A revision keeps the round it replaces" and the changes "Kept rounds are left as they are" leaves out. The bridge SHALL move the branch to it by fast-forward. The commit message SHALL hold only the issue number, the run's ID and links to the comments answered, never their text or the agent's, so no closing keyword reaches a build's checks.

#### Scenario: Revision committed

- **WHEN** issue 26's revision run succeeds, having changed `sketches/c.html`, `design.md` and `specs/band-discovery/spec.md`, and removed `sketches/a.html` and `sketches/b.html`
- **THEN** `change/add-band-discovery-swipe` fast-forwards to one new commit with exactly those changes and the kept round

#### Scenario: A renamed file

- **WHEN** the run's file record shows `sketches/c.html` renamed to `sketches/d.html`
- **THEN** nothing is committed, and issue 26 gets the comment that the revision couldn't be used because it moved a file, so someone can comment again

#### Scenario: A stray edit

- **WHEN** the run also changed `discovery/views.py`
- **THEN** that file isn't in the commit

## ADDED Requirements

### Requirement: A revision keeps the round it replaces

A round is the sketches one comment offered: each `sketches/<letter>.html` and `sketches/options.json` at the commit the revision run targeted. When a revision changes or removes any of them, the bridge SHALL add the round to the revision's commit, each sketch unchanged as `sketches/round-<n>-<letter>.html`, and `options.json`, when it exists, as `sketches/round-<n>-options.json`. Otherwise it SHALL keep no round.

#### Scenario: The first round kept

- **WHEN** issue 26's revision removes `sketches/a.html` and `sketches/b.html` and changes `sketches/c.html`, answering Nate's comment "i like C, but…"
- **THEN** its commit also adds `round-1-a.html`, `round-1-b.html` and `round-1-c.html` as they were at the targeted commit, `round-1-options.json`, and `round-1-feedback.md` quoting Nate's comment with its link

#### Scenario: A revision of the proposal only

- **WHEN** a revision changes `proposal.md` and no sketch
- **THEN** no round is kept

#### Scenario: A round without options

- **WHEN** the targeted commit has sketches but no `sketches/options.json`
- **THEN** the round is kept without `round-<n>-options.json`

### Requirement: A kept round records the feedback that ended it

With a kept round, the bridge SHALL add `sketches/round-<n>-feedback.md`, naming each comment the revision answers, with its author, its link and its text quoted.

#### Scenario: The feedback kept

- **WHEN** issue 26's round 1 is kept for a revision answering Nate's comment "i like C, but…"
- **THEN** `round-1-feedback.md` names natea, links the comment and quotes its text

### Requirement: Kept rounds are numbered in order

A kept round's `<n>` SHALL be one more than the highest round already kept on the branch, starting at 1.

#### Scenario: A second round

- **WHEN** the branch already has `round-1-*` files and the next revision changes `sketches/c.html`
- **THEN** the commit adds `round-2-c.html`, `round-2-options.json` and `round-2-feedback.md`, and leaves the `round-1-*` files as they are

### Requirement: Kept rounds are left as they are

A file in `sketches/` whose name starts with `round-` SHALL be a kept round's. The bridge SHALL leave out of the revision's commit any change, addition or removal the run made to such a file, and SHALL compare the result's files with the branch's without them. A kept round's sketch SHALL NOT be offered for picking.

#### Scenario: A run that deletes a kept round

- **WHEN** a revision run removes `sketches/round-1-a.html` and changes `sketches/c.html`
- **THEN** the commit keeps `sketches/round-1-a.html` as it was, and holds the change to `sketches/c.html`

#### Scenario: A kept round isn't offered

- **WHEN** the branch has `sketches/c.html` and `sketches/round-1-a.html`
- **THEN** the revision's comment offers only c, and a reply of `a` isn't a pick

### Requirement: The round's comment points to its kept sketches

When the revision's comment is posted, the bridge SHALL edit the comment that offered the kept round, the latest recorded for the draft before the revision. Its links and thumbnails of `sketches/<letter>.html` and `.png` SHALL point to `sketches/round-<n>-<letter>.html` and `.png`, without `?v=`. Its question SHALL become "**Round <n>, no longer open:** a revision replaced these sketches. They are kept as they were, and the revision is in [a later comment](<the revision's comment>).".

#### Scenario: Issue 26's draft comment edited

- **WHEN** the revision of round 1 is committed, and its comment is posted on issue 26
- **THEN** the draft's comment links `round-1-a.html`, `round-1-b.html` and `round-1-c.html` with their thumbnails, and says round 1 is no longer open, linking the revision's comment

#### Scenario: No comment recorded

- **WHEN** the draft has no comment ID recorded, as for a draft whose comment GitHub never accepted
- **THEN** the round is still kept, the revision's comment is posted, and nothing is edited

### Requirement: The revision's comment waits for the kept round's thumbnails

The revision's comment SHALL wait until the kept round's thumbnails answer, as it waits for its own, so the edited comment shows them.

#### Scenario: Round thumbnails not yet published

- **WHEN** the revision's own pages are published and `round-1-a.png` doesn't answer yet
- **THEN** the revision's comment waits, and goes out once it answers, or after the 10-minute wait without thumbnails

### Requirement: A refused edit is tried again

An edit of the round's comment that GitHub refuses SHALL be tried again on each poll, without posting the revision's comment again. A day after the revision's comment, the bridge SHALL give up with a log line.

#### Scenario: The edit refused, then accepted

- **WHEN** GitHub refuses the edit of the round's comment
- **THEN** the revision's comment isn't posted again, and the edit is made on a later poll once GitHub accepts it

#### Scenario: An edit refused for a day

- **WHEN** GitHub refuses the edit until a day after the revision's comment
- **THEN** the bridge logs that it gave up, and the comment keeps its old links
