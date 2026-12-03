import { afterEach, describe, expect, test } from "bun:test";
import { g2Subject, REPLIES } from "../src/approval";
import { commentUrl } from "../src/approval";
import { checkSpecResult, draftLine, roundLine, sketchOptions, SPEK_POLICY } from "../src/drafts";
import type { RunFile } from "../src/fabro-api";
import { FEEDBACK_REPLIES, isPick } from "../src/feedback";
import { MARKER } from "../src/issue";
import { moveAllowed } from "../src/labels";
import { DRAFT_GIVE_UP_MS, DRAFT_WAIT_MS } from "../src/status";
import { HEAD_SHA, harness, resultArtifact, workflowFolder } from "./kit/harness";
import { SAM, NATE, payloads, ALEX, STRANGER, type User } from "./kit/payloads";

let h: ReturnType<typeof harness> | undefined;
afterEach(() => {
  h?.stop();
  h = undefined;
});

const ISSUE = 26;
const CHANGE = "add-band-discovery-swipe";
const BRANCH = `change/${CHANGE}`;
const FOLDER = `openspec/changes/${CHANGE}`;
const PAGES = `https://natea.github.io/newenglandmusic/changes/${CHANGE}`;
const DESIGN = "## Context\n\nThe discover page.\n\n## Sketches\n\n- sketches/a.html\n- sketches/b.html\n- sketches/c.html\n\n## Risks\n\nNone.\n";
const SKETCH = (text: string) => `<!doctype html><html><body><h1>${text}</h1></body></html>\n`;
const DRAFT_FILES: Record<string, string> = {
  ".openspec.yaml": "schema: spec-driven\n",
  "proposal.md": `Issue: [#${ISSUE} Swipe](x)\n\n## Why\n`,
  "design.md": DESIGN,
  "tasks.md": `Issue: [#${ISSUE} Swipe](x)\n\n## 1. Do\n`,
  "specs/band-discovery/spec.md": "## ADDED Requirements\n",
  "sketches/a.html": SKETCH("A"),
  "sketches/b.html": SKETCH("B"),
  "sketches/c.html": SKETCH("C"),
  "sketches/options.json": JSON.stringify(["a", "b", "c"].map((l) => ({ file: `${l}.html`, label: `Option ${l}`, thesis: "Why.", risk: "Risk." }))),
};
const DRAFT_COMMENT = 8800;

/**
 * Issue 26 waiting for review with its draft published on `change/add-band-discovery-swipe`. By
 * default the bridge recorded the draft's state; `legacy` leaves it out, as for a draft published
 * before this change.
 */
function waiting(opts: { state?: string; approved?: boolean; legacy?: boolean; comments?: { user: User; body: string }[]; runIds?: string[] } = {}) {
  h = harness({ runIds: opts.runIds ?? ["REV1", "REV2", "BUILD1"] });
  Object.assign(h.github.files, workflowFolder("build"));
  const issue = h.github.addIssue(ISSUE, NATE, {
    labels: ["type:feature", `state:${opts.state ?? "spec-review"}`, "needs-design"],
    comments: [{ user: NATE, body: `Read the [proposal](${PAGES}/#/changes/${CHANGE}).\n${MARKER}` }, ...(opts.comments ?? [])],
  });
  issue.comments[0].id = DRAFT_COMMENT;
  h.store.addRun({ runId: "SPEC1", issue: ISSUE, workflow: "spec", targetSha: HEAD_SHA });
  h.store.finishRun("SPEC1");
  h.store.setChange("SPEC1", CHANGE);
  h.github.heads.set(BRANCH, h.github.commit("draft1", HEAD_SHA, { message: `Draft proposal ${CHANGE}` }));
  for (const [path, text] of Object.entries(DRAFT_FILES)) h.github.files[`${FOLDER}/${path}`] = text;
  if (!opts.legacy) h.store.setDraftState({ change: CHANGE, issue: ISSUE, labels: ["needs-design"], offered: ["a", "b", "c"], commentId: DRAFT_COMMENT });
  if (opts.approved) {
    h.github.heads.set(BRANCH, h.github.commit("g2sha", "draft1", { message: g2Subject(CHANGE) }));
    h.store.recordApproval({ issue: ISSUE, change: CHANGE, commentId: 7001, g2Sha: "g2sha" });
  }
  return h;
}

let nextComment = 6000;
const comment = (from: User, body: string, commentId = nextComment++) =>
  h!.send("issue_comment", payloads.commentCreated(ISSUE, from, body, { commentId }));
const bodies = () => h!.github.commentsOf(ISSUE).map((c) => c.body);
const specStarts = () => h!.starts().filter((s) => s.workflow === "spec");
const inputs = (i = 0) => h!.starts()[i].intent.args.inputs;

/** A revision result, as the fork's spec workflow writes it. */
const revision = (extra: Record<string, unknown> = {}) => ({
  change: CHANGE,
  labels: ["needs-design"],
  state: null,
  message: "Option C now plays the band's video. The show picker appears only after a right swipe.",
  reviewed: "passed",
  revision: true,
  files: Object.keys(DRAFT_FILES).filter((f) => f !== "sketches/a.html" && f !== "sketches/b.html").sort(),
  ...extra,
});
const modified = (name: string, text: string): RunFile => ({ change_kind: "modified", new_file: { name: `${FOLDER}/${name}`, contents: text } });
const deleted = (name: string): RunFile => ({ change_kind: "deleted", new_file: { name: "", contents: null }, old_file: { name: `${FOLDER}/${name}` } });
const NARROWED: RunFile[] = [
  modified("sketches/c.html", SKETCH("C with video")),
  modified("sketches/options.json", JSON.stringify([{ file: "c.html", label: "Photo stack", thesis: "Why.", risk: "Risk." }])),
  modified("design.md", DESIGN.replace("- sketches/a.html\n- sketches/b.html\n", "")),
  modified("specs/band-discovery/spec.md", "## ADDED Requirements\n\nVideo plays.\n"),
  deleted("sketches/a.html"),
  deleted("sketches/b.html"),
];

