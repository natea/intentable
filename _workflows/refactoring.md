# Refactoring existing code

Rules to follow when refactoring, in any project. Numbered `R<N>` so they can be
cited ("refactoring rule R3").

New rules are added here only with the owner's approval, like the design rules.

---

## R1 — The semantics of the code do not change

A refactor changes how the code is arranged, never what it does. If the behavior needs to
change, that is a different piece of work and it is not this one.

---

## R2 — Tests pass afterward, and the failure set does not grow

All tests pass after a refactor.

Where the project already has failing tests, that bar is not available, and what replaces it
is: **write down the failure set before, compare it after, and it must not have grown.**

⚠️ Compare the *identities*, not the count. A refactor that fixes one test and breaks another
leaves the total unchanged and is not neutral. Name the failing tests both times.

---

## R3 — Renaming is allowed, and it goes through the whole project

Names may change. ⛔ **Rename through the project, not only the primary files being
refactored** — the call sites, the tests, the comments that mention the old name, and the
docs. A rename that stops at the file it started in leaves the old name alive somewhere, and
the next reader meets two names for one thing.

This rule covers how a rename is carried out. **What to rename to is R11**, which also makes
the names already in the code part of what a refactor reviews.

---

## R4 — Break up long functions that do non-trivial work

⚠️ Length alone is not the test. A trivial function that lists or combines things may
legitimately be long — a table, a registry, a switch over every case. What is worth breaking
up is a long function doing non-trivial work.

⚠️ **The mixed case is the common one.** A long function that is mostly trivial assembly may
still embed a non-trivial algorithm, and the assembly's bulk hides it. Extract the algorithm
and name it — the name is half the benefit — and the assembly becomes a list of named steps,
which is the long-and-trivial form this rule already permits. The tell: a block that needs a
banner comment saying what it does; that comment is the name of a function refusing to
exist.

---

## R5 — Extract logic that is expressed more than once

The same non-trivial logic in several places is a function waiting to be named.

⚠️ Same qualifier as R4: repeating something trivial is often clearer than naming it.

---

## R6 — Circular dependencies and layering violations are REPORTED, not fixed

Find them, say what they are, and **confirm with the owner whether they need fixing** before
touching anything.

These are architecture rather than arrangement: the fix may be large, may change semantics,
or may be deliberate. See design rule #6 for the layering they violate — UI components → UI
model → data model, with nothing pointing back up.

---

## R7 — Review the comments for correctness and relevance

Comments are part of what is being refactored, not scenery around it.

**Correctness.** A comment may carry information that was true once and is not true now.
Stale is worse than absent: the reader has no way to tell, and a wrong comment is believed.

**Relevance.** A comment may be too verbose and give off noise. A good comment explains
**WHAT** the code represents or is doing, and sometimes **WHY** it is done this way where
that is not obvious.

Noise to cut:

- **Quotes from people.** Who said it is not what the code does. Where the decision itself
  matters, state the decision without the attribution.
- **The occasion, and the date.** "Settled at the review", "ruled 2026-08-08", "changed in
  PR #23" — a decision is not truer for having a birthday, and version control already
  keeps the date. State the decision; drop when it was taken.
- **Duplication of information from another comment** that sits closer to the source of
  truth about the stated fact. Say it once, where it belongs, and let the other places be
  quiet.
- **The previous state.** "Used to", "at first", "no longer" — a comment that explains the
  current code by contrast with a former state is addressed to the reviewer of a diff, and
  it persists to readers who never saw the diff. State the current fact in present tense;
  where the former state genuinely changes what someone does next, it is R8's footer
  material, never inline.

**Proportion and register.** A comment is sized by the surprise it defuses, not by the
effort behind the code — hard-won code attracts long comments, and that correlation is a
bias, not a reason. State facts in plain declarative sentences, one paragraph per
independent constraint; rhetorical build-up, bold-for-emphasis chains and dramatic phrasing
are essay tools, and in code they are noise.

⚠️ **Deliberate duplication is not this.** Where two places genuinely hold the same rule and
nothing mechanical keeps them in step, each may state it and say that the other exists —
there is no single source of truth to be closer to.

⛔ **Attribution of a DECISION goes; attribution of a FACT stays.** Where a value is what it
is because someone who was there confirmed it — a ground-truth expectation in a verification
harness, a briefed procedure, a number read off real equipment — naming the source *is* the
evidence for the value. Cut it and an unsourced number is left that nobody can check or
challenge. The test is what the name is doing: standing behind a claim about the world, or
decorating a choice the code could have justified on its own.

