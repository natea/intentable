# Dictionary

The words intentable uses, one name per thing. Code, specs and comments use these names.

**bridge**: the intentable service that connects GitHub issues on natea/newenglandmusic to Fabro runs. It receives GitHub's webhooks, starts runs, relays questions and posts status to issues.

**bridge marker**: the hidden text `<!-- intentable-bridge -->` at the end of every comment and sub-issue the bridge posts, so it never mistakes its own comments for replies or its own issues for requests.

**feedback**: a comment from an intake user on a draft that waits on people, in `spec-review` before G2 or `needs-design` before a pick, that is neither `/approve` nor a pick. It starts a revision run; the input `feedback` carries the comments a revision answers, as JSON `[{author, body}]`.

**intake list**: the GitHub usernames in the bridge's configuration (`INTAKE_USERS`) whose issues and replies the bridge acts on.

**intake user**: someone on the intake list. Each is pinned to the GitHub account the bridge first saw under that username.

**issue label**: one of Conor Luddy's labels describing an issue: its type, clarity, risk, blast radius, size, priority, `needs-design` and `ai-shippable`.

**pick**: a comment that is only the letter of a sketch the latest draft comment offered. It records that sketch as the issue's design; after G2 it moves the issue to `building` and starts the build. A committed revision clears it. The build carries it as `picked_design`.

**picked_design**: the input a build run carries when a design was picked: the picked sketch's letter.

**revision run**: a run of the `spec` workflow on a draft branch at its head, started by feedback. It revises the change named by `change_name` instead of writing a new one, and the bridge commits its result on top of the draft branch. `revision_scope` says what it may change: `proposal` before G2, `sketches` after it.

**state**: where an issue is in the loop: triage, needs-info, spec-review, needs-design, building, awaiting-merge, preview-ready, merged, deployed or parked.

**state label**: the label that records an issue's state, written `state:<state>`, such as `state:needs-info`. An issue has at most one. The bridge is the only automated writer of state labels.

**move**: changing an issue from one state to another, along a step the label protocol allows.

**awaiting merge**: the state of an issue whose build's pull request is open and whose preview isn't up yet, `state:awaiting-merge`.

**preview ready**: the state of an issue whose pull request's preview is up for checking before the merge, `state:preview-ready`. The bridge enters it on the preview environment's (`preview-pr-<n>`) successful deployment and posts the address, with links to the pages the build named.

**merged**: the state of an issue whose pull request is merged and not yet confirmed live, `state:merged`.

**deployed**: the state of an issue whose merge commit Render has reported live in a successful deploy, `state:deployed`. The bridge comments that the change is live and closes the issue.

**board**: natea's GitHub Project "Kanban board" (project 6), whose single-select field "State" the bridge keeps equal to each issue's state label, one column per state.

**label protocol**: the issue labels, the state labels and the moves allowed between states.

**run**: one execution of a Fabro workflow, such as `triage`, `clarify` or `spec`, for one issue.

**spec run**: a run of the `spec` workflow, which writes an issue in `spec-review` up as an OpenSpec proposal and has it reviewed, or sends the issue back with a question.

**spec attempt**: the bridge's record that an issue has had its spec run for this visit to `spec-review`. It is made before the run starts, and cleared only when a spec run sends the issue back, or by Nate's retry.

**build run**: a run of the `build` workflow, started by G2 or by a pick after G2, which applies a confirmed proposal on its draft branch one task group at a time, then makes a refactoring pass.

**build attempt**: the bridge's record that an issue has had its build run for this G2. It is made before the run starts, so a start that fails still uses it, and only Nate's retry clears it.

**run branch**: the branch `fabro/run/<run id>` Fabro pushes for a build run, holding the run's commits on top of the commit it targeted.

**change_name**: the input a build run carries besides the issue's: the name of the change it builds. A revision run carries it too: the change it revises.

**draft branch**: the branch `change/<name>` the bridge creates on natea/newenglandmusic for a spec run's draft. It starts with one "Draft proposal <name>" commit, then gains any revisions' "Revise proposal <name>" commits, the G2 commit and, once built, the build's commits. The bridge only ever fast-forwards it.

**link line**: the line `Issue: [#N title](url)` the bridge puts above the first heading of a draft's `proposal.md`, `design.md` and `tasks.md`, linking back to its issue.

**owner**: the one person whose confirmation is a gate, set in the bridge's settings (`OWNER_LOGIN`) and pinned to the GitHub account first seen under that login, like an intake user. The owner needn't be on the intake list, and being on it never makes someone the owner.

**submitter**: the person who opened an issue. A question for the issue is theirs to answer, whoever else has replied, though any intake user can answer it.

**issue owner**: the GitHub user who holds an issue while the agent works on it or it waits on Nate, set in the bridge's settings (`ISSUE_OWNER`, `natea` by default). It is a separate setting from the owner, so a bot user with write access can hold issues while G2 stays the owner's.

