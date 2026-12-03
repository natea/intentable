# proposal-drafts Specification

## Purpose
How the bridge turns a succeeded `spec` run into a `change/<name>` draft branch on the fork, and tells the issue where to read the proposal, without ever rewriting a branch.

## Requirements

### Requirement: A succeeded spec run's draft is committed to its draft branch

When a `spec` run succeeds with a usable result, the bridge SHALL create the draft branch `change/<name>` on natea/newenglandmusic, starting from the commit the run targeted. Its one new commit, "Draft proposal <name>", SHALL add the proposal files (the files Fabro records the run as adding under `openspec/changes/<name>/`) there, with the link line `issue-task-tracking` requires on `proposal.md`, `design.md` and `tasks.md`, change nothing else, and have the review summary, `.intentable/review.md` from the stage that wrote the result, as its body, cut to 60,000 characters.

#### Scenario: Draft committed

- **WHEN** a `spec` run for issue 42 that targeted commit `abc123` succeeds with the change `add-venue-hours`, and Fabro records it adding `.openspec.yaml`, `proposal.md`, `design.md`, `tasks.md` and `specs/venues/spec.md` under `openspec/changes/add-venue-hours/`
- **THEN** natea/newenglandmusic gets the branch `change/add-venue-hours`, whose one commit on top of `abc123` is "Draft proposal add-venue-hours", adds exactly those five files under `openspec/changes/add-venue-hours/`, and has the review summary as its body

#### Scenario: Summary from the result's stage

- **WHEN** the stage that wrote the result holds `.intentable/review.md` at retries 0 and 1
- **THEN** the commit body is retry 1's text

#### Scenario: Only the change's folder

- **WHEN** Fabro records the run also adding `core/views/venue.py`
- **THEN** the commit doesn't contain it

#### Scenario: Text while the sandbox lives

- **WHEN** Fabro gives a file's contents, because the run's sandbox still exists
- **THEN** the commit holds those contents, plus that link line where `issue-task-tracking` requires it

#### Scenario: Text from the stored diff

- **WHEN** the sandbox is gone and Fabro gives a file's unified patch instead
- **THEN** the commit holds the file rebuilt from the patch, plus that link line where `issue-task-tracking` requires it, and a patch that isn't one whole new file is refused

### Requirement: Draft names are checked before they are committed

The bridge SHALL commit nothing when:
- the change name isn't lowercase letters, digits and single hyphens, at most 60 characters;
- the draft branch already exists;
- `openspec/changes/<name>/` already exists at the run's commit.

#### Scenario: Branch already exists

- **WHEN** a `spec` run for issue 42 names `add-venue-hours`, and `change/add-venue-hours` exists on the fork
- **THEN** the bridge changes no branch, and issue 42 gets the comment that the draft couldn't be published

#### Scenario: Unsafe name

- **WHEN** a `spec` result names the change `x/../../main`
- **THEN** the bridge commits nothing, and comments that the agent gave no result it could use

#### Scenario: Change folder already at the base

- **WHEN** `openspec/changes/add-venue-hours/` exists at the commit the run targeted
- **THEN** the bridge commits nothing, and comments that the draft couldn't be published

### Requirement: Draft files are checked before they are committed

The bridge SHALL commit nothing when:
- a proposal path, taken relative to the change folder, is empty, absolute, contains `..` or a backslash, or starts with `.git`;
- a proposal file isn't a whole new text file: not added, binary, sensitive or truncated;
- Fabro's record of the run's files is truncated;
- there are no proposal files, or more than 100;
- the files differ from the result's `files` list;
- the review summary is missing.

#### Scenario: Unsafe path

- **WHEN** a proposal file's path is `openspec/changes/add-venue-hours/../../../bridge/src/main.ts`
- **THEN** the bridge commits nothing, and comments that the draft couldn't be published

#### Scenario: No files or too many

- **WHEN** Fabro records no proposal files, or 101
- **THEN** the bridge commits nothing, and comments that the draft couldn't be published

#### Scenario: A file missing

- **WHEN** the result lists `design.md`, but Fabro records no such file
- **THEN** the bridge commits nothing, and comments that the draft couldn't be published

### Requirement: A draft that can't be published is reported

When a draft is refused, or reading the run's artifacts or files or writing the branch fails for any reason before the branch exists, the bridge SHALL:
- comment on the issue in plain words that the agent's draft couldn't be published and Nate will look at it, with the run's link for Nate;
- leave the labels unchanged;
- delete the run's sandboxes as for any succeeded run, since the files stay in Fabro's record.

#### Scenario: Fabro fails while reading the result