/** Lets the revision run `runId` succeed with `result` and `files`, and has the watcher read it. */
async function finishRevision(runId = "REV1", result: unknown = revision(), files: RunFile[] = NARROWED) {
  h!.fabro.setRun(runId, { kind: "succeeded", reason: "completed" }, { artifacts: [resultArtifact(result, { stage: "finish@1" })], files: { data: files, meta: {} } });
  await h!.watcher.poll();
}

/** The Spek job publishing the revision: each remaining sketch page serves its new text, with the policy tag. */
function publishPages(texts: Record<string, string> = { "sketches/c.html": SKETCH("C with video") }) {
  for (const [file, text] of Object.entries(texts)) {
    h!.pages.texts.set(`${PAGES}/${file}`, text.replace("<!doctype html>", `<!doctype html>${SPEK_POLICY}`));
  }
}

describe("design-feedback: Feedback on a waiting proposal starts a revision", () => {
  test("Feedback before G2", async () => {
    waiting();
    await comment(NATE, "i like C, but play the video instead of the photo");
    expect(specStarts()).toHaveLength(1);
    expect(bodies().at(-1)).toContain("The agent is revising the proposal from the feedback (spec).");
  });

  test("Feedback after G2", async () => {
    waiting({ state: "needs-design", approved: true });
    await comment(NATE, "make the swipe hint bigger");
    expect(specStarts()).toHaveLength(1);
  });

  test("The approval isn't feedback", async () => {
    waiting();
    await comment(NATE, "/approve");
    expect(h!.store.approval(ISSUE)?.change).toBe(CHANGE);
    expect(specStarts()).toEqual([]);
  });

  test("No draft yet", async () => {
    h = harness();
    h.github.addIssue(ISSUE, NATE, { labels: ["state:spec-review"] });
    h.store.addRun({ runId: "SPEC1", issue: ISSUE, workflow: "spec", targetSha: HEAD_SHA });
    h.store.finishRun("SPEC1");
    await comment(NATE, "any news?");
    expect(h.starts()).toEqual([]);
  });

  test("An issue being built", async () => {
    waiting({ state: "building", approved: true });
    await comment(NATE, "one more thing");
    expect(h!.starts()).toEqual([]);
  });
});

describe("design-feedback: Anyone on the intake list gives feedback", () => {
  test("Someone not on the intake list", async () => {
    waiting();
    const before = bodies().length;
    await comment(STRANGER, "make it pink");
    expect(h!.starts()).toEqual([]);
    expect(h!.store.pendingFeedback(ISSUE)).toEqual([]);
    expect(bodies()).toHaveLength(before);
  });

  test("Another intake user", async () => {
    waiting();
    await comment(ALEX, "can the cards be bigger?");
    expect(specStarts()).toHaveLength(1);
    expect(JSON.parse(inputs().feedback as string)).toEqual([{ author: "alex", body: "can the cards be bigger?" }]);
  });
});

describe("design-feedback: Revisions and picks act only while the issue waits", () => {
  test("Pending feedback after the issue moved on", async () => {
    waiting();
    await comment(NATE, "play the video");
    await comment(ALEX, "and bigger cards");
    // Nate sets building by hand while the revision runs
    h!.github.issues.get(ISSUE)!.labels = [{ name: "state:building" }, { name: "needs-design" }];
    await finishRevision();
    expect(specStarts()).toHaveLength(1);
  });

  test("A revision result after the issue moved on", async () => {
    waiting();
    await comment(NATE, "play the video");
    h!.github.issues.get(ISSUE)!.labels = [{ name: "state:building" }, { name: "needs-design" }];
    await finishRevision();
    expect(h!.github.heads.get(BRANCH)).toBe("draft1");
    expect(bodies().at(-1)).toContain(FEEDBACK_REPLIES.tooLate);
  });
});

describe("design-feedback: Picks and feedback wait for a revision in progress", () => {
  test("A pick while a revision runs", async () => {
    waiting({ state: "needs-design", approved: true });
    await comment(NATE, "make the hint bigger");
    await comment(ALEX, "c");
    expect(h!.store.pick(ISSUE)).toBeNull();
    expect(h!.starts().map((s) => s.workflow)).toEqual(["spec"]);
    expect(bodies().at(-1)).toContain(FEEDBACK_REPLIES.pickHeld);
  });

  test("Feedback while the revision's comment waits", async () => {
    waiting();
    await comment(NATE, "play the video");
    await finishRevision();
    expect(h!.store.hasWaitingDraft(ISSUE)).toBe(true);
    await comment(ALEX, "and a bigger hint");
    expect(specStarts()).toHaveLength(1);
    publishPages();
    await h!.watcher.poll();
    expect(specStarts()).toHaveLength(2);
    expect(JSON.parse(inputs(1).feedback as string)).toEqual([{ author: "alex", body: "and a bigger hint" }]);
  });
});