**holder**: the person whose turn an issue is, shown as its assignee: the submitter while a question waits on them, and otherwise the issue owner, from triage on. The bridge assigns the new holder only when the holder changes, removes the old one only once the new one is assigned, and leaves anyone else assigned alone. A parked issue, and one in `building` or later, keeps whoever is assigned.

**G2**: the owner's confirmation of a published proposal, the gate before it is built.

**/approve**: the comment by which the owner gives G2: its first line is `/approve`, in any case. Anyone else's `/approve` is ignored.

**G2 commit**: the empty commit "Confirm proposal <name> (G2)" on top of the draft branch that records G2, its body linking the approving comment. The bridge adds it unless the branch already has one.

**approval**: the bridge's record of an issue's G2: the change, the approving comment and the G2 commit, and later the build's work and its pull request.

**confirmed draft**: a draft whose own commits, since the commit its branch started from, include its G2 commit.

**task group**: one `## N. Title` section of a change's `tasks.md`.

**sub-issue**: an issue the bridge creates for one task group of a confirmed draft and attaches to the draft's issue, so its progress shows there. Its checkboxes follow `tasks.md`.

**sync**: making a confirmed draft's sub-issues match its `tasks.md`, writing only what differs.

**proposal page**: the draft's Spek page, `https://natea.github.io/newenglandmusic/changes/<name>/`, built when the draft branch is pushed.

**proposal files**: the files a spec run added under `openspec/changes/<name>/`, which the bridge reads from Fabro's record of what the run changed.

**sketch**: one option's self-contained HTML mock in a change's `sketches/` folder, named by a letter; its **thumbnail** is the screenshot the Spek job publishes beside it. A kept round's sketches are never offered for picking.

**round**: the sketches one comment offered: each one-letter sketch and `sketches/options.json` at the commit a revision run read.

**kept round**: a round the bridge committed, unchanged, as `sketches/round-<n>-<letter>.html`, `round-<n>-options.json` and `round-<n>-feedback.md` when a revision replaced it, so the comment that offered it can still show it. Rounds are numbered from 1 on each change.

**review summary**: the spec run's `.intentable/review.md`: whether the three reviewers passed the draft and after how many rounds, their blocking findings and the revise notes. It is the draft commit's body.

**run label**: the Fabro label `issue=<number>` on every run the bridge starts, naming the issue it is for.

**waiting question**: a question a run has stopped on until a person answers it; Fabro's human gate. The bridge posts it to the issue and relays the reply.

**workflow contract**: what a workflow the bridge starts must do: declare the issue inputs, end the run as failed when a step fails, ask only the question types the bridge relays, keep issue inputs out of command scripts, keep every file it refers to inside its own folder, use no child workflows, and leave a workflow result.

**workflow result**: the file `.intentable/result.json` a workflow writes in its last step, naming issue labels to apply, a state to move to, and a message for the issue. A spec run's result also names its `change`, whether it is a `revision`, whether it was `reviewed` (`passed` or `not-passed`), and its proposal `files`. A build run's result names no labels and no state, but its `change` and its `outcome`.

**outcome**: how a build run ended: `complete` when every task group and the refactoring pass were committed, or `stopped` when the agent reached a group it couldn't make pass and stopped there. A stopped build is never published.

**pull request summary**: the build run's account of what it changed, `.intentable/pull-request.md`, which the bridge cleans and puts in the pull request's body.

**protected files**: the files a build may never touch, so its commits can't change what runs with the repository's own tokens: GitHub's workflows, Fabro's workflows and the script the Spek job runs.

**catch-up**: what the bridge does when it starts, and repeats every 5 minutes while it runs for webhooks GitHub couldn't deliver: handling issues, replies and approvals whose webhooks it missed while it was down, starting spec runs for issues in `spec-review` with no attempt, finishing a G2 left partway, starting a build for an issue in `building` with a G2 and no attempt, handling picks and feedback written on a waiting draft and starting a revision for feedback left pending, syncing the drafts of open issues, and last, giving each open issue in `triage`, `needs-info` or `spec-review` with nobody assigned its holder. A repeat leaves issues and comments less than 2 minutes old to their webhooks, and skips the draft sync and the holders.

**settings**: what the bridge is told at start: from `~/.intentable/bridge.env` when that file exists, otherwise from its environment. Older specs call them its configuration. They include the **run link address** (`RUN_LINK_BASE`), where Nate opens Fabro's web UI, which starts every run link the bridge posts.

**workflow version**: a workflow's files as Fabro stores them, registered before a run is created. Fabro names it by a hash of those files, so the same files always give the same version.

**Fabro sandbox**: a Daytona sandbox that Fabro manages, labelled `sh.sandbox-driver.managed=true` and `petri.run=<run id>`. The bridge only touches those whose run its own Fabro server knows.

**sandbox limits**: the three limits the bridge gives every Fabro sandbox: an **idle stop** (Daytona stops it after that long idle), a **delete delay** (Daytona deletes it that long after it stops) and a **lifetime** (Daytona destroys it at that deadline, whatever it is doing). A build run the bridge started gets the longer **build lifetime** instead.