⛔ **The history of the changes is not cut, it is MOVED** — see R8.

---

## R8 — Keep the history that still matters, in a footer at the end of the source file

Scoped to **source files**.

A note saying an approach was tried and rejected, or recording how something came to be the
way it is, **stays in the same file as the code** — a reviewing agent uses it, and deleting
it is how a rejected approach gets re-attempted.

⛔ **Not all of it. Only what is still relevant.** A footer is not a dumping ground for
everything that ever happened to the file. A note earns its place if it would change what
someone does next — it stops an approach being re-tried, or it explains a constraint that is
not visible in the code. History that no longer bears on the code as it now stands goes.

⛔ **It does not stay inline.** Move it to a footer after all of the code. To a human reading
the code it is noise and it is now out of sight; to anyone who needs the history it is still
in the file that history is about.

⚠️ **History written during the current change is still history, and it is invisible to its
own author.** A change-relative comment — one explaining the code by contrast with what it
just replaced — is *true* the moment it is written, so reviewing your own fresh comments for
staleness passes it every time. The test that works: read each comment as if the change had
never happened; if it only makes sense as commentary on the diff, it is deleted, or the
little of it that would change what someone does next moves here. The review that produced
this note found three such comments on a branch whose refactoring cycle had already run.

⛔ **Each note names what it applies to — the function, class or variable — never a line
number.** A line number is stale the moment anything above it moves, and a footer is exactly
where nobody will notice that it has.

---

## R9 — Look for dead code; confirm with the owner and delete

Look for code that nothing uses: unused variables, functions, types,
imports, exports, constants, branches that cannot be reached.

**Report it as a list of identifiers** — the name, the file, and what makes it look dead —
and **confirm with the owner which ones go** before deleting any of them. Same shape as R6:
the finding is the deliverable, the deletion is the owner's call.

⛔ **Look only inside the scope being refactored.** The files and modules in the change, not
the whole application — unless the whole application is what is being refactored. A refactor
of one module is not an invitation to audit everything else.

⚠️ **Scope limits where candidates are found, not where uses are checked.** "Nothing uses
this" is a claim about the entire project, so search the entire project — call sites, tests,
docs, configuration — before naming an identifier dead. Say so when the evidence is weaker
than a full-project search.

⚠️ **A search finds text references, not all references.** Something can be reached by a
string lookup, dynamic dispatch, a build step, or a consumer outside the repo, and be alive
with zero matches. Where that is possible, say it in the list instead of resolving it
silently.

Where a dead-looking thing turns out to exist on purpose — a public API surface, a
deliberate placeholder — that reason is what R8's footer is for, so the next refactor does
not rediscover it as dead.

---

## R10 — Put each part in its logical place; create the place when it doesn't exist

Every part — a function, a type, a constant, a whole file — sits in some grouping, and a
grouping should be logical: everything in it relates to one idea. There are many ways an
idea can be defined; it could be a **subject** (a thing, entity, concept — a noun), a
**perspective** (some quality, characteristic, aspect — an adjective), an **action** (a
verb), or something else.

⚠️ **If you cannot say what a grouping is about in one sentence that covers everything in
it, something in it is in the wrong place.** No counting required; try it before anything
else here.

⚠️ **Cross-cutting concerns are the exception to this rule.** A concern like logging, error
handling, authorization or instrumentation has no single home by nature — its touch points
are spread through the code and cannot be gathered without changing what the code does. Its
implementation may well live in one place, but the calls into it stay scattered. Do not
report those as misplaced, and do not count them as coupling to be reduced.

**The validator: coupling down, cohesion up.** Good design is few and narrow connections
between groupings, one idea inside each. Check the work against it afterward — if neither
improved, the code was moved, not refactored.

**Tells that a part is misplaced.** Each is a question, not a verdict:

- Most of its callers sit in one other module.
- Its parameters and return types are all another module's types — it works on data that is
  not its own. The standard name is feature envy.
- Several modules each keep private helpers over the same shared type. That is the type
  asking for its own module, with its operations beside it. ⚠️ R5 can mask this:
  deduplicating a copied helper by exporting it from whichever file happened to hold one
  copy answers "is it duplicated?" while skipping "where does it live?". Do both.
- A routine change means editing the same two files together every time.
- Callers come from everywhere, across layers. Either a real shared abstraction that
  deserves its own place, or one module's internals leaking out — opposite fixes.