describe("design-feedback: A draft published before this change can be revised and picked", () => {
  test("Issue 26's draft from before the deploy", async () => {
    waiting({ legacy: true, comments: [{ user: NATE, body: "i like C, but play the video" }] });
    await h!.bridge.catchUp();
    expect(specStarts()).toHaveLength(1);
    expect(JSON.parse(inputs().feedback as string)).toEqual([{ author: "natea", body: "i like C, but play the video" }]);
    expect(await h!.bridge.feedback.offered(CHANGE)).toEqual(["a", "b", "c"]);
    // the labels come from the issue when the old run's result is gone
    await finishRevision();
    expect(h!.github.heads.get(BRANCH)).not.toBe("draft1");
  });
});

describe("design-feedback: One revision at a time", () => {
  test("Feedback while a revision runs", async () => {
    waiting();
    await comment(NATE, "play the video");
    await comment(ALEX, "bigger cards");
    await comment(SAM, "and icons");
    expect(specStarts()).toHaveLength(1);
    await finishRevision();
    publishPages();
    await h!.watcher.poll();
    expect(specStarts()).toHaveLength(2);
    expect(JSON.parse(inputs(1).feedback as string).map((f: { author: string }) => f.author)).toEqual(["alex", "mark-g"]);
  });

  test("The same comment twice", async () => {
    waiting();
    await comment(NATE, "play the video", 6500);
    await comment(NATE, "play the video", 6500);
    expect(specStarts()).toHaveLength(1);
  });

  test("A failed revision lets the next feedback start", async () => {
    waiting();
    await comment(NATE, "play the video");
    await comment(ALEX, "bigger cards");
    h!.fabro.setRun("REV1", { kind: "failed", reason: "boom" });
    await h!.watcher.poll();
    expect(specStarts()).toHaveLength(2);
  });
});

describe("design-feedback: Feedback is caught up on start", () => {
  test("Feedback while the bridge was down", async () => {
    waiting({ comments: [{ user: ALEX, body: "bigger cards please" }] });
    await h!.bridge.catchUp();
    expect(specStarts()).toHaveLength(1);
    await h!.bridge.catchUp();
    expect(specStarts()).toHaveLength(1);
  });
});

describe("design-feedback: The revision run carries the feedback", () => {
  test("Revision run for issue 26", async () => {
    waiting();
    await comment(NATE, "play the video");
    const { intent } = h!.starts()[0];
    expect(intent.target).toEqual({ kind: "git", repo: "natea/newenglandmusic", branch: BRANCH, sha: "draft1" });
    expect(intent.args.inputs).toMatchObject({
      issue_number: String(ISSUE),
      change_name: CHANGE,
      feedback: JSON.stringify([{ author: "natea", body: "play the video" }]),
      revision_scope: "proposal",
    });
    expect(intent.args.labels).toEqual({ issue: String(ISSUE) });
  });
});

describe("design-feedback: A revision's result is checked before use", () => {
  test("A new change instead of a revision", async () => {
    waiting();
    await comment(NATE, "play the video");
    await finishRevision("REV1", revision({ change: "add-swipe-deck" }));
    expect(h!.github.heads.get(BRANCH)).toBe("draft1");
    expect(bodies().at(-1)).toContain(FEEDBACK_REPLIES.unusable);
  });

  test("A revision that sends the issue back", async () => {
    waiting();
    h!.store.claimSpec(ISSUE);
    await comment(NATE, "play the video");
    await finishRevision("REV1", revision({ state: "needs-info", labels: ["clarity:3"] }));
    expect(h!.github.labelsOf(ISSUE)).toContain("state:spec-review");
    expect(h!.store.hasSpecAttempt(ISSUE)).toBe(true);
    expect(bodies().at(-1)).toContain(FEEDBACK_REPLIES.unusable);
  });

  test("A revision that drops needs-design", async () => {
    waiting();
    await comment(NATE, "play the video");
    await finishRevision("REV1", revision({ labels: [] }));
    expect(h!.github.heads.get(BRANCH)).toBe("draft1");
    expect(bodies().at(-1)).toContain(FEEDBACK_REPLIES.unusable);
  });
});

