# Design rules — applications & UX

Generic design rules the owner wants followed when building applications and user
interfaces, in any project. Numbered for stable reference ("design rule #N").

Projects may materialize these in their own `docs/design-rules.md` — only
when a rule needs project-specific clarification: cite the generic rule, add
the project-specific reading, and keep any rules that are purely local to
that project. Absent such a file, the generic rules apply as written. New
generic rules are added here only with the owner's approval; when a project-level
rule turns out to generalize, extract it here and leave the materialization
behind.

---

## 1. Indicative UI must never lie

Any UI element that **states** a fact about system state — a selected option,
a toggle, a count, a status label, a highlighted filter — MUST reflect the
actual state of the underlying data model at all times: including defaults,
view switches, first render, and after async updates.

Elements that **do** things — buttons, commands, gestures ("re-sort by X",
"refresh") — assert nothing about current state and are exempt: an action is
valid from any state.

The distinction is nouns/statements vs verbs. Statements must be true;
commands need only be executable.

Prefer designs where divergence is *impossible* (state owned in one place,
per view where views differ) over patching displays case-by-case.

---

## 2. An analytical panel must contain its whole subject

Pushing part of the subject off-panel defeats the purpose of the panel. When
the subject does not fit, **change the scale** — do not clip the subject and
indicate what was cut.

An off-edge marker ("+4 more →") is an admission that the panel failed at its
one job. The reader cannot reason about a distribution, a sequence or a
formation from the part that happened to fit.

Corollaries:

- Prefer a coarser but honest scale over a finer scale that excludes data.
  A grid at 1 NM showing everything beats a grid at ½ NM showing two thirds.
- **Choose the scale once per dataset and freeze it.** A scale recomputed per
  frame restates itself while nothing about the subject changed — which is
  also a rule #1 violation.
- Where the scale changes between datasets, **say which scale is in use.**
  Two grids at different steps look identical.

This governs panels whose job is measurement. It does not govern lists,
tables or feeds, where "the first N, scroll for more" is the honest shape.

---

## 3. Responsive layout adapts; it does not scroll sideways

Generalizable to any app that claims a responsive layout.

Content layout should adapt to the size of the window. Normally — unless
specified otherwise — the content should not require horizontal scroll.

If elements don't fit horizontally, the layout should change: **reflow the
elements, or reduce the number of elements, or change the element
representation** so that everything fits. Those are the three moves, roughly in
order of preference.

There should be a **minimum "flowable" width** of the page, beyond which these
rules don't apply and horizontal scroll is inevitable. In good responsive apps
that minimum corresponds to a normal phone screen. State it as a named constant
so tests and screenshot matrices read it from one place.

⛔ **Clipping is not one of the three moves.** A clipped control looks like a
control that is not there, so the reader stops looking for it; dropping a readout
or shortening a label states nothing false. Verify at the minimum width, not only
at the comfortable one — the failure is invisible where everything happens to fit.

---

## 4. A control must not move itself, or rewrite what precedes it

Two halves of one idea: a user's action should not disturb what they were just
looking at.

**A control must not displace itself.** Interacting with a control should leave
it where it was, so nobody has to chase it across the screen to undo what they
just did. Prefer disabling to hiding, and reserve the space either way.

**Manipulating a control must not lead to the immediate displacement or
disappearance of that control.** Where a control's own action could remove it —
by triggering a layout change, a mode switch, or a reflow — the control stops at
the limit instead. It refuses the last increment; it does not spend it on its own
destruction.

⚠️ This does not forbid the control disappearing for some *other* reason. A
splitter that vanishes because the window was resized past the width where two
columns fit is fine — the user did not remove it by using it. The test is whether
the control's own manipulation is what took it away.

**An input must not change what comes before it in reading order** — what sits
above it, or to its left. Reading top-to-bottom and left-to-right, the things
before an input are the context you have already taken in; rewriting them means
the reader has to look backwards to find out what their action did.

The case that produced this: an event name rendered *before* the dropdowns that
determine it, so choosing a year silently rewrote a heading the reader had
already passed.

*(The original phrasing said "to the right and to the top". Read as reading-order —
before the input — since the example is a name preceding its own controls.)*

---

## 5. Don't speak to the user in the language of system internals

Don't talk to the user in terms of the system's internals, which they have no
reason to understand. Labels, controls and messages use the user's vocabulary,
not the identifiers, letters or type names the implementation happens to carry.

Internal names may exist in the code — they are often the right way to tie an
implementation back to its design notes — but they must not reach the screen.

The case that produced this: panels named `A` through `F` in the design notes,
and a row of buttons labelled `B` `D` `F` `A` `E` in the interface. No pilot calls
them that, so the reader had to learn our vocabulary before they could find out
what any button did.

⚠️ This one hides well. It survived a rule already written against it, in the one
place nobody re-read — a test asserting the *declaration* carried no letters
passed while the *rendered* placeholders still printed them. Assert what reaches
the screen, not what the source intends.

---

## 6. Separate the architecture into layers, and let them depend downward only