- **WHEN** Fabro answers 503 listing a succeeded spec run's artifacts
- **THEN** the issue gets the comment that the draft couldn't be published, the bridge stops watching the run, and its sandbox is deleted

#### Scenario: No commit recorded for the run

- **WHEN** a succeeded spec run has no target commit recorded
- **THEN** the bridge commits nothing, and comments that the draft couldn't be published

#### Scenario: GitHub refuses the write

- **WHEN** GitHub answers 403 to the bridge's tree request for issue 42's draft
- **THEN** issue 42 gets the comment that the draft couldn't be published, its labels are unchanged, and the bridge stops watching the run

### Requirement: A draft can be published again by hand

`deploy/spark/republish-draft.ts <run-id>` SHALL publish a succeeded `spec` run's draft from Fabro's record of it, with the same checks, commit and link comment as the bridge, without starting a run. It SHALL refuse a run that isn't a recorded `spec` run that Fabro reports as succeeded. When it can't publish, it SHALL say why in the terminal and post nothing on the issue.

#### Scenario: Published after the token was fixed

- **WHEN** issue 42's draft couldn't be published because GitHub answered 403, and after the token is fixed Nate runs the command with that run's ID
- **THEN** `change/add-venue-hours` is created and issue 42 gets the link comment, and no new run is started

#### Scenario: Not a spec run

- **WHEN** the command is given the ID of a `clarify` run
- **THEN** it publishes nothing and says why

#### Scenario: Already published

- **WHEN** the command is run again for a draft whose branch now exists
- **THEN** it says the branch exists, and posts nothing on the issue

### Requirement: The bridge creates draft branches and never rewrites one

The bridge SHALL create Git references on natea/newenglandmusic only as new `change/<name>` branches. It SHALL update an existing reference only by fast-forwarding a draft branch: to record G2 (see `proposal-confirmation`), to put a build's work on it (see `change-builds`), or to commit a revision on it (see `design-feedback`). It SHALL never force-update or delete a reference.

#### Scenario: Refs written

- **WHEN** the tests record every GitHub request the bridge makes while publishing a draft
- **THEN** the only reference written is one `POST` creating `refs/heads/change/<name>`, and no request updates or deletes a reference

#### Scenario: Refs written for G2 and a build

- **WHEN** the tests record every GitHub request the bridge makes while recording G2 for issue 14 and publishing its build
- **THEN** the only references written are two updates of `refs/heads/change/export-venues-csv`, each with `force` false, and no request creates, force-updates or deletes a reference

#### Scenario: Refs written for a revision

- **WHEN** the tests record every GitHub request the bridge makes while committing issue 26's revision
- **THEN** the only reference written is one update of `refs/heads/change/add-band-discovery-swipe` with `force` false, and no request creates, force-updates or deletes a reference

### Requirement: The issue is told where to read the proposal

After the draft is committed, the bridge SHALL:
- apply the result's labels;
- post the result's message, followed by a line with inline links: a direct link to the change on its proposal page, `https://natea.github.io/newenglandmusic/changes/<name>/#/changes/<name>`, the draft branch, and the run's link;
- leave the issue in `spec-review`.

When the result says `reviewed: not-passed`, the line SHALL say the reviewers didn't pass the draft.

#### Scenario: Link posted

- **WHEN** the draft `add-venue-hours` is committed for issue 42 with the message "This covers opening hours on venue pages."
- **THEN** issue 42 gets a comment with that message and a line with inline links to `https://natea.github.io/newenglandmusic/changes/add-venue-hours/#/changes/add-venue-hours` and `change/add-venue-hours`, and stays in `state:spec-review`

#### Scenario: Reviewers not satisfied

- **WHEN** the result says `reviewed: not-passed`
- **THEN** that line says the reviewers didn't pass the draft

#### Scenario: Needs design

- **WHEN** the result's labels are `needs-design`
- **THEN** the issue gets the issue label `needs-design` and keeps `state:spec-review`

### Requirement: A draft's comment waits for its pages