⚠️ High fan-in alone is not a defect; plenty of things are called from everywhere and belong
exactly where they are. Nothing moves to make a number smaller — the same qualifier R4 and
R5 carry.

**The corollary — create the place when none exists.** Where no existing grouping is the
right home, the refactor makes one: a new file, module or class that gathers scattered parts
and names what they were about, or raises them to an abstraction that was not there before.

- ⛔ **It must be nameable in the project's or the domain's existing vocabulary.** If naming
  it takes an invented term, it is not an element yet.
- ⛔ **`utils`, `helpers` and `common` are the failure, not the pattern.** They group by what
  was left over, which is not an idea.
- ⛔ **The new place sits at one level and depends downward** — see R6.

**Permission is split.** Moving a part between files already inside the refactor's scope is
part of the work — do it and say so. **Creating a new grouping, or moving a part across a
module or layer boundary, is confirmed with the owner first.**

⛔ **A move is a rename in disguise** — R3 applies in full: import paths, call sites, tests,
docs, and the comments that name the old location.

---

## R11 — A name says what the thing is within the current context and it should be understandable

R3 allows a rename and says how to carry one out. This is the rule for **what to rename
to** — and for reviewing the names that are already there, which is part of a refactor on
the same grounds as R7's stale comment: a name that stopped being true fails silently and
is believed.

**A name states what the element is** — not what it was before, not what happens to sit
next to it, not what its type is. Where the name and the element disagree, the name wins
with the reader and loses at runtime.

### The grouping supplies the context, so the name does not have to

Every element sits in a grouping that has a name of its own: a module, a file, a class, a
function. The reader arrives holding that name, so the element only has to say what
distinguishes it *there*. 

This is the same grouping R10 is about, and the two rules hold each other up: a grouping
that cannot be described in one sentence gives its members no context to be short inside,
and members that need their grouping's name repeated in their own are a sign the grouping
is not about one idea.

⚠️ **Exporting an element moves it to a different grouping.** A name that reads well only
because you can see the file it lives in has to be re-read from the outside when it leaves.

### Local names may be brief

A loop index, a lambda parameter, a value that lives three lines — these take the short
form that is customary for the language (`i`, `e`, `x`, `_`). The convention carries them;
spelling them out adds nothing. The shorter the life, the shorter the name may be.

### Ideally one to four words

**A name is one to four words unless there's a strong case for more.** If four words,
read inside the grouping's context, are not enough to say what the element is, that is
usually a fact about the element rather than about the name: it is doing more than one
thing, and it should be broken into parts that can each be named. That break-up is R4's
work, reached from the naming side.

⚠️ **Some things genuinely resist a short name** — a measured constant, a domain quantity
that carries conditions. There, use the shorter name and put a comment at the *declaration*
saying what it actually is. Prefer that to a name that keeps growing.

⛔ The comment goes where the name is defined, not where it is used. A caveat that lives
next to one of ten call sites is invisible to the other nine, and the name is what all ten
of them read.

### One vocabulary of nouns across the project

The project's things have names, and each thing is called that wherever it appears.

- **Generic programming terms need no explanation** — `buffer`, `index`, `cache`,
  `handler`. They come from outside the project and every reader already has them.
- **Project terms that are self-evident need none either.**
- **Project terms that are not self-evident go in a project dictionary, and the dictionary
  is part of the design** — it lives with the design documents, so a reader finds it
  without being told it exists.

⛔ **A project-specific noun that is in the code and nowhere in the design is a coinage,
not vocabulary.** Either it is obvious to someone who did not write it, or it earns an
entry. This is the code-side form of the plain-language rule in `CLAUDE.md`: a term is
established when it is written down, not when it was used once.

⚠️ R10 already requires a new grouping to be nameable in existing vocabulary. This says
where that vocabulary is kept, so the requirement can be checked rather than asserted.

### One thing has one name here, and preferably the same name elsewhere

**Within a context, one thing has exactly one name.** Two names for one thing is the
reader's most expensive discovery, because nothing announces that the two are the same and
they will eventually assume that they are not.

**Across contexts, the same thing keeps the same name** unless that collides with something
already there. A concept that crosses layers keeps its noun; the layer is already stated by
where the code lives. Where a rename is forced, say at the boundary which name maps to
which.

⚠️ This is the naming half of design rule #8. That rule stops two layers answering the same
question; this one stops one answer being called two things.

