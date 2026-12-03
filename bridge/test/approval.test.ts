import { afterEach, describe, expect, test } from "bun:test";
import { g2Subject, isApproveCommand, REPLIES } from "../src/approval";
import { MARKER } from "../src/issue";
import { HEAD_SHA, harness } from "./kit/harness";
import { NATE, payloads, ALEX, type User } from "./kit/payloads";

let h: ReturnType<typeof harness> | undefined;
afterEach(() => {
  h?.stop();
  h = undefined;
});

const CHANGE = "export-venues-csv";
const BRANCH = `change/${CHANGE}`;

/** Issue 14 in spec-review, with its spec run's draft published on `change/export-venues-csv`. */
function published(opts: { labels?: string[]; sketches?: boolean } = {}) {
  h = harness();
  h.github.addIssue(14, ALEX, { labels: ["type:feature", "state:spec-review", ...(opts.labels ?? [])] });
  h.store.addRun({ runId: "SPEC1", issue: 14, workflow: "spec", targetSha: HEAD_SHA });
  h.store.finishRun("SPEC1");
  h.store.setChange("SPEC1", CHANGE);
  h.github.heads.set(BRANCH, h.github.commit("draft1", HEAD_SHA, { message: `Draft proposal ${CHANGE}` }));
  if (opts.sketches) h.github.files[`openspec/changes/${CHANGE}/sketches/a.html`] = "<html>";
  return h;
}

const approve = (from: User = NATE, body = "/approve", commentId = 7001) =>
  h!.send("issue_comment", payloads.commentCreated(14, from, body, { commentId, labels: ["state:spec-review"] }));

const bodies = (issue = 14) => h!.github.commentsOf(issue).map((c) => c.body);

describe("proposal-confirmation: Nate confirms a proposal with /approve", () => {
  test("Nate approves", async () => {
    published();
    await approve();
    const head = h!.github.heads.get(BRANCH)!;
    expect(h!.github.graph.get(head)?.message.split("\n")[0]).toBe(g2Subject(CHANGE));
    expect(h!.store.approval(14)).toMatchObject({ change: CHANGE, commentId: 7001, g2Sha: head });
  });

  test("Text after the command", async () => {
    published();
    await approve(NATE, "/Approve  \nLooks good, go ahead");
    expect(h!.store.approval(14)?.change).toBe(CHANGE);
  });

  test("Someone else approves", async () => {
    published();
    await approve(ALEX);
    expect(h!.store.approval(14)).toBeNull();
    expect(h!.github.heads.get(BRANCH)).toBe("draft1");
    expect(bodies()).toEqual([]);
  });

  test("A different account under the owner's login", async () => {
    published();
    h!.store.pinIntakeAccount("natea", NATE.id);
    await approve({ login: "NateA", id: 9999 });
    expect(h!.store.approval(14)).toBeNull();
    expect(bodies()).toEqual([]);
  });

  test("The bridge's own comment", async () => {
    published();
    await approve(NATE, `/approve\nThe agent's message\n\n${MARKER}`);
    expect(isApproveCommand(`/approve\n${MARKER}`)).toBe(false);
    expect(h!.store.approval(14)).toBeNull();
    expect(bodies()).toEqual([]);
  });

  test("Not the first line", async () => {
    published();
    await approve(NATE, "I'd /approve this once Alex agrees");
    expect(h!.store.approval(14)).toBeNull();
    // not G2, and no build: on a waiting draft it is feedback, which starts a revision (design-feedback)
    expect(h!.starts().map((s) => s.workflow)).not.toContain("build");
    expect(bodies().some((b) => b.includes("confirmed"))).toBe(false);
  });

  test("The same delivery twice", async () => {
    published();
    await approve(NATE, "/approve", 7001);
    await approve(NATE, "/approve", 7001);
    expect(h!.github.git.commits).toHaveLength(1);
    expect(bodies().filter((b) => b.includes(REPLIES.building))).toHaveLength(1);
  });
});