describe("design-feedback: A revision is committed on top of the draft branch", () => {
  test("Revision committed", async () => {
    waiting();
    await comment(NATE, "play the video", 6100);
    await finishRevision();
    const head = h!.github.heads.get(BRANCH)!;
    expect(h!.github.graph.get(head)?.parents).toEqual(["draft1"]);
    const tree = h!.github.git.trees.at(-1) as { tree: { path: string; sha?: null; content?: string }[] };
    expect(tree.tree.map((e) => e.path).sort()).toEqual(
      [
        "design.md",
        "sketches/a.html",
        "sketches/b.html",
        "sketches/c.html",
        "sketches/options.json",
        ...["a.html", "b.html", "c.html", "feedback.md", "options.json"].map((f) => `sketches/round-1-${f}`),
        "specs/band-discovery/spec.md",
      ].map((p) => `${FOLDER}/${p}`),
    );
    expect(tree.tree.filter((e) => e.sha === null).map((e) => e.path)).toEqual([`${FOLDER}/sketches/a.html`, `${FOLDER}/sketches/b.html`]);
    // only IDs and links in the message, never the feedback's text
    const message = h!.github.graph.get(head)!.message;
    expect(message).toContain(`issues/${ISSUE}#issuecomment-6100`);
    expect(message).not.toContain("play the video");
  });

  test("A stray edit", async () => {
    waiting();
    await comment(NATE, "play the video");
    await finishRevision("REV1", revision(), [...NARROWED, { change_kind: "modified", new_file: { name: "discovery/views.py", contents: "x" } }]);
    const tree = h!.github.git.trees.at(-1) as { tree: { path: string }[] };
    expect(tree.tree.some((e) => e.path === "discovery/views.py")).toBe(false);
  });

  test("A renamed file", async () => {
    waiting();
    await comment(NATE, "play the video");
    await finishRevision("REV1", revision(), [
      ...NARROWED,
      { change_kind: "renamed", new_file: { name: `${FOLDER}/sketches/d.html`, contents: "x" }, old_file: { name: `${FOLDER}/sketches/c.html` } },
    ]);
    expect(h!.github.heads.get(BRANCH)).toBe("draft1");
    expect(bodies().at(-1)).toContain(FEEDBACK_REPLIES.movedFile);
  });

  test("Refs written for a revision", async () => {
    waiting();
    await comment(NATE, "play the video");
    await finishRevision();
    const refs = h!.github.calls.filter((c) => c.path.includes("/git/refs"));
    expect(refs.map((c) => [c.method, c.path, (c.body as { force?: boolean }).force])).toEqual([
      ["PATCH", `/repos/natea/newenglandmusic/git/refs/heads/${BRANCH}`, false],
    ]);
  });
});

describe("design-feedback: A draft that moved isn't overwritten", () => {
  test("The branch moved", async () => {
    waiting();
    await comment(NATE, "play the video");
    h!.github.heads.set(BRANCH, h!.github.commit("natefix", "draft1", { message: "Nate's fix" }));
    await finishRevision();
    expect(h!.github.heads.get(BRANCH)).toBe("natefix");
    expect(bodies().some((b) => b.startsWith("The draft changed while the agent worked"))).toBe(true);
  });
});

describe("issue-intake: Catch-up also runs every 5 minutes, for feedback", () => {
  /** A comment GitHub never delivered: it is on the issue, and no webhook came. */
  const undelivered = (from: User, body: string) =>
    h!.github.commentsOf(ISSUE).push({ id: nextComment++, body, user: from, created_at: new Date(Date.now() + h!.pages.clockMs).toISOString() });

  test("A comment whose webhook timed out", async () => {
    waiting();
    h!.store.claimSpec(ISSUE);
    undelivered(NATE, "please add Spotify back, as the last option");
    h!.pages.clockMs = 2 * 60_000;
    await h!.bridge.catchUp({ periodic: true });
    expect(specStarts()).toHaveLength(1);
    expect(JSON.parse(inputs(0).feedback as string)).toEqual([{ author: "natea", body: "please add Spotify back, as the last option" }]);
  });

  test("A new comment is left to its webhook", async () => {
    waiting();
    h!.store.claimSpec(ISSUE); // the draft's own spec attempt, so catch-up starts no spec run
    h!.pages.clockMs = 30_000;
    undelivered(ALEX, "not Spotify please");
    await h!.bridge.catchUp({ periodic: true });
    expect(specStarts()).toHaveLength(0);
  });
});

describe("design-feedback: A revision on a moved draft is tried again once", () => {
  test("Revised again on the new head", async () => {
    waiting();
    await comment(NATE, "can we add an embeddable bandcamp player?", 6801);
    h!.github.heads.set(BRANCH, h!.github.commit("natefix", "draft1", { message: "Keep round 1" }));
    await finishRevision();
    expect(bodies().some((b) => b.startsWith(FEEDBACK_REPLIES.branchMovedRetrying))).toBe(true);
    expect(specStarts()).toHaveLength(2);
    expect(h!.starts()[1].intent.target.sha).toBe("natefix");
    expect(JSON.parse(inputs(1).feedback as string)).toEqual([{ author: "natea", body: "can we add an embeddable bandcamp player?" }]);
    expect(h!.store.run("REV2")?.retry).toBe(true);
    expect(h!.store.feedbackOf("REV2").map((f) => f.commentId)).toEqual([6801]);
  });

  test("Moved again", async () => {
    waiting();
    await comment(NATE, "can we add an embeddable bandcamp player?");
    h!.github.heads.set(BRANCH, h!.github.commit("natefix", "draft1", { message: "Keep round 1" }));
    await finishRevision();
    h!.github.heads.set(BRANCH, h!.github.commit("natefix2", "natefix", { message: "Another" }));
    await finishRevision("REV2");
    expect(h!.github.heads.get(BRANCH)).toBe("natefix2");
    expect(bodies().at(-1)).toContain(FEEDBACK_REPLIES.branchMoved);
    expect(specStarts()).toHaveLength(2);
  });

  test("Other feedback waiting", async () => {
    waiting();
    await comment(NATE, "can we add an embeddable bandcamp player?", 6811);
    await comment(ALEX, "not Spotify please", 6812);
    expect(specStarts()).toHaveLength(1);
    h!.github.heads.set(BRANCH, h!.github.commit("natefix", "draft1", { message: "Keep round 1" }));
    await finishRevision();
    expect(specStarts()).toHaveLength(2);
    expect(h!.store.feedbackOf("REV2").map((f) => f.commentId)).toEqual([6811, 6812]);
  });

  test("The retry's feedback no longer counts as moved", async () => {
    waiting();
    await comment(NATE, "can we add an embeddable bandcamp player?");
    h!.github.heads.set(BRANCH, h!.github.commit("natefix", "draft1", { message: "Keep round 1" }));
    await finishRevision();
    expect(h!.store.pendingAfterMove(ISSUE)).toBe(false);
  });
});

