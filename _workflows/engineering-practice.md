# Engineering practice

Generic practices the owner wants followed when writing code and the tests that check it, in
any project. Numbered `E<N>` so they can be cited ("engineering rule E1").

New rules are added here only with the owner's approval, like the design rules.

---

## E1 — A test taps production code for the thing it measures; it never restates it

**Do not reproduce production logic in a test.** The verification code must call the real
function for the quantity under test. **Refactor the production code if needed** — if the
quantity is buried in a component, a private helper or a render loop, extract it and have
production call the extracted version. Reaching for a copy because the original is awkward
to call is the failure, not the awkwardness.

### The distinction that makes this workable

A test does two things, and only one of them is borrowed:

| | Where it comes from |
|---|---|
| **the measured value** — what the system actually produces | production code, always |
| **the expectation** — the invariant, the bound, the shape it must hold to | the test's own words |

So this is not "assert the code equals itself". The test computes `x` through the real
placement function, and then says *in its own terms* that `x` must not change while the
aircraft has not moved. The claim is the test's; the number is the system's.

If a test cannot state its expectation without re-deriving the value, it does not have an
expectation yet — it has a snapshot. Say so and write it as one, deliberately.

### Where the subject is a drawing

Publish what was actually drawn and read that back. Recomputing what *should* have been
drawn tests the formula and not the drawing, and the failures that matter — a mark clipped
at an edge, a control that did not render — are invisible to the formula.

### Why

**A duplicated formula asserts only that the same mistake was made twice.** It passes at
the exact moment it is least useful: when the production logic is wrong. Worse, the copy
drifts — nothing compiles it against the original, so it goes on passing after the real
code has moved on, and it reads like coverage.

⚠️ **This one hides well, and the hiding is structural.** A test written *after* the code,
with the formula copied across, passes on the first run and looks finished. Nothing about
it looks wrong later either.

The case that produced this rule: a profile panel whose horizontal placement lived in a
private function inside the React component. The component already carried a comment
saying a test that recomputed the placement "would assert only that the same mistake was
made twice" — and the unit test sitting next to it restated the placement anyway, slot
test, clamp and all. It passed. The placement had been wrong on 36% of the archive for
some time. Extracting the function and calling it from both was a fifteen-minute change.

---

## E2 — A project with code keeps a dictionary, and the dictionary lives with the design

Every project that has a codebase keeps `docs/dictionary.md` in its repository: the
project's nouns that are not self-evident, each defined once, grouped by the idea they
belong to. It is a design document, not a memory file. It sits next to the specs so a
reader finds it without being told it exists, and whatever change adds or renames
vocabulary keeps it in step.

Entry rules (from the project where this started):

- An entry says what the thing **is**, not how it is computed. The calculation belongs in
  the code and appears here only where it *is* the definition.
- No file paths, constants, or tool names. The dictionary should read the same after a
  refactor.
- Generic programming terms and standard domain terms get no entry.
- One thing, one name. A project noun that is in the code and not in the dictionary is a
  coinage, not vocabulary (refactoring rule R11).

The project's `CLAUDE.md` links the dictionary. `_memory/` may hold terms the owner used in
conversation before they landed there, nothing more.

### Why

The plain-language rule in the root `CLAUDE.md` says a term is established when it is
written down, not when it was used once. Without one agreed place to write it down, that
rule cannot be checked: each session invents its own labels, the code carries names the
design never defined, and the next reader has to reverse-engineer vocabulary from call
sites. A dictionary makes "is this term established?" a lookup.

---

## E3 — Repository metadata names roles, not people

Labels, issue and PR templates, workflow and job names, and their descriptions are written
for a generic project with multiple humans and agents. They say *a maintainer*, *a person*,
*an agent*, and never name the owner, even where the owner is today the only human.

This covers the reusable structure, not the content filed into it. An issue or a comment may
say who reported what; that is a fact about one event. A label is applied to every issue
the project will ever have.

### Why

Metadata outlives the arrangement it was written under. A collaborator or a second agent
arrives, and a label reading "Set aside by the owner" either excludes them or gets reinterpreted
silently. That label was on another project's repository until it was rewritten as "Set aside by a
maintainer". Written generically from the start, nothing needs rewriting when a second
person joins.
