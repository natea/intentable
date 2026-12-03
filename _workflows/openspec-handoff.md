# Change handoff — what to keep before the context goes away

Applies to every project that manages changes with OpenSpec (`openspec/` present).
Numbered `C<N>` ("carryover") so they can be cited ("handoff rule C2").

Runs **once per change, after the PR is opened and before starting the next one** —
which is also when the context should be cleared. The PR captures what the product
does. This step captures what the *session* learned and the product does not record.

The whole value is in the filter. A dump of everything is worse than nothing: it
buries the three facts that matter under thirty that don't, and the next session
stops trusting the file.

---

## C1 — Run the handoff before clearing context, not after

The moment a change is archived and its PR is open, do the handoff. Then clear.

Doing it later does not work: the session that would have written the memory is the
one that was just discarded. Nobody reconstructs it from the diff.

## C2 — A fact earns an entry only if it passes both tests

Keep it **only if both** are true:

1. **It would change a future decision.** Not "it describes what happened" — it
   changes what someone does next. A fact nobody would act on is trivia.
2. **It is not recoverable from the repo.** Not in code, comments, docs, specs,
   commit messages, the PR body, or the archived change directory.

If it is in the repo, the repo is the better home: it cannot drift out of sync with
the thing it describes, and a future session reads it without being told to.

**Prefer moving a fact into the repo over remembering it.** If a discovery belongs
next to code, write it as a comment or a doc and let test 2 fail on purpose. Memory
is for what has nowhere else to live.

## C3 — The categories that usually qualify

Not a checklist to fill in — a prompt for what to look for. Most changes produce
two or three of these, and some produce none.

| Category | Why it survives the filter |
|---|---|
| **Questions raised and never answered** | The likeliest thing to be lost entirely. An unanswered question leaves no artifact at all — it just evaporates when the context does. |
| **Deferred decisions and their reasoning** | The decision is visible in what was built; *why it was deferred, and what would settle it*, is not. |
| **Empirical constraints on future work** | Measurements, thresholds and version pins that bind later changes — especially where a number in the code is only valid because something was measured once. |
| **Obligations attached to a pin** | "Upgrading X requires re-measuring Y." A pin in a manifest states the version, never the duty that comes with it. |
| **Machine and tooling facts** | What is installed, what broke and how it was fixed. Cheap to record, annoying to rediscover. |
| **Considered and rejected** | Where the rejection reasoning is not in the code, because rejected code is not there. |

## C4 — What not to keep

- **Anything already in a commit message, PR body or archived artifact.** It is
  re-readable. Re-recording it creates two copies that will disagree.
- **Process narration.** "Tried X, it failed, then did Y." The outcome is in the
  repo; the path to it is not a fact about the product.
- **Bugs found and fixed within the change.** The fix is the record. Keep it only if
  it reveals a *standing* trap that will recur — and then prefer a comment at the
  trap (C2) over a memory entry.
- **Anything re-derivable by running a command.** Record the conclusion and the
  command, never the output.
- **Restatements of the code's shape.** A future session reads the code.

## C5 — Write to the project's own memory, and index it

Follow the project's memory convention — for these projects, `_memory/` in the
project directory with an index at `_memory/memory.md`.

- One file per coherent topic, not one per session. Update an existing file when the
  topic already exists; a new file per session fragments the same subject across
  dates.
- Add the file to `_memory/memory.md` with a one-line hook saying *why* a future
  session would open it. An index entry that only restates the filename is a wasted
  line.
- Cross-link related entries so a reader who opens one finds the rest.
- **Mark superseded content rather than deleting it.** A decision that was reversed
  is more useful than silence: it stops the reversal being re-litigated.

## C6 — State the carried-forward items back to the owner

End the handoff by listing what was kept and — more importantly — the **open items**
that need his decision. Unanswered questions are the point of this step; surfacing
them at the moment of the switch is the last chance before they are lost.

Keep it short enough to read in one pass.

---

## Standing authorization

Writing and indexing memory files under C5 is pre-authorized once a change's PR is
open — it is a local, reversible bookkeeping step.

This does not extend to editing code, docs or specs to "capture" a finding; if a
finding belongs in the repo (C2), propose it and let the owner decide whether it lands
now or becomes part of the next change.