describe("design-feedback: After G2 a revision changes only the sketches", () => {
  test("The run is told it may change only the sketches", async () => {
    waiting({ state: "needs-design", approved: true });
    await comment(NATE, "bigger hint");
    expect(inputs().revision_scope).toBe("sketches");
    expect(h!.starts()[0].intent.target.sha).toBe("g2sha");
  });

  test("A revision after G2 that changes the proposal", async () => {
    waiting({ state: "needs-design", approved: true });
    await comment(NATE, "bigger hint");
    await finishRevision("REV1", revision({ files: Object.keys(DRAFT_FILES).sort() }), [modified("proposal.md", "## Why\n\nMore.\n")]);
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    expect(bodies().at(-1)).toContain(FEEDBACK_REPLIES.confirmed);
  });

  test("A revision after G2 that changes a sketch", async () => {
    waiting({ state: "needs-design", approved: true });
    await comment(NATE, "bigger hint");
    await finishRevision("REV1", revision({ files: Object.keys(DRAFT_FILES).sort() }), [
      modified("sketches/c.html", SKETCH("C bigger")),
      modified("sketches/options.json", DRAFT_FILES["sketches/options.json"].replace("Option c", "Photo stack")),
      modified("design.md", DESIGN.replace("- sketches/c.html", "- sketches/c.html, with a bigger hint")),
    ]);
    expect(h!.github.graph.get(h!.github.heads.get(BRANCH)!)?.parents).toEqual(["g2sha"]);
  });
});

describe("design-feedback: The issue is told what the revision changed", () => {
  test("Revision reported", async () => {
    waiting();
    await comment(NATE, "play the video");
    await finishRevision();
    publishPages();
    await h!.watcher.poll();
    const last = bodies().at(-1)!;
    expect(last).toContain("Option C now plays the band's video.");
    expect(last).toContain(`${PAGES}/#/changes/${CHANGE}`);
    expect(last).toContain("the run in Fabro");
    expect(h!.github.labelsOf(ISSUE)).toContain("state:spec-review");
  });

  test("Pages that never update", async () => {
    waiting();
    await comment(NATE, "play the video");
    await finishRevision();
    await h!.watcher.poll();
    expect(h!.store.hasWaitingDraft(ISSUE)).toBe(true);
    h!.pages.clockMs = DRAFT_WAIT_MS;
    await h!.watcher.poll();
    expect(bodies().at(-1)).toContain("Option C now plays");
    expect(bodies().at(-1)).not.toContain("<img");
  });
});

describe("design-feedback: The revision's pages are new before the comment goes out", () => {
  test("Old thumbnails still live", async () => {
    waiting();
    await comment(NATE, "play the video");
    await finishRevision();
    publishPages({ "sketches/c.html": SKETCH("C") }); // still the old text
    await h!.watcher.poll();
    expect(h!.store.hasWaitingDraft(ISSUE)).toBe(true);
    publishPages();
    await h!.watcher.poll();
    const head = h!.github.heads.get(BRANCH)!;
    expect(bodies().at(-1)).toContain(`${PAGES}/sketches/c.png?v=${head}`);
  });
});

describe("design-feedback: One sketch left asks for confirmation", () => {
  test("One refined sketch", async () => {
    waiting();
    await comment(NATE, "i like C, but play the video");
    await finishRevision();
    publishPages();
    await h!.watcher.poll();
    expect(bodies().at(-1)).toContain("Reply with c to use this design, or say what else to change.");
    expect(h!.github.labelsOf(ISSUE)).toContain("state:spec-review");
    expect(await h!.bridge.feedback.offered(CHANGE)).toEqual(["c"]);
  });

  test("Several sketches left", async () => {
    waiting();
    await comment(NATE, "make them all denser");
    await finishRevision("REV1", revision({ files: Object.keys(DRAFT_FILES).sort() }), [modified("sketches/a.html", SKETCH("A dense"))]);
    publishPages({ "sketches/a.html": SKETCH("A dense"), "sketches/b.html": SKETCH("B"), "sketches/c.html": SKETCH("C") });
    await h!.watcher.poll();
    expect(bodies().at(-1)).toContain("Reply here with a, b or c.");
  });
});

describe("design-feedback: A bare letter records the pick", () => {
  test("isPick", () => {
    expect(isPick("C.", ["a", "b", "c"])).toBe("c");
    expect(isPick(" c! ", ["a", "b", "c"])).toBe("c");
    expect(isPick("d", ["c"])).toBeNull();
    expect(isPick("C, but with the video playing", ["c"])).toBeNull();
  });

  test("Picked before G2", async () => {
    waiting();
    await comment(ALEX, "C.");
    expect(h!.store.pick(ISSUE)?.letter).toBe("c");
    expect(h!.starts()).toEqual([]);
    expect(bodies().at(-1)).toContain(FEEDBACK_REPLIES.pickedBeforeG2("c"));
  });

  test("Picked after G2", async () => {
    waiting({ state: "needs-design", approved: true });
    await comment(SAM, "c");
    expect(h!.github.labelsOf(ISSUE)).toContain("state:building");
    expect(bodies().some((b) => b.includes(FEEDBACK_REPLIES.pickedAfterG2("c")))).toBe(true);
    expect(h!.starts().map((s) => s.workflow)).toEqual(["build"]);
  });

  test("A letter not offered", async () => {
    waiting();
    h!.store.setDraftState({ change: CHANGE, issue: ISSUE, offered: ["c"] });
    await comment(NATE, "d");
    expect(h!.store.pick(ISSUE)).toBeNull();
    expect(specStarts()).toHaveLength(1);
  });

  test("A pick with changes", async () => {
    waiting();
    await comment(NATE, "C, but with the video playing");
    expect(h!.store.pick(ISSUE)).toBeNull();
    expect(specStarts()).toHaveLength(1);
  });
});

