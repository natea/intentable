# design-feedback Specification

## Purpose
Let the people who filed an issue answer its draft proposal and sketches with feedback, so the agent revises the draft, and with a pick, so the chosen design is built.

## Requirements

### Requirement: A revision on a moved draft is tried again once

When a revision isn't used because the draft branch moved while it ran, and it wasn't itself such a retry, the bridge SHALL put its feedback back in the queue and start a new revision on the branch's new head, marked as a retry. The issue SHALL be told "The draft changed while the agent worked, so the agent is revising the new draft." A retry that also finds the branch moved SHALL get today's reply asking for a new comment, and start nothing.

#### Scenario: Revised again on the new head

- **WHEN** issue 26's revision answering Nate's Bandcamp comment finds `change/add-band-discovery-swipe` moved by a commit made while it ran
- **THEN** the issue is told the agent is revising the new draft, and a new revision run carrying that comment starts at the branch's new head

#### Scenario: Moved again

- **WHEN** that retry also finds the branch moved
- **THEN** the issue is told the draft changed while the agent worked and asked to comment again, and no run starts

#### Scenario: Other feedback waiting

- **WHEN** a revision is refused because the branch moved, and Alex commented while it ran
- **THEN** one new revision starts, carrying both the refused revision's feedback and Alex's comment

### Requirement: Feedback on a waiting proposal starts a revision

The bridge SHALL treat a comment as feedback when all of these hold:
- the comment is from an intake user;
- it isn't the bridge's own;
- it isn't `/approve`;
- it isn't a pick (see "A bare letter records the pick");
- its issue has a published draft;
- the issue is in `spec-review` with no G2 recorded, or in `needs-design` with no design picked.

For feedback, the bridge SHALL start a revision run (see "The revision run carries the feedback"), unless a run for the issue hasn't finished.

#### Scenario: Feedback before G2

- **WHEN** an intake user comments "i like C, but play the video instead of the photo" on issue 26, which is in `state:spec-review` with its draft `add-band-discovery-swipe` published and no G2
- **THEN** the bridge starts a revision run for issue 26, and the issue gets the run's start comment

#### Scenario: Feedback after G2

- **WHEN** an intake user comments on issue 11, which is in `state:needs-design` with G2 recorded and no design picked
- **THEN** the bridge starts a revision run for issue 11

#### Scenario: The approval isn't feedback

- **WHEN** Nate comments `/approve` on issue 26 in `state:spec-review`
- **THEN** the bridge handles G2, and no revision run starts

#### Scenario: No draft yet

- **WHEN** an intake user comments on an issue in `state:spec-review` whose spec run hasn't published a draft
- **THEN** no revision run starts

#### Scenario: An issue being built

- **WHEN** an intake user comments on an issue in `state:building`
- **THEN** no revision run starts

### Requirement: Anyone on the intake list gives feedback