The bridge SHALL post a draft's comment once its proposal page and every sketch's thumbnail are live, so the notification carries them (Nate's decision, 2 November 2026). After 10 minutes it SHALL post the comment without the thumbnail row. The wait SHALL survive a restart of the bridge.

#### Scenario: Comment after the thumbnails

- **WHEN** the draft branch exists and its thumbnails aren't live yet
- **THEN** the issue has its labels and no comment yet, and when they are live it gets one comment with them

#### Scenario: Pages that never appear

- **WHEN** the pages still aren't live after 10 minutes
- **THEN** the issue gets the comment with its links and question, and no images

#### Scenario: The wait survives a restart

- **WHEN** the bridge restarts during the wait
- **THEN** the new process posts the comment once the pages are live

### Requirement: After the branch exists, a failure isn't called unpublished

Once the draft branch exists, the bridge SHALL NOT say the draft couldn't be published. A failure to label SHALL be logged. A refused comment SHALL be tried again on each poll, and given up with a log line a day after publishing.

#### Scenario: Labelling fails

- **WHEN** GitHub refuses the label after the branch is created
- **THEN** the comment still goes out, and doesn't say the draft couldn't be published

#### Scenario: The comment is refused, then accepted

- **WHEN** GitHub refuses the comment when the pages are live
- **THEN** the comment stays waiting, and goes out on a later poll once GitHub accepts it

#### Scenario: A refusal that never clears

- **WHEN** GitHub still refuses the comment a day after publishing
- **THEN** the bridge logs that it gave up, and stops trying

### Requirement: Sketches are shown for picking

When the result's `files` include sketches, files in `sketches/` named by one letter and `.html`, the comment SHALL show each as a linked thumbnail, `<x>.png`, in a table headed by an inline link with its letter and label, with its thesis and risk beneath (from `options.json`), and ask the person to reply with a letter (Nate's requests, 2 and 3 November 2026). Labels are written by an agent, so anything that could link, mention or break the table SHALL be removed.

#### Scenario: Sketches linked

- **WHEN** the draft `add-venue-hours` has `sketches/a.html`, `sketches/b.html` and `sketches/c.html`
- **THEN** the comment links all three under `https://natea.github.io/newenglandmusic/changes/add-venue-hours/sketches/` with their thumbnails, and says "Reply here with a, b or c."

#### Scenario: Sketch labels from the options

- **WHEN** a label in `options.json` holds a link, a mention or a table bar, or the file can't be read
- **THEN** the label is shown with those removed, or the sketch is shown as `A: sketch`

#### Scenario: Why and risk for each sketch

- **WHEN** `options.json` gives a sketch's thesis and risk
- **THEN** the table shows them under its thumbnail, as "Why:" and "Risk:", and leaves the cell empty where one is missing

#### Scenario: Why and risk are cleaned

- **WHEN** a thesis or risk holds an address, an issue number, a mention or a table bar, or runs past 300 characters
- **THEN** those are removed, and a long one ends at a whole word

#### Scenario: Other sketch names

- **WHEN** the files include `sketches/@natea.html` or `sketches/final design.html`
- **THEN** the comment doesn't offer or mention them

### Requirement: A spec run can send the issue back

When a `spec` run's result has the state `needs-info`, a `clarity:` label from 1 to 3, a message and no change, the bridge SHALL apply it like any run's result: move the issue to `needs-info`, apply the label and post the question. It SHALL commit nothing, and SHALL clear the issue's spec attempt once the move is made, so the issue gets a new `spec` run the next time it reaches `spec-review`.

#### Scenario: The question fails to post

- **WHEN** the move succeeds, and GitHub refuses the question
- **THEN** the issue is in `state:needs-info`, its spec attempt is cleared, and the failure is logged

#### Scenario: Back for a question

- **WHEN** a `spec` run for issue 42 succeeds with the state `needs-info`, `clarity:3` and the question "Which venues should show opening hours?"
- **THEN** issue 42 moves to `state:needs-info`, gets `clarity:3` and the question, no branch is created, and its spec attempt is cleared

### Requirement: A spec result is checked before use

The bridge SHALL treat a `spec` run's result as unusable, and report it like a missing result, unless it is one of three shapes, with a message. A draft has no state, no label but `needs-design`, a change of lowercase letters, digits and single hyphens up to 60 characters, a `reviewed` of `passed` or `not-passed`, and a `files` list. A send-back has the state `needs-info`, one label from `clarity:1` to `clarity:3`, and no change. A revision is a draft with `revision: true`, used only as `design-feedback` says.

#### Scenario: Spec result with a state

- **WHEN** a `spec` run's result gives the state `building`
- **THEN** the bridge commits nothing, changes no labels, and comments that the agent gave no result it could use

#### Scenario: A revision result from a spec run that wasn't one

- **WHEN** a `spec` run the bridge started for a new draft gives a result with `revision: true`
- **THEN** the bridge commits nothing, and comments that the agent gave no result it could use

### Requirement: The run's change is remembered

The bridge SHALL record, with a succeeded `spec` run, the change it named. Later stages can then find an issue's draft branch without reading Fabro.

#### Scenario: Change recorded

- **WHEN** the draft `add-venue-hours` for issue 42 is committed
- **THEN** the store's record of that run names `add-venue-hours`
