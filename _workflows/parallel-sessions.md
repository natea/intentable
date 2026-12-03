# Parallel sessions — one working tree per branch

Applies to projects worked on by more than one Claude session, or by one session
that switches between branches. Numbered `W<N>` so they can be cited ("worktree
rule W4"). `W` because the project design rules already own `P`.

The point is **not** simultaneous typing. It is that switching branches should cost
nothing — no stash, no reinstall, no reconfiguration. That pays off even when the
work is strictly serial.

---

## W1 — One tree per branch, and `main` stays on `main`

```
~/W/<Project>/
    main/               always on `main` — never checked out to a branch
    <change-name>/      one per change branch
```

Two links from the Claude-side project directory:

| Link | Points to | Means |
|---|---|---|
| `repo` | `<Project>/main` | **merged truth**, for reading |
| `wt` | `<Project>/` | the trees — `wt/<change>/` |

Giving `main` a job — "the checkout that is always merged" — is what makes `repo` a
truthful pointer. Without that rule it is just an arbitrarily privileged tree.

⚠️ **`repo` states a fact about system state, so verify it** before trusting it:
`git -C repo branch --show-current` must say `main`. If it does not, say so rather
than reading on (generic design rule #1).

Create the container **before** any worktree exists — moving a repository that
already has worktrees breaks their gitdir links.

## W2 — Establish the tree before changing code

Sessions start in the Claude-side directory, so **the shell's working directory says
nothing about which branch is in play.**

Default to `main`, which is **read-only for code**: reading, searching, builds, tests,
and writes to `_memory/` and `_tmp/` are fine; edits to tracked files, commits and
branch creation are not.

Before the first code change, ask which change is being worked on — offer the trees
from `git -C repo worktree list` — then work in `wt/<change>/` and **say which tree you
are in**, so a misdirected session is visible immediately rather than at commit time.

Pure questions need no tree. The default is chosen so that the failure mode is safe:
an unestablished session cannot write anywhere.

## W3 — One port base per tree

Every port comes from the environment, and each tree gets its own base.

⚠️ This is not tidiness. Playwright's `reuseExistingServer` finds *another* tree's
server already answering, skips its own `webServer` command — so that tree never
builds — and runs the suite against the wrong code. It reports a pass or a failure
with nothing to do with the branch under test, and says nothing.

A test that asserts a port number rather than an origin is the same bug in miniature:
it over-specifies an implementation detail that legitimately differs per tree.

## W4 — Never squash-merge a branch that has a child stacked on it

Squashing collapses the base's commits into one. The child still carries the
originals, so rebasing it replays commits whose content is already upstream — every
one conflicts or goes empty.

Use a **merge commit**. It also preserves the one-commit-per-task-group record that
[[openspec-git]] G3 exists to produce.

## W5 — Keep stacks shallow; land bases quickly

The cost is not parallelism, it is *depth on an unmerged base*. Every fix to the base
invalidates the child's rebase, and the pain scales with the number of stacked
commits.

If a base needs days of review, that is the signal to stop building on it.

## W6 — Parallelise across a settled contract, serialise along a chain

Independent work — disjoint subsystems, a long change plus a small urgent fix, a
throwaway spike — parallelises freely. A dependency chain does not; it rebases.

**Settle the contract, then fork.** Two changes can run at once when they meet at one
stable interface and nowhere else.

## W7 — Archives serialise

`openspec archive` writes into the shared `openspec/specs/` tree, so two changes
archiving independently will conflict when the second merges. Merge PRs one at a time
and rebase the next. This is a rule, not a bug to engineer around.

## W8 — Namespace the shared singletons

Some things cannot be isolated per tree:

- **Container artifacts** — image tags and container names carry the change name;
  published ports come from the tree's port base. `docker system prune` destroys
  another session's images, so it is a "not while someone else is running" command.
- **The container VM** is shared and small; concurrent image builds contend.
- **The Claude-side project directory** is one directory for all sessions. `_tmp/`
  namespaces per tree. `_memory/` writes happen at change boundaries under
  [[openspec-handoff]], so contention is rare — but that directory is usually **not
  under git**, which makes a concurrent-edit clobber silent and unrecoverable.

## W9 — Rebasing a pushed branch needs an explicit go-ahead

Rebasing a child onto a newly merged base rewrites published history, so the push
that follows is a force-push. Ask. Prefer letting the session that *wrote* those
commits resolve the conflicts, since resolution means judgement calls inside code it
authored.

---

## Considered and rejected

**Containerising the development environment.** Recorded so it is not re-proposed:

- It breaks the rendering path. Inside a Linux VM there is software GL only, so a real
  performance number becomes permanently unobtainable and any screenshot baselines
  become VM-specific.
- It taxes visual inspection, which for a graphics-heavy project is the cheapest and
  highest-value check there is.
- Bind-mounting a `node_modules`-heavy tree into a VM is slow on every file operation.
- It buys process isolation that a handful of environment variables already provide.

Containers earn their keep for the *production* image and for CI. Not for the dev loop.

**Branching project memory alongside code branches.** Memory after the
[[openspec-handoff]] filter is discovered fact, not provisional design — true
regardless of branch. Branching it would delay propagation exactly when there are more
sessions to propagate to, and merging prose conflicts requires a semantic judgement
git cannot make. Keep memory on one trunk.