describe("proposal-confirmation: G2 needs a published draft and a quiet issue", () => {
  test("Not in spec-review", async () => {
    h = harness();
    h.github.addIssue(14, ALEX, { labels: ["state:needs-info"] });
    await approve();
    expect(h.store.approval(14)).toBeNull();
    expect(h.starts()).toEqual([]);
    expect(bodies()).toEqual([expect.stringContaining(REPLIES.notWaiting)]);
  });

  test("No draft published", async () => {
    h = harness();
    h.github.addIssue(14, ALEX, { labels: ["state:spec-review"] });
    h.store.addRun({ runId: "SPEC1", issue: 14, workflow: "spec", targetSha: HEAD_SHA });
    h.store.finishRun("SPEC1");
    await approve();
    expect(h.store.approval(14)).toBeNull();
    expect(bodies()).toEqual([expect.stringContaining(REPLIES.noDraft)]);
  });

  test("A run going", async () => {
    published();
    h!.store.addRun({ runId: "CLAR1", issue: 14, workflow: "clarify" });
    await approve();
    expect(h!.store.approval(14)).toBeNull();
    expect(h!.github.heads.get(BRANCH)).toBe("draft1");
    expect(bodies()).toEqual([expect.stringContaining(REPLIES.runGoing)]);
  });

  test("Draft branch gone", async () => {
    published();
    h!.github.heads.delete(BRANCH);
    await approve();
    expect(h!.store.approval(14)).toBeNull();
    expect(bodies()).toEqual([expect.stringContaining("missing")]);
  });
});

describe("proposal-confirmation: G2 is recorded on the draft branch", () => {
  test("G2 commit added", async () => {
    published();
    await approve();
    const head = h!.github.heads.get(BRANCH)!;
    const commit = h!.github.graph.get(head)!;
    expect(commit.parents).toEqual(["draft1"]);
    expect(commit.tree).toBe("tree-of-draft1"); // empty: the draft's own tree
    expect(commit.message).toContain("issues/14#issuecomment-7001");
    expect(h!.github.callsTo("PATCH", /\/git\/refs\/heads\//).map((c) => c.body)).toEqual([{ sha: head, force: false }]);
  });

  test("Nate already pushed the commit by hand", async () => {
    published();
    h!.github.heads.set(BRANCH, h!.github.commit("byhand", "draft1", { message: `${g2Subject(CHANGE)}\n` }));
    await approve();
    expect(h!.github.git.commits).toEqual([]);
    expect(h!.github.callsTo("PATCH", /\/git\/refs\/heads\//)).toEqual([]);
    expect(h!.store.approval(14)?.g2Sha).toBe("byhand");
  });

  test("The branch moved during G2", async () => {
    published();
    // Nate pushes a revision just as the bridge adds its commit on the old head
    h!.github.route("GET /repos/natea/newenglandmusic/compare/(.+)", () => {
      h!.github.heads.set(BRANCH, h!.github.commit("revision", "draft1"));
      return { status: "ahead", ahead_by: 1, behind_by: 0, total_commits: 1, commits: [] };
    });
    await approve();
    expect(h!.github.heads.get(BRANCH)).toBe("revision");
    expect(h!.store.approval(14)).toBeNull();
    expect(bodies()).toEqual([expect.stringContaining(REPLIES.changed)]);
  });

  test("Approving again after a failed G2", async () => {
    published();
    // the G2 commit landed, but recording it failed before the store had it
    const first = h!.github.commit("g2-earlier", "draft1", { message: g2Subject(CHANGE) });
    h!.github.heads.set(BRANCH, first);
    await approve(NATE, "/approve", 7002);
    expect(h!.github.git.commits).toEqual([]);
    expect(h!.store.approval(14)).toMatchObject({ g2Sha: "g2-earlier", commentId: 7002 });
  });

  test("Recording fails", async () => {
    published();
    h!.github.git.fail.commit = 500;
    await approve();
    expect(h!.store.approval(14)).toBeNull();
    expect(h!.github.heads.get(BRANCH)).toBe("draft1");
    expect(bodies()).toEqual([expect.stringContaining(REPLIES.failed)]);
  });
});

describe("proposal-confirmation: G2 moves the issue on", () => {
  test("No screens needed", async () => {
    published();
    await approve();
    expect(h!.github.labelsOf(14)).toEqual(["type:feature", "state:building"]);
    expect(bodies()).toContainEqual(expect.stringContaining(REPLIES.building));
  });

  test("Screens needed", async () => {
    published({ labels: ["needs-design"] });
    await approve();
    expect(h!.github.labelsOf(14)).toContain("state:needs-design");
    expect(h!.store.approval(14)?.change).toBe(CHANGE);
    expect(bodies()).toContainEqual(expect.stringContaining(REPLIES.needsDesign));
    expect(h!.starts()).toEqual([]);
  });

  test("Sketches without the label", async () => {
    published({ sketches: true });
    await approve();
    expect(h!.github.labelsOf(14)).toContain("state:needs-design");
    expect(h!.starts()).toEqual([]);
  });
});

describe("issue-intake: Only intake users start runs", () => {
  test("An intake user can't start a build", async () => {
    published();
    await approve(ALEX);
    expect(h!.starts()).toEqual([]);
    expect(h!.github.labelsOf(14)).toContain("state:spec-review");
  });
});