Separate app and data architecture into layers. The ones that concern the UI are
typically three:

| layer | what it holds |
|---|---|
| **Data model** | the truth about the objects being displayed and interacted with |
| **UI model** | that truth translated into UI-level language, plus UI state of its own — selection, hover, what is expanded, what is being dragged |
| **UI components** | the toolkit primitives or drawing procedures that reflect the UI state, and that the user actually sees and acts on |

⛔ **The dependencies run one way and only one way:**

```
UI COMPONENTS  →  UI MODEL  →  DATA MODEL
```

Nothing points back up. A data model that knows about a component, or a UI model
that reaches for a widget, has collapsed the separation whatever the file layout
says.

This buys three things: separation of concerns, a clear mental picture of the
subject matter, and unit tests that can address a layer without standing up the
one above it.

⚠️ **The corollary that comes up most often: a visual invariant belongs in a
model, not in a component.** When the interface must hold something still, or
keep two things consistent, produce that in the model and let the component draw
it plainly. A component that computes a correction to keep something still is
asserting an invariant the model does not have — it works until a second
component, or a second moment, needs the same thing.

The case that produced this: when the lead of a formation lands, the aircraft
behind it must not move on the panel. That holds because the incoming lead's
position is computed from its own recorded anchor — a change in the model at the
moment of the switch — and not because the panel nudges anything.

---

## 7. A heading aligns the same way as the content under it

A column of numbers is right-aligned so the digits line up. Its heading is
right-aligned too. A left-aligned heading over right-aligned numbers points at
nothing, and the eye has to cross the gap to work out which column it belongs to.

The same holds for any other alignment: whatever the content does, its heading
does.

---

## 8. A consumer of a higher layer does not reach into the lower one for the same class of data

In a layered architecture, the consumer of the higher layer should not access the same
class of data from the lower layer. This is a variation of having a single source of
truth for each type of data and each data consumer.

Rule #6 makes dependencies run downward only; this rule constrains them further. A
consumer may depend on the layer below its usual source for a *different* class of data,
but once a layer publishes a class — positions, say — every consumer of that layer takes
that class from it and nowhere else. Two layers answering the same question is how two
panels disagree about one aircraft.

⚠️ **The violation hides in the seams.** The consumer that mixes layers still works —
both sources are usually right at once — and it fails only where the layers legitimately
differ, which is exactly where the higher layer exists to be better.

The case that produced this: a replay app whose build published a cleaned position per
aircraft per second, ghosts marked. The profile read it; the map kept reading raw
recorded samples, and altitude and lifecycle came from raw tracks everywhere. The two
paths bridged silences under different rules, so 20.5% of aircraft-seconds were drawn on
the map while absent from the profile, an aircraft cut a 14-minute corner as an unmarked
straight line, and tests that tapped the lower layer reported 212 px of movement in a
panel that draws the higher one and never moved.

---

## 9. A property the design declares fixed must be enforced, not just initialized

Where the design says a view has some property — north-up, always sorted by time,
never below a minimum size — setting that property when the view is created does
not give it to you. It gives you an opening condition. If the interaction that
changes it is still live, the property holds only until the user happens to use
that interaction, and nothing says otherwise when they do.

So: set it **and** disable the means of changing it. Where the means cannot be
disabled, the property is not fixed, and the design should stop saying it is.

⚠️ **A test that reads the property will pass anyway**, which is what makes this
one durable. The test creates the view, reads the value, finds what was set, and
reports the invariant as held. It never performs the gesture, because the gesture
is not supposed to exist. Assert it after doing the thing that would break it, or
assert that the means is disabled.

The case that produced this: a map documented as north-up and constructed with
`bearing: 0`, with a settled design decision behind it — but drag-rotate and
touch-rotate were left at their library defaults, so a right-drag rotated it. A
test asserting the bearing was zero had passed since the panel was built.

Related: rule #1 is about a display that *misstates* state. This is the one where
the display is honest and the constraint was never real.

---

## 10. Standardize the controls: one kind, one size, one behavior

The same kind of control has the same dimensions and behavior wherever it appears
in the application. A toggle on one panel and a toggle on another are the same
control in different places, and looking like it is the point — a reader who has
learned one has learned them all.

An interactive control reacts to hover **and** to the pressed state, not only
hover. Pressed is its own state, distinct from hover and from "on": the control
answers the finger before the click lands. Hover does not exist on touch, so a
control whose only feedback is hover has no feedback at all on the device the
app is most likely being tested on.

**How to apply:** one shared component (or one shared style) per kind of control,
so call sites cannot drift apart. A control drawn by hand — on a canvas, in SVG —
counts as the same kind and is held to the same dimensions and states, or better,
replaced with the shared one overlaid.

The case that produced this: a map panel grew a row of 30 px mode buttons with
hover and pressed states while the profile panel's tail-number toggle stayed a
16 px square drawn on the canvas with its own hand-rolled hit test and no hover
at all — two toggles, two vocabularies of size and feedback, one application.
