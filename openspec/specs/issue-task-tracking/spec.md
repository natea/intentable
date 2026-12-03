# issue-task-tracking Specification

## Purpose
Let the people who reported an issue follow its progress on GitHub: once Nate confirms its proposal, each task group of the change becomes a sub-issue under the issue, kept matching the change's `tasks.md` as work is pushed, and the proposal's files link back to the issue.

## Requirements

### Requirement: A draft links back to its issue

When the bridge commits a draft, it SHALL put one line above the first heading of `proposal.md`, `design.md` and `tasks.md`, or at the top of one with no heading, linking the issue by number and title. It SHALL clean the title of anything that could link, mention or break the line, and SHALL leave the other files unchanged.

#### Scenario: Link line added

- **WHEN** the draft of issue 9, "Create venue page and venue listing", is committed
- **THEN** `proposal.md`, `design.md` and `tasks.md` each start with `Issue: [#9 Create venue page and venue listing](https://github.com/natea/newenglandmusic/issues/9)`, and its delta specs are unchanged

#### Scenario: Title with Markdown in it

- **WHEN** the issue's title holds `[`, `]`, `(`, `)`, `\`, `<`, `>`, `|`, a backtick, `*`, `_`, `"`, a line break, `@`, `#9` or an address
- **THEN** the link line has them removed, and still links the issue

#### Scenario: A title with nothing left

- **WHEN** the issue's title is only such characters
- **THEN** the line reads `Issue: [#9](https://github.com/natea/newenglandmusic/issues/9)`

#### Scenario: A draft with no design

- **WHEN** a draft has no `design.md`
- **THEN** `proposal.md` and `tasks.md` get the line, and no `design.md` is added

#### Scenario: Republished draft

- **WHEN** `republish-draft.ts` publishes a draft
- **THEN** its files have the link line too

### Requirement: Tasks are read from tasks.md

The bridge SHALL read groups from `## N. Title` headings, and tasks from the `- [ ] N.M text` and `- [x] N.M text` lines under them, keeping a task's indented lines with it. Any heading SHALL end a group. A checkbox line that matches neither form SHALL be logged. A `tasks.md` that is missing or has no groups SHALL create, change and close nothing, and be logged.

#### Scenario: Groups and tasks

- **WHEN** `tasks.md` has `## 1. The list` with `- [x] 1.1 Add it` and `- [ ] 1.2 Test it`
- **THEN** there is one group, numbered 1 and titled "The list", with one task done and one not

#### Scenario: Indented lines

- **WHEN** `- [ ] 1.2 Test it` is followed by an indented line
- **THEN** that line stays with task 1.2

#### Scenario: A checkbox that doesn't match

- **WHEN** a group has the line `- [x] finish up`
- **THEN** it is logged, and isn't counted as a task

#### Scenario: Another heading

- **WHEN** `## 4. Build` is followed by `## 4b. More`, with its own `- [x] 4b.1` task, and then `## Follow-up` with plain bullets
- **THEN** 4 and 4b are separate groups, and the bullets are nobody's tasks

#### Scenario: A group with no tasks

- **WHEN** a group has a heading and no task lines
- **THEN** its sub-issue isn't closed as done

#### Scenario: Nothing to read

- **WHEN** `tasks.md` is missing or has no groups
- **THEN** no sub-issue is created or changed, and the log says why

### Requirement: Each task group gets a sub-issue

Once a draft's own commits include the G2 commit, whose first line is exactly `Confirm proposal <name> (G2)`, the bridge SHALL create one issue per task group and attach it as a sub-issue of the draft's issue. It SHALL record which issue belongs to which group, and SHALL NOT create a second one for a group.

#### Scenario: Sub-issues created

- **WHEN** the G2 commit lands on `change/add-venue-list` for issue 9, and its `tasks.md` has 4 groups
- **THEN** issue 9 has 4 sub-issues, and each body links issue 9 and the proposal and has its group's tasks as checkboxes

#### Scenario: A draft not yet confirmed

- **WHEN** the draft is published, or a further "Draft" commit is pushed, with no G2 commit among its own commits, and the history behind it holds `Confirm proposal add-spec-workflow (G2)`
- **THEN** no sub-issue is created

#### Scenario: G2 far down the branch

- **WHEN** the draft has hundreds of commits since the commit it started from, and the G2 commit is among the oldest
- **THEN** it is found

#### Scenario: Created once

- **WHEN** the sync runs again for the same draft
- **THEN** no further issue is created

#### Scenario: Attaching fails