describe("design-feedback: A pick holds until it is replaced, revised or built", () => {
  test("A revision after a pick", async () => {
    waiting();
    await comment(NATE, "c");
    await comment(ALEX, "actually, bigger cards on C");
    await finishRevision();
    expect(h!.store.pick(ISSUE)).toBeNull();
    publishPages();
    await h!.watcher.poll();
    expect(bodies().at(-1)).toContain("Reply with c to use this design");
  });

  test("A second pick", async () => {
    waiting();
    await comment(NATE, "a");
    await comment(NATE, "c");
    expect(h!.store.pick(ISSUE)?.letter).toBe("c");
  });
});

describe("design-feedback: The build starts from the picked design", () => {
  test("The build knows the pick", async () => {
    waiting();
    await comment(NATE, "c");
    await comment(NATE, "/approve");
    const build = h!.starts().find((s) => s.workflow === "build")!;
    expect(build.intent.args.inputs.picked_design).toBe("c");
  });

  test("Revised after G2, then picked", async () => {
    waiting({ state: "needs-design", approved: true });
    await comment(NATE, "bigger hint");
    await finishRevision("REV1", revision({ files: Object.keys(DRAFT_FILES).sort() }), [modified("sketches/c.html", SKETCH("C bigger"))]);
    const revised = h!.github.heads.get(BRANCH)!;
    publishPages({ "sketches/a.html": SKETCH("A"), "sketches/b.html": SKETCH("B"), "sketches/c.html": SKETCH("C bigger") });
    await h!.watcher.poll();
    await comment(NATE, "c");
    const build = h!.starts().find((s) => s.workflow === "build")!;
    expect(build.intent.target.sha).toBe(revised);
    expect(build.intent.args.inputs.picked_design).toBe("c");
  });

  test("Catch-up after a pick's build failed to start", async () => {
    waiting({ state: "needs-design", approved: true, runIds: ["BUILD1", "BUILD2"] });
    h!.fabro.fail("create", 500);
    await comment(NATE, "c");
    expect(h!.github.labelsOf(ISSUE)).toContain("state:building");
    const head = h!.store.pick(ISSUE)!.head;
    h!.fabro.recover("create");
    h!.store.clearBuild(ISSUE);
    await h!.bridge.catchUp();
    const build = h!.starts().at(-1)!;
    expect(build.workflow).toBe("build");
    expect(build.intent.target.sha).toBe(head);
    expect(build.intent.args.inputs.picked_design).toBe("c");
  });
});

describe("issue-intake and the other modified requirements", () => {
  test("Build run with a picked design", async () => {
    waiting({ state: "needs-design", approved: true });
    await comment(NATE, "c");
    expect(h!.starts()[0].intent.args.inputs).toMatchObject({ change_name: CHANGE, picked_design: "c", issue_number: String(ISSUE) });
  });

  test("A pick after G2 starts the build", async () => {
    waiting({ state: "needs-design", approved: true });
    await comment(ALEX, "c");
    expect(h!.starts().map((s) => s.workflow)).toEqual(["build"]);
  });

  test("Build starts after a pick", async () => {
    waiting({ state: "needs-design", approved: true });
    await comment(NATE, "c");
    await comment(NATE, "a");
    expect(h!.starts().filter((s) => s.workflow === "build")).toHaveLength(1);
  });

  test("A revision result from a spec run that wasn't one", async () => {
    expect(checkSpecResult(revision())?.kind).toBe("revision");
    h = harness({ runIds: ["SPEC2"] });
    h.github.addIssue(ISSUE, NATE, { labels: ["state:spec-review"] });
    h.store.addRun({ runId: "SPEC2", issue: ISSUE, workflow: "spec", targetSha: HEAD_SHA });
    h.fabro.setRun("SPEC2", { kind: "succeeded", reason: "completed" }, { artifacts: [resultArtifact(revision(), { stage: "finish@1" })] });
    await h.watcher.poll();
    expect(h.github.heads.has(BRANCH)).toBe(false);
    expect(bodies().at(-1)).toContain("gave no result it could use");
  });

  test("Design already picked", async () => {
    waiting();
    await comment(NATE, "c");
    await comment(NATE, "/approve");
    expect(h!.github.labelsOf(ISSUE)).toContain("state:building");
    expect(bodies().some((b) => b.includes(REPLIES.buildingPicked("c")))).toBe(true);
    const build = h!.starts().find((s) => s.workflow === "build")!;
    expect(build.intent.target.sha).toBe(h!.store.approval(ISSUE)!.g2Sha);
  });

  test("A pick moves the issue to building", () => {
    expect(moveAllowed("needs-design", "building", "pick")).toBe(true);
    expect(moveAllowed("spec-review", "building", "pick")).toBe(false);
  });

  test("A run asks to leave needs-design", () => {
    expect(moveAllowed("needs-design", "building", "run")).toBe(false);
  });
});

