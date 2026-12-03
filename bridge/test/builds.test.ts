import { afterEach, describe, expect, test } from "bun:test";
import { g2Subject, REPLIES } from "../src/approval";
import { HEAD_SHA, harness, workflowFolder } from "./kit/harness";
import { NATE, payloads, ALEX } from "./kit/payloads";

let h: ReturnType<typeof harness> | undefined;
afterEach(() => {
  h?.stop();
  h = undefined;
});

const CHANGE = "export-venues-csv";
const BRANCH = `change/${CHANGE}`;

/**
 * Issue 14 with its draft published on `change/export-venues-csv`, in `state`, and the fork's
 * `build` workflow unless left out. With `g2`, the G2 commit is on the branch and recorded.
 */
function setup(opts: { state?: string; g2?: boolean; buildWorkflow?: boolean; comments?: { user: typeof NATE; body: string }[]; workflowRef?: string; fabroFails?: string } = {}) {
  h?.stop();
  h = harness({ workflowRef: opts.workflowRef, fabroFails: opts.fabroFails });
  if (opts.buildWorkflow !== false) Object.assign(h.github.files, workflowFolder("build"));
  const issue = h.github.addIssue(14, ALEX, { labels: ["type:feature", `state:${opts.state ?? "spec-review"}`], comments: opts.comments });
  h.store.addRun({ runId: "SPEC1", issue: 14, workflow: "spec", targetSha: HEAD_SHA });
  h.store.finishRun("SPEC1");
  h.store.setChange("SPEC1", CHANGE);
  h.github.heads.set(BRANCH, h.github.commit("draft1", HEAD_SHA, { message: `Draft proposal ${CHANGE}` }));
  if (opts.g2) {
    h.github.heads.set(BRANCH, h.github.commit("g2sha", "draft1", { message: g2Subject(CHANGE) }));
    h.store.recordApproval({ issue: 14, change: CHANGE, commentId: 7001, g2Sha: "g2sha" });
  }
  return { h, issue };
}

const approve = (delivery?: string) =>
  h!.send("issue_comment", payloads.commentCreated(14, NATE, "/approve", { commentId: 7001, labels: ["state:spec-review"] }), { delivery });
const bodies = () => h!.github.commentsOf(14).map((c) => c.body);
const buildStarts = () => h!.starts().filter((s) => s.workflow === "build");

describe("issue-intake: Runs carry the issue and target the fork", () => {
  test("Build run for issue 14", async () => {
    setup();
    await approve();
    const g2 = h!.github.heads.get(BRANCH)!;
    const [start] = buildStarts();
    expect(start.intent.target).toEqual({ kind: "git", repo: "natea/newenglandmusic", branch: BRANCH, sha: g2 });
    expect(start.version?.entrypoint).toBe(".fabro/workflows/build/workflow.fabro");
    expect(Object.keys(start.intent.args.inputs).sort()).toEqual(
      ["change_name", "issue_author", "issue_body", "issue_number", "issue_thread", "issue_title"].sort(),
    );
    expect(start.intent.args.inputs.change_name).toBe(CHANGE);
    expect(start.intent.args.labels).toEqual({ issue: "14" });
    expect(h!.store.run(h!.fabro.created[0].id)?.targetSha).toBe(g2);
  });

  test("Build run with a test branch", async () => {
    setup({ workflowRef: "change/add-build-workflow" });
    h!.github.heads.set("change/add-build-workflow", h!.github.commit("wfsha", HEAD_SHA));
    await approve();
    const [start] = buildStarts();
    expect(h!.github.refsRead).toContain("wfsha"); // the workflow came from the test branch
    expect(start.intent.target.branch).toBe(BRANCH);
    expect(start.intent.target.sha).toBe(h!.github.heads.get(BRANCH)!);
  });
});