Anyone on the intake list SHALL be able to give feedback and pick a design, not only Nate (Nate's decision, 11 November 2026: "anyone can give design feedback"). A comment from someone not on the list SHALL start nothing and record nothing.

#### Scenario: Someone not on the intake list

- **WHEN** a GitHub user who isn't on the intake list comments on issue 26 in `state:spec-review`
- **THEN** no run starts, nothing is recorded, and the issue gets no comment

#### Scenario: Another intake user

- **WHEN** an intake user who isn't Nate comments on issue 26 in `state:spec-review`
- **THEN** the bridge starts a revision run for issue 26

### Requirement: Revisions and picks act only while the issue waits

The bridge SHALL start a revision, commit a revision's result, and record a pick only while the issue still waits: in `spec-review` with no G2, or in `needs-design` with no pick. It SHALL check this again at each of those steps, since G2 or a pick may have moved the issue meanwhile.

#### Scenario: Pending feedback after the issue moved on

- **WHEN** issue 26 has pending feedback, and Nate set `state:building` by hand while the run before it went
- **THEN** no revision run starts

#### Scenario: A revision result after the issue moved on

- **WHEN** issue 11's revision run succeeds after Nate set `state:building` by hand while it ran
- **THEN** the draft branch is unchanged, and issue 11 gets a comment that the revision came too late to use

### Requirement: Picks and feedback wait for a revision in progress

A pick made while a run for the issue is unfinished, or while a revision's comment waits for its pages, SHALL NOT be recorded, and the issue SHALL be told to pick again once the revision is posted. Feedback in that wait SHALL be kept pending, as during a run.

#### Scenario: A pick while a revision runs

- **WHEN** an intake user comments `c` on issue 11 in `state:needs-design` while its revision run is going
- **THEN** no pick is recorded and no build starts, and issue 11 gets a comment to pick again once the revision is posted

#### Scenario: Feedback while the revision's comment waits

- **WHEN** an intake user comments on issue 26 after its revision was committed and before its comment went out
- **THEN** no run starts until the comment is posted, and then one revision starts carrying the comment

### Requirement: A draft published before this change can be revised and picked

For a draft whose comment the bridge never recorded, the bridge SHALL take as its draft comment the latest comment of its own on the issue that links the change's proposal page, and as the offered letters the sketches, files named by one letter and `.html`, under `openspec/changes/<name>/sketches/` at the draft branch's head.

#### Scenario: Issue 26's draft from before the deploy

- **WHEN** the bridge starts with issue 26 in `state:spec-review`, its draft comment unrecorded, and Nate's feedback written after the bridge's comment with the sketches
- **THEN** catch-up starts one revision carrying Nate's comment, the offered letters are `a`, `b` and `c`, and the draft's labels are `needs-design`

### Requirement: One revision at a time

While a run for the issue hasn't finished, the bridge SHALL keep each feedback comment as pending and start nothing. Once that run's result is reported, including any comment waiting for its pages, or the run is reported failed or lost, it SHALL start one revision run carrying every pending comment, oldest first. Each feedback comment SHALL be answered by at most one revision run.

#### Scenario: Feedback while a revision runs

- **WHEN** two intake users comment on issue 26 while its revision run is going
- **THEN** no second run starts, and once the first run's result is posted one revision run starts carrying both comments

#### Scenario: The same comment twice

- **WHEN** GitHub delivers the same feedback comment twice
- **THEN** one revision run starts

### Requirement: Feedback is caught up on start

On start, catch-up SHALL start a revision for an issue with feedback the bridge never answered: comments written while it was down, or pending when it stopped.

#### Scenario: Feedback while the bridge was down

- **WHEN** an intake user commented on issue 26 in `state:spec-review` while the bridge was stopped
- **THEN** on start the bridge starts one revision run carrying that comment

### Requirement: The revision run carries the feedback

A revision run SHALL run the fork's `spec` workflow and target the issue's draft branch `change/<name>` at its head when the run is created, whichever branch the workflow was read from. It SHALL carry the five issue inputs, `change_name`, the change's name, `feedback`: the comments it answers, oldest first, as JSON `[{author, body}]`, and `revision_scope`: `proposal` before G2, or `sketches` after it.

#### Scenario: Revision run for issue 26

- **WHEN** the bridge starts a revision for issue 26, whose draft branch `change/add-band-discovery-swipe` is at `def456`
- **THEN** the run's target is `change/add-band-discovery-swipe` at `def456`, its inputs are the five from issue 26, `change_name` `add-band-discovery-swipe` and `feedback` holding the comment, `revision_scope` `proposal`, and its label is `issue=26`

### Requirement: A revision's result is checked before use

The bridge SHALL use a revision run's result only when it is a revision of the issue's own change: `revision` is `true`, `change` names the published change, `files` lists the change folder's files after the revision, and the message and labels follow the spec result's rules. The labels SHALL be the draft's own. Any other result SHALL change nothing on the branch, and the issue SHALL be told that the agent's revision couldn't be used, for Nate to look at.

#### Scenario: A new change instead of a revision

- **WHEN** a revision run for issue 26 succeeds with a result naming the change `add-swipe-deck`
- **THEN** `change/add-band-discovery-swipe` is unchanged, and issue 26 gets a comment that the revision couldn't be used

#### Scenario: A revision that sends the issue back

- **WHEN** issue 26's revision run's result has the state `needs-info`
- **THEN** issue 26 stays in `state:spec-review`, its spec attempt is kept, and it gets the comment that the revision couldn't be used

#### Scenario: A revision that drops needs-design

- **WHEN** issue 26's draft had the label `needs-design`, and its revision run's result gives no labels
- **THEN** the branch is unchanged, and issue 26 gets the same comment

### Requirement: A revision is committed on top of the draft branch

For a usable revision, the bridge SHALL write one commit on `change/<name>`. Its parent is the commit the run targeted, and it holds the run's added, changed and removed files under `openspec/changes/<name>/` and nothing else. The bridge SHALL move the branch to it by fast-forward. The commit message SHALL hold only the issue number, the run's ID and links to the comments answered, never their text or the agent's, so no closing keyword reaches a build's checks.

#### Scenario: Revision committed

- **WHEN** issue 26's revision run succeeds, having changed `sketches/c.html`, `design.md` and `specs/band-discovery/spec.md`, and removed `sketches/a.html` and `sketches/b.html`
- **THEN** `change/add-band-discovery-swipe` fast-forwards to one new commit with exactly those changes

#### Scenario: A renamed file

- **WHEN** the run's file record shows `sketches/c.html` renamed to `sketches/d.html`
- **THEN** nothing is committed, and issue 26 gets the comment that the revision couldn't be used because it moved a file, so someone can comment again

#### Scenario: A stray edit

- **WHEN** the run also changed `discovery/views.py`
- **THEN** that file isn't in the commit

### Requirement: A draft that moved isn't overwritten

When the draft branch's head is no longer the commit the revision run targeted, the bridge SHALL commit nothing, and the issue SHALL be told the draft changed while the agent worked.

#### Scenario: The branch moved

- **WHEN** Nate pushed to `change/add-band-discovery-swipe` while the revision ran
- **THEN** the branch keeps Nate's commit and nothing else, and issue 26 gets a comment that the draft changed while the agent worked

### Requirement: After G2 a revision changes only the sketches

After G2, the bridge SHALL commit a revision only if it changes nothing but files under `sketches/` and the design's "Sketches" section, since anything else would change what Nate confirmed. Otherwise it SHALL commit nothing, and the issue SHALL be told the revision would change the confirmed proposal.

#### Scenario: The run is told it may change only the sketches

- **WHEN** the bridge starts a revision for issue 11 in `state:needs-design`
- **THEN** the run's `revision_scope` input is `sketches`

#### Scenario: A revision after G2 that changes the proposal

- **WHEN** issue 11 is in `state:needs-design` and its revision changed `proposal.md`
- **THEN** the branch is unchanged, and issue 11 gets a comment that the revision would change the confirmed proposal

#### Scenario: A revision after G2 that changes a sketch

- **WHEN** issue 11 is in `state:needs-design` and its revision changed `sketches/c.html`, `sketches/options.json` and the "Sketches" section of `design.md`
- **THEN** the revision is committed

### Requirement: The issue is told what the revision changed

After the commit, the bridge SHALL post the run's message, then the proposal's links, the run's link and any sketches, shown as "Sketches are shown for picking" says in `proposal-drafts`. It SHALL post them once the revision's pages are published, or after 10 minutes without the thumbnails, and the wait SHALL survive a restart, as the draft comment's does. The issue SHALL stay in its state.

#### Scenario: Revision reported

- **WHEN** issue 26's revision is committed and its pages are published
- **THEN** issue 26 gets one comment with the run's message, the proposal's links and the run's link, and stays in `state:spec-review`

#### Scenario: Pages that never update

- **WHEN** the revision's pages still aren't published 10 minutes after the commit
- **THEN** the comment goes out with its links and question, and no images

### Requirement: The revision's pages are new before the comment goes out

The revision's pages SHALL count as published once the proposal page answers and every remaining sketch page serves the revision's own text, ignoring the Content-Security-Policy `<meta>` the Spek job inserts, and its thumbnail answers. Each thumbnail SHALL be linked as `<x>.png?v=<commit>`, so no cached image is shown.

#### Scenario: Old thumbnails still live

- **WHEN** the revision is committed and `sketches/c.html` on the proposal page still serves the text from before it
- **THEN** the comment waits, and once the page serves the revision's text it links the thumbnail as `c.png?v=<commit>`

### Requirement: One sketch left asks for confirmation

When a revision leaves one sketch, its comment SHALL show that sketch and ask "Reply with <letter> to use this design, or say what else to change." instead of offering a choice (Nate's decision, 11 November 2026: a pick with changes narrows to one refined sketch).

#### Scenario: One refined sketch

- **WHEN** issue 26's revision leaves only `sketches/c.html`
- **THEN** the comment shows C's thumbnail and says "Reply with c to use this design, or say what else to change.", and issue 26 stays in `state:spec-review`

#### Scenario: Several sketches left

- **WHEN** a revision keeps `sketches/a.html`, `sketches/b.html` and `sketches/c.html`
- **THEN** the comment offers all three and says "Reply here with a, b or c."

### Requirement: A bare letter records the pick

A comment from an intake user that is only a letter of a sketch the latest comment offered, in either case, with any trailing full stop, exclamation mark or space, SHALL record that sketch as the issue's pick and start no run. A letter the comment didn't offer SHALL be treated as feedback. After the pick, the issue SHALL get a comment that the design is picked and what comes next.

#### Scenario: Picked before G2

- **WHEN** an intake user comments `C.` on issue 26 in `state:spec-review`, whose latest draft comment offers `c`
- **THEN** the pick `c` is recorded, no run starts, and issue 26 gets a comment that design C is picked and building waits for Nate's `/approve`

#### Scenario: Picked after G2

- **WHEN** an intake user comments `c` on issue 11 in `state:needs-design`
- **THEN** issue 11 moves to `state:building`, gets a comment that design C is picked and the agent will build it, and a build run starts

#### Scenario: A letter not offered

- **WHEN** an intake user comments `d` on issue 26, whose latest draft comment offers only `c`
- **THEN** no pick is recorded, and the comment is feedback

#### Scenario: A pick with changes

- **WHEN** an intake user comments "C, but with the video playing"
- **THEN** no pick is recorded, and the comment is feedback

### Requirement: A pick holds until it is replaced, revised or built

A later pick SHALL replace an earlier one until the build starts. A committed revision SHALL clear the pick, since it may have changed or removed the picked sketch.

#### Scenario: A revision after a pick

- **WHEN** `c` is picked on issue 26, and later feedback leads to a committed revision
- **THEN** the pick is cleared, and the revision's comment asks for a pick again

#### Scenario: A second pick

- **WHEN** `a` is picked on issue 26 and then `c`, before any build
- **THEN** the pick is `c`

### Requirement: The build starts from the picked design

A build that starts after a pick SHALL target the draft branch at its head when the pick was recorded, and so SHALL catch-up and a retry of that build. That head holds the G2 commit, and after G2 only revisions of the sketches. A pick before G2 SHALL make G2 target the build at the G2 commit, which comes after every revision. The build run SHALL carry the input `picked_design`, the pick's letter, so the build uses that sketch.

#### Scenario: The build knows the pick

- **WHEN** the build run for issue 26 starts after the pick `c`
- **THEN** it carries the input `picked_design` `c`

#### Scenario: Catch-up after a pick's build failed to start

- **WHEN** a pick on issue 11 at head `bcd234` moved it to `state:building`, and the build's start failed
- **THEN** a later start of that build targets `bcd234` and carries `picked_design`, not the G2 commit alone

#### Scenario: Revised after G2, then picked

- **WHEN** issue 11's G2 is commit `abc123`, a revision after it is `bcd234`, and `c` is then picked
- **THEN** the build run targets `change/<name>` at `bcd234`