describe("design-feedback: Nate can retry a revision", () => {
  test("Retry after a failed revision", async () => {
    waiting();
    await comment(NATE, "i like C, but play the video");
    h!.fabro.setRun("REV1", { kind: "failed", reason: "workflow_error" });
    await h!.watcher.poll();
    expect(await h!.bridge.retryRevision(ISSUE)).toBeNull();
    expect(specStarts()).toHaveLength(2);
    expect(JSON.parse(inputs(1).feedback as string)).toEqual([{ author: "natea", body: "i like C, but play the video" }]);
  });

  test("Nothing to retry", async () => {
    waiting();
    expect(await h!.bridge.retryRevision(ISSUE)).toContain("no revision run");
    await comment(NATE, "play the video");
    expect(await h!.bridge.retryRevision(ISSUE)).toContain("run going");
  });
});


/** The paths and texts the revision's commit wrote, relative to the change folder; removals have no text. */
function written(): Record<string, string | null> {
  const tree = h!.github.git.trees.at(-1) as { tree: { path: string; sha?: null; content?: string }[] };
  return Object.fromEntries(tree.tree.map((e) => [e.path.slice(FOLDER.length + 1), e.sha === null ? null : (e.content ?? "")]));
}

/** The draft as round 1 left it: only c offered, and round 1 kept beside it. */
function afterRound1() {
  delete h!.github.files[`${FOLDER}/sketches/a.html`];
  delete h!.github.files[`${FOLDER}/sketches/b.html`];
  for (const l of ["a", "b", "c"]) h!.github.files[`${FOLDER}/sketches/round-1-${l}.html`] = SKETCH(l.toUpperCase());
  h!.github.files[`${FOLDER}/sketches/round-1-feedback.md`] = "# Round 1\n";
  h!.store.setDraftState({ change: CHANGE, issue: ISSUE, offered: ["c"] });
}

describe("design-feedback: A revision keeps the round it replaces", () => {
  test("The first round kept", async () => {
    waiting();
    await comment(NATE, "i like C, but play the video", 6100);
    await finishRevision();
    const files = written();
    expect(files["sketches/round-1-a.html"]).toBe(SKETCH("A"));
    expect(files["sketches/round-1-b.html"]).toBe(SKETCH("B"));
    expect(files["sketches/round-1-c.html"]).toBe(SKETCH("C"));
    expect(files["sketches/round-1-options.json"]).toBe(DRAFT_FILES["sketches/options.json"]);
    expect(files["sketches/round-1-feedback.md"]).toContain(commentUrl(ISSUE, 6100));
    expect(files["sketches/round-1-feedback.md"]).toContain("> i like C, but play the video");
  });

  test("A revision of the proposal only", async () => {
    waiting();
    await comment(NATE, "say why");
    await finishRevision("REV1", revision({ files: Object.keys(DRAFT_FILES).sort() }), [modified("proposal.md", DRAFT_FILES["proposal.md"] + "Because.\n")]);
    expect(Object.keys(written())).toEqual(["proposal.md"]);
  });

  test("A round without options", async () => {
    waiting();
    delete h!.github.files[`${FOLDER}/sketches/options.json`];
    await comment(NATE, "i like C, but play the video");
    const files = Object.keys(DRAFT_FILES).filter((f) => !["sketches/a.html", "sketches/b.html", "sketches/options.json"].includes(f)).sort();
    await finishRevision("REV1", revision({ files }), NARROWED.filter((f) => !f.new_file.name.endsWith("options.json")));
    const kept = Object.keys(written()).filter((p) => p.includes("round-"));
    expect(kept.sort()).toEqual(["sketches/round-1-a.html", "sketches/round-1-b.html", "sketches/round-1-c.html", "sketches/round-1-feedback.md"]);
  });
});

describe("design-feedback: A kept round records the feedback that ended it", () => {
  test("The feedback kept", async () => {
    waiting();
    await comment(NATE, "i like C, but instead of the photo\n# play the video", 6100);
    await finishRevision();
    const feedback = written()["sketches/round-1-feedback.md"]!;
    expect(feedback).toStartWith("# Round 1\n");
    expect(feedback).toContain(`## [natea's comment](${commentUrl(ISSUE, 6100)})`);
    expect(feedback).toContain("> i like C, but instead of the photo\n> # play the video");
  });
});

describe("design-feedback: Kept rounds are numbered in order", () => {
  test("A second round", async () => {
    waiting();
    afterRound1();
    await comment(NATE, "bigger photo");
    const files = Object.keys(h!.github.files).filter((f) => f.startsWith(`${FOLDER}/`)).map((f) => f.slice(FOLDER.length + 1)).sort();
    await finishRevision("REV1", revision({ files }), [modified("sketches/c.html", SKETCH("C bigger"))]);
    expect(Object.keys(written()).sort()).toEqual(
      ["sketches/c.html", "sketches/round-2-c.html", "sketches/round-2-feedback.md", "sketches/round-2-options.json"],
    );
  });
});