describe("change-builds: G2 starts one build run", () => {
  test("Build starts after G2", async () => {
    setup();
    await approve();
    expect(buildStarts()).toHaveLength(1);
    expect(h!.fabro.started).toEqual([h!.fabro.created[0].id]);
    expect(bodies()).toContainEqual(expect.stringContaining("The agent is building the change (build)."));
    expect(h!.store.hasBuildAttempt(14)).toBe(true);
  });

  test("The start fails", async () => {
    setup({ buildWorkflow: false });
    await approve();
    expect(h!.fabro.created).toEqual([]);
    expect(bodies().at(-1)).toContain("couldn't start");
    expect(h!.github.labelsOf(14)).toContain("state:building");
    expect(h!.store.hasBuildAttempt(14)).toBe(true);
  });
});

describe("run-status: A run that could not start is reported", () => {
  test("A build that could not start", async () => {
    setup({ fabroFails: "Fabro is unavailable" });
    await approve("delivery-1");
    await approve("delivery-1");
    await approve("delivery-2");
    expect(h!.fabro.callsTo("POST", "/api/v1/runs")).toHaveLength(1);
    expect(bodies().filter((b) => b.includes("couldn't start"))).toHaveLength(1);
    expect(h!.github.labelsOf(14)).toContain("state:building");
  });
});

describe("change-builds: Nate can retry a build run", () => {
  test("Retry after a failed run", async () => {
    setup({ state: "building", g2: true });
    h!.store.claimBuild(14);
    h!.store.addRun({ runId: "BUILD0", issue: 14, workflow: "build", targetSha: "g2sha" });
    h!.store.finishRun("BUILD0");
    expect(await h!.bridge.retryBuild(14)).toBeNull();
    const [start] = buildStarts();
    expect(start.intent.target).toMatchObject({ branch: BRANCH, sha: "g2sha" });
  });

  test("Retry after Nate fixed the branch", async () => {
    setup({ state: "building", g2: true });
    h!.store.claimBuild(14);
    h!.github.heads.set(BRANCH, h!.github.commit("fix1", "g2sha", { message: "Clarify task 2" }));
    expect(await h!.bridge.retryBuild(14)).toBeNull();
    expect(buildStarts()[0].intent.target.sha).toBe("fix1");
  });

  test("Work published but no pull request", async () => {
    setup({ state: "building", g2: true });
    h!.store.addRun({ runId: "BUILD0", issue: 14, workflow: "build", targetSha: "g2sha" });
    h!.store.finishRun("BUILD0");
    h!.store.setBuildHead(14, "runhead");
    const reason = await h!.bridge.retryBuild(14);
    expect(reason).toContain("republish-build.ts BUILD0");
    expect(h!.fabro.created).toEqual([]);
  });

  test("Already built", async () => {
    setup({ state: "building", g2: true });
    h!.store.setBuildHead(14, "runhead");
    h!.store.setPullRequest(14, 31);
    expect(await h!.bridge.retryBuild(14)).toContain("#31");
    expect(h!.fabro.created).toEqual([]);
  });

  test("Nothing to retry", async () => {
    setup({ state: "spec-review" });
    expect(await h!.bridge.retryBuild(14)).toContain("not building");
    setup({ state: "building" });
    expect(await h!.bridge.retryBuild(14)).toContain("no G2");
    setup({ state: "building", g2: true });
    h!.github.heads.set(BRANCH, h!.github.commit("elsewhere", "draft1"));
    expect(await h!.bridge.retryBuild(14)).toContain("doesn't hold the G2 commit");
    expect(h!.fabro.created).toEqual([]);
  });
});

