import { afterEach, describe, expect, test } from "bun:test";
import { hasMarker } from "../src/issue";
import { GitHub } from "../src/github";
import { ensureLabels, ISSUE_LABELS, moveState, STATE_LABELS } from "../src/labels";
import { fakeGitHub, harness } from "./kit/harness";
import { payloads, ALEX } from "./kit/payloads";

let gh: ReturnType<typeof fakeGitHub> | undefined;
let h: ReturnType<typeof harness> | undefined;
afterEach(() => {
  gh?.stop();
  h?.stop();
  gh = h = undefined;
});

function repo() {
  gh = fakeGitHub();
  return { gh, github: new GitHub("test-token", gh.url) };
}

describe("label-protocol: Issue labels", () => {
  test("Missing issue labels", async () => {
    const { gh, github } = repo();
    for (const l of ISSUE_LABELS) if (l.name !== "clarity:3" && l.name !== "size:XL") gh.labels.push({ name: l.name });
    for (const l of STATE_LABELS) gh.labels.push({ name: l.name });
    const before = gh.labels.length;
    expect(await ensureLabels(github)).toEqual(["clarity:3", "size:XL"]);
    expect(gh.labels.length).toBe(before + 2);
    expect(gh.callsTo("POST", /\/labels$/)).toHaveLength(2);
  });
});

describe("label-protocol: State labels", () => {
  test("Missing state labels", async () => {
    const { gh, github } = repo();
    for (const l of ISSUE_LABELS) gh.labels.push({ name: l.name });
    const created = await ensureLabels(github);
    expect(created).toEqual(STATE_LABELS.map((l) => l.name));
    expect(created).toHaveLength(10);
  });

  test("The new labels on an existing repository", async () => {
    const { gh, github } = repo();
    for (const l of ISSUE_LABELS) gh.labels.push({ name: l.name });
    const before = STATE_LABELS.filter((l) => !["state:awaiting-merge", "state:deployed"].includes(l.name));
    for (const l of before) gh.labels.push({ name: l.name });
    expect(before).toHaveLength(8);
    expect(await ensureLabels(github)).toEqual(["state:awaiting-merge", "state:deployed"]);
  });
});

describe("label-protocol: Labels are created with plain descriptions", () => {
  test("More labels than one page", async () => {
    const { gh, github } = repo();
    // 40 existing labels: 35 of the set (all but the last five state labels) plus 5 of the repo's own
    const wanted = [...ISSUE_LABELS, ...STATE_LABELS];
    for (const l of wanted.slice(0, 35)) gh.labels.push({ name: l.name });
    for (let i = 0; i < 5; i++) gh.labels.push({ name: `own-${i}` });
    // Pages of 30 would hide some; the client asks for 100 per page and follows pages until short
    const created = await ensureLabels(github);
    expect(created).toEqual(wanted.slice(35).map((l) => l.name));
  });

  test("follows pages past the first 100 labels", async () => {
    const { gh, github } = repo();
    for (let i = 0; i < 120; i++) gh.labels.push({ name: `own-${i}` });
    const wanted = [...ISSUE_LABELS, ...STATE_LABELS];
    expect(wanted).toHaveLength(42);
    for (const l of wanted.slice(0, 35)) gh.labels.push({ name: l.name }); // these sit on page 2
    expect(await ensureLabels(github)).toEqual(wanted.slice(35).map((l) => l.name));
    expect(gh.callsTo("GET", /\/labels$/).length).toBe(2);
  });

  test("every label has a description that names no person", () => {
    for (const l of [...ISSUE_LABELS, ...STATE_LABELS]) {
      expect(l.description.length).toBeGreaterThan(5);
      expect(l.description).not.toMatch(/\b(Nate|Alex|Sam|Casey)\b/);
    }
  });
});

describe("label-protocol: An issue has at most one state", () => {
  test("Moving from triage to needs-info", async () => {
    const { gh, github } = repo();
    gh.addIssue(42, ALEX, { labels: ["type:feature", "state:triage"] });
    expect(await moveState(github, 42, "needs-info")).toBe(true);
    expect(gh.labelsOf(42)).toEqual(["type:feature", "state:needs-info"]);
  });
});

describe("label-protocol: Moves this change allows", () => {
  test("Clarify finishes the questions", async () => {
    const { gh, github } = repo();
    gh.addIssue(42, ALEX, { labels: ["state:needs-info"] });
    expect(await moveState(github, 42, "spec-review")).toBe(true);
    expect(gh.labelsOf(42)).toEqual(["state:spec-review"]);
  });

  test("A gated step is not allowed yet", async () => {
    const { gh, github } = repo();
    gh.addIssue(42, ALEX, { labels: ["state:spec-review"] });
    expect(await moveState(github, 42, "building")).toBe(false);
    expect(await moveState(github, 42, "needs-design")).toBe(false);
    expect(gh.labelsOf(42)).toEqual(["state:spec-review"]);
  });

  test("A spec run sends the issue back", async () => {
    const { gh, github } = repo();
    gh.addIssue(42, ALEX, { labels: ["state:spec-review"] });
    expect(await moveState(github, 42, "needs-info")).toBe(true);
    expect(gh.labelsOf(42)).toEqual(["state:needs-info"]);
  });

  test("G2 moves the issue to building", async () => {
    const { gh, github } = repo();
    gh.addIssue(14, ALEX, { labels: ["type:feature", "state:spec-review"] });
    expect(await moveState(github, 14, "building", "g2")).toBe(true);
    expect(gh.labelsOf(14)).toEqual(["type:feature", "state:building"]);
  });

  test("G2 moves the issue to needs-design", async () => {
    const { gh, github } = repo();
    gh.addIssue(11, ALEX, { labels: ["needs-design", "state:spec-review"] });
    expect(await moveState(github, 11, "needs-design", "g2")).toBe(true);
    expect(gh.labelsOf(11)).toEqual(["needs-design", "state:needs-design"]);
  });

  test("G2 makes no other move, and leaves the reply to its caller", async () => {
    const { gh, github } = repo();
    gh.addIssue(42, ALEX, { labels: ["state:needs-info"] });
    expect(await moveState(github, 42, "building", "g2")).toBe(false);
    expect(gh.labelsOf(42)).toEqual(["state:needs-info"]);
    expect(gh.commentsOf(42)).toEqual([]);
  });

  test("A build run asks for the next state", async () => {
    const { gh, github } = repo();
    gh.addIssue(14, ALEX, { labels: ["state:building"] });
    expect(await moveState(github, 14, "preview-ready")).toBe(false);
    expect(gh.labelsOf(14)).toEqual(["state:building"]);
  });
});

describe("label-protocol: A refused move is reported and changes nothing", () => {
  test("Refused move", async () => {
    const { gh, github } = repo();
    gh.addIssue(42, ALEX, { labels: ["state:triage"] });
    expect(await moveState(github, 42, "building")).toBe(false);
    expect(gh.labelsOf(42)).toEqual(["state:triage"]);
    const [comment] = gh.commentsOf(42);
    expect(comment.body).toContain("needs Nate");
    expect(comment.body).not.toMatch(/state:|triage|building/);
    expect(hasMarker(comment.body)).toBe(true);
  });
});

describe("label-protocol: The bridge reads the state from the labels", () => {
  test("State changed by hand", async () => {
    h = harness();
    // the bridge last saw needs-info, but Nate has since parked the issue by hand
    h.github.addIssue(42, ALEX, { labels: ["state:parked"] });
    await h.send("issue_comment", payloads.commentCreated(42, ALEX, "any news?", { labels: ["state:needs-info"] }));
    expect(h.starts()).toEqual([]);
  });
});