describe("design-feedback: Kept rounds are left as they are", () => {
  test("A run that deletes a kept round", async () => {
    waiting();
    afterRound1();
    await comment(NATE, "bigger photo");
    const files = Object.keys(h!.github.files).filter((f) => f.startsWith(`${FOLDER}/`) && !f.endsWith("round-1-a.html")).map((f) => f.slice(FOLDER.length + 1));
    await finishRevision("REV1", revision({ files }), [deleted("sketches/round-1-a.html"), modified("sketches/c.html", SKETCH("C bigger"))]);
    const tree = written();
    expect("sketches/round-1-a.html" in tree).toBe(false);
    expect(tree["sketches/c.html"]).toBe(SKETCH("C bigger"));
    expect(h!.github.heads.get(BRANCH)).not.toBe("draft1");
  });

  test("A kept round isn't offered", async () => {
    waiting();
    afterRound1();
    await comment(NATE, "bigger photo");
    const files = Object.keys(h!.github.files).filter((f) => f.startsWith(`${FOLDER}/`)).map((f) => f.slice(FOLDER.length + 1));
    await finishRevision("REV1", revision({ files }), [modified("sketches/c.html", SKETCH("C bigger"))]);
    publishPages({ "sketches/c.html": SKETCH("C bigger") });
    await h!.watcher.poll();
    expect(bodies().at(-1)).toContain("Reply with c to use this design");
    expect(bodies().at(-1)).not.toContain("round-");
    expect(await h!.bridge.feedback.offered(CHANGE)).toEqual(["c"]);
  });
});

describe("design-feedback: The round's comment points to its kept sketches", () => {
  /** Issue 26's draft comment as the bridge posts it, offering a, b and c. */
  function draftComment() {
    const files = Object.keys(DRAFT_FILES);
    const body = `The swipe deck.\n\n${draftLine({ kind: "draft", change: CHANGE, labels: ["needs-design"], message: "", reviewed: "passed", files }, "run", sketchOptions(DRAFT_FILES["sketches/options.json"]))}`;
    h!.github.issues.get(ISSUE)!.comments[0].body = body;
    return body;
  }
  const draftBody = () => h!.github.commentsOf(ISSUE).find((c) => c.id === DRAFT_COMMENT)!.body;
  const revisionComment = () => h!.github.commentsOf(ISSUE).at(-1)!;

  test("Issue 26's draft comment edited", async () => {
    waiting();
    draftComment();
    await comment(NATE, "i like C, but play the video");
    await finishRevision();
    publishPages();
    await h!.watcher.poll();
    const body = draftBody();
    for (const l of ["a", "b", "c"]) {
      expect(body).toContain(`${PAGES}/sketches/round-1-${l}.html`);
      expect(body).toContain(`${PAGES}/sketches/round-1-${l}.png"`);
    }
    expect(body).not.toContain(`${PAGES}/sketches/a.html`);
    expect(body).toContain(roundLine(1, commentUrl(ISSUE, revisionComment().id)));
    expect(body).not.toContain("Which design should we use?");
    expect(h!.store.roundEdits()).toEqual([]);
  });

  test("No comment recorded", async () => {
    waiting({ legacy: true });
    const before = draftComment();
    await comment(NATE, "i like C, but play the video");
    await finishRevision();
    publishPages();
    await h!.watcher.poll();
    expect(Object.keys(written())).toContain("sketches/round-1-a.html");
    expect(revisionComment().body).toContain("Option C now plays");
    expect(draftBody()).toBe(before);
    expect(h!.github.commentEdits.edits).toEqual([]);
  });
});

describe("design-feedback: The revision's comment waits for the kept round's thumbnails", () => {
  test("Round thumbnails not yet published", async () => {
    waiting();
    await comment(NATE, "i like C, but play the video");
    await finishRevision();
    publishPages();
    h!.pages.missing.add(`${PAGES}/sketches/round-1-a.png`);
    await h!.watcher.poll();
    expect(h!.store.hasWaitingDraft(ISSUE)).toBe(true);
    h!.pages.missing.clear();
    await h!.watcher.poll();
    expect(h!.store.hasWaitingDraft(ISSUE)).toBe(false);
    expect(bodies().at(-1)).toContain("Option C now plays");
  });
});

describe("design-feedback: A refused edit is tried again", () => {
  test("The edit refused, then accepted", async () => {
    waiting();
    await comment(NATE, "i like C, but play the video");
    await finishRevision();
    publishPages();
    h!.github.commentEdits.failEdit = 500;
    await h!.watcher.poll();
    const posted = bodies().length;
    expect(h!.store.roundEdits()).toHaveLength(1);
    await h!.watcher.poll();
    expect(bodies()).toHaveLength(posted);
    h!.github.commentEdits.failEdit = 0;
    await h!.watcher.poll();
    expect(bodies()).toHaveLength(posted);
    expect(h!.github.commentEdits.edits.map((e) => e.id)).toEqual([DRAFT_COMMENT]);
    expect(h!.store.roundEdits()).toEqual([]);
  });

  test("An edit refused for a day", async () => {
    waiting();
    await comment(NATE, "i like C, but play the video");
    await finishRevision();
    publishPages();
    h!.github.commentEdits.failEdit = 500;
    await h!.watcher.poll();
    h!.pages.clockMs = DRAFT_GIVE_UP_MS;
    await h!.watcher.poll();
    expect(h!.store.roundEdits()).toEqual([]);
    expect(h!.logs).toContainEqual(expect.stringContaining("giving up on editing round 1"));
    expect(h!.github.commentEdits.edits).toEqual([]);
  });
});