describe("issue-intake: catch-up for approvals and builds", () => {
  test("Approved while the bridge was down", async () => {
    setup({ comments: [{ user: NATE, body: "/approve" }] });
    await h!.bridge.catchUp();
    expect(h!.store.approval(14)?.change).toBe(CHANGE);
    expect(h!.github.labelsOf(14)).toContain("state:building");
    expect(buildStarts()).toHaveLength(1);
  });

  test("An approval on an issue waiting for information", async () => {
    h = harness();
    h.github.addIssue(14, ALEX, { labels: ["state:needs-info"], comments: [{ user: NATE, body: "/approve" }] });
    await h.bridge.catchUp();
    expect(h.starts()).toEqual([]);
    expect(bodies()).toContainEqual(expect.stringContaining(REPLIES.notWaiting));
  });

  test("An approval that stopped partway", async () => {
    const { issue } = setup({ comments: [{ user: NATE, body: "/approve" }] });
    h!.store.claimComment(issue.comments[0].id);
    await h!.bridge.catchUp();
    expect(h!.starts()).toEqual([]);
    expect(h!.logs).toContainEqual(expect.stringContaining("should approve issue 14 again"));
  });

  test("Stopped after recording G2", async () => {
    setup({ g2: true });
    await h!.bridge.catchUp();
    expect(h!.github.labelsOf(14)).toContain("state:building");
    expect(h!.github.git.commits).toEqual([]);
    expect(buildStarts()[0].intent.target.sha).toBe("g2sha");
  });

  test("Stopped before the build started", async () => {
    setup({ state: "building", g2: true });
    await h!.bridge.catchUp();
    expect(buildStarts()).toHaveLength(1);
  });

  test("Build attempt already used", async () => {
    setup({ state: "building", g2: true });
    h!.store.claimBuild(14);
    h!.store.addRun({ runId: "BUILD0", issue: 14, workflow: "build", targetSha: "g2sha" });
    h!.store.finishRun("BUILD0");
    await h!.bridge.catchUp();
    expect(h!.starts()).toEqual([]);
    expect(h!.logs).toContainEqual(expect.stringContaining("retry-build.ts 14"));
  });

  test("A build attempt with no run is logged", async () => {
    setup({ state: "building", g2: true });
    h!.store.claimBuild(14);
    await h!.bridge.catchUp();
    expect(h!.starts()).toEqual([]);
    expect(h!.logs).toContainEqual(expect.stringContaining("has a build attempt but no build run"));
  });

  test("Published with no pull request", async () => {
    setup({ state: "building", g2: true });
    h!.store.claimBuild(14);
    h!.store.addRun({ runId: "BUILD0", issue: 14, workflow: "build", targetSha: "g2sha" });
    h!.store.finishRun("BUILD0");
    h!.store.setBuildHead(14, "runhead");
    await h!.bridge.catchUp();
    expect(h!.starts()).toEqual([]);
    expect(h!.logs).toContainEqual(expect.stringContaining("republish-build.ts BUILD0"));
  });

  test("Building by hand", async () => {
    setup({ state: "building" });
    await h!.bridge.catchUp();
    expect(h!.starts()).toEqual([]);
  });
});

describe("change-delivery: The preview's comment links the pages to check (the build's result)", () => {
  test("pages named by the build", async () => {
    const { checkBuildResult } = await import("../src/builds");
    const result = checkBuildResult({
      labels: [],
      state: null,
      message: "Built.",
      outcome: "complete",
      change: "improve-band-discovery",
      preview: [
        { path: "/discover/", check: "the Start button over the thumbnail" },
        { path: "/discover/?region=boston", check: "only Boston bands in the deck" },
        { path: "https://evil.example/", check: "not a site path" },
        { path: "//evil.example/", check: "not a site path either" },
        { path: "/acts/", check: "" },
        { path: "/with space", check: "spaces aren't paths" },
      ],
    });
    expect(result?.preview).toEqual([
      { path: "/discover/", check: "the Start button over the thumbnail" },
      { path: "/discover/?region=boston", check: "only Boston bands in the deck" },
    ]);
  });

  test("no pages named", async () => {
    const { checkBuildResult } = await import("../src/builds");
    const result = checkBuildResult({ labels: [], state: null, message: "Built.", outcome: "complete", change: "x", preview: "nope" });
    expect(result).toEqual({ change: "x", message: "Built.", outcome: "complete" });
  });
});