- **WHEN** GitHub creates the issue but refuses to attach it as a sub-issue
- **THEN** the mapping is kept, the failure is logged, and the next sync attaches that issue, because it has no parent, without creating another

#### Scenario: Two pushes at once

- **WHEN** a second push arrives while a sync of the same change is running
- **THEN** one sub-issue is created per group, and the sub-issues end up matching the newer `tasks.md`

### Requirement: What a sub-issue says

A sub-issue's title SHALL name its group, cleaned as the link line's title is, and the change. Its body SHALL link the parent issue and the change's proposal page, list the group's tasks as cleaned checkboxes, say a box ticked by hand is overwritten and questions go on the parent, and end with the bridge marker.

#### Scenario: A group title with nothing left

- **WHEN** group 1's heading is `## 1. ***`
- **THEN** its sub-issue's title is `Group 1 (add-venue-list)`

#### Scenario: Title and body

- **WHEN** group 1 of `add-venue-list`, "The list", gets its sub-issue
- **THEN** its title is `The list (add-venue-list)`, and its body has both links, the tasks, the two notes and the marker

#### Scenario: Agent text in a body

- **WHEN** a task's text holds `@alex`, `#9`, an address or `<!--`
- **THEN** the sub-issue's body has them removed

#### Scenario: Other task text stays as written

- **WHEN** a task's text holds `` `core/views/venue_list.py` `` and `/venues/<slug>`
- **THEN** the sub-issue's body holds them unchanged

### Requirement: Sub-issues follow tasks.md

When a push reaches the `change/<name>` branch of a confirmed draft the bridge published, the bridge SHALL make each sub-issue match `tasks.md`: its title, its checkboxes, closed as completed when all its tasks are done, and open otherwise. A new group SHALL get a new sub-issue, and one whose group is gone SHALL be closed as not planned. Any other push SHALL change nothing. A refusal on one sub-issue SHALL be logged and SHALL NOT stop the others.

#### Scenario: A task is ticked

- **WHEN** a push ticks `1.2` in `tasks.md`
- **THEN** that task's box is ticked in group 1's sub-issue

#### Scenario: A group is finished

- **WHEN** a push ticks the last task of group 1
- **THEN** group 1's sub-issue is closed as completed

#### Scenario: A task is unticked

- **WHEN** a push unticks a task of a closed sub-issue
- **THEN** that sub-issue is reopened with the box unticked

#### Scenario: Groups change

- **WHEN** a push adds group 5 and removes group 3
- **THEN** group 5 gets a new sub-issue, and group 3's is closed as not planned

#### Scenario: A group is renamed

- **WHEN** a push renames group 2
- **THEN** group 2's sub-issue gets the new title

#### Scenario: A push that leaves tasks.md alone

- **WHEN** a push changes no task, and a sub-issue has drifted from `tasks.md`
- **THEN** only that sub-issue is written

#### Scenario: Tasks moved to the archive

- **WHEN** the last ticks and the archive commit arrive in one push
- **THEN** the sub-issues are updated from the archived `tasks.md`

#### Scenario: A sub-issue deleted by hand

- **WHEN** GitHub answers 404 or 410 for one sub-issue
- **THEN** the failure is logged, and the other groups still sync

#### Scenario: Another branch

- **WHEN** a push reaches `main`, or a `change/` branch the bridge has no draft for
- **THEN** the bridge reads nothing and changes no issue

#### Scenario: A box ticked by hand

- **WHEN** someone ticks a box in a sub-issue on GitHub, and a later push doesn't tick it in `tasks.md`
- **THEN** the sync unticks it

### Requirement: A sync doesn't write what hasn't changed

The bridge SHALL edit a sub-issue only when its title, body or state differs from what `tasks.md` asks for, so it notifies no one needlessly.

#### Scenario: Nothing changed for a group

- **WHEN** a push changes only group 2's tasks
- **THEN** the bridge writes to group 2's sub-issue and to no other

### Requirement: Missed syncs are caught up on start

When the bridge starts, it SHALL sync each confirmed draft it published whose parent issue is open. A failed sync SHALL be logged and SHALL NOT stop the bridge or block other issues.

#### Scenario: Push while the bridge was down

- **WHEN** the bridge starts, and `tasks.md` has a task ticked that the sub-issue doesn't
- **THEN** the sub-issue is updated

#### Scenario: Confirmed while the bridge was down

- **WHEN** the bridge starts, and the draft for issue 9 has the G2 commit and no sub-issues yet
- **THEN** they are created

#### Scenario: GitHub refuses a sync

- **WHEN** GitHub answers 500 while syncing issue 9
- **THEN** the failure is logged, and the next issue is still synced
