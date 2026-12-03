import { afterEach, describe, expect, test } from "bun:test";
import { g2Subject } from "../src/approval";
import { BUILD_REPLIES, checkBuildResult, closesIssue, inertSummary, PR_SUMMARY } from "../src/builds";
import { artifact, HEAD_SHA, harness, resultArtifact, workflowFolder } from "./kit/harness";
import { NATE, payloads, ALEX } from "./kit/payloads";

let h: ReturnType<typeof harness> | undefined;
afterEach(() => {
  h?.stop();
  h = undefined;
});

const CHANGE = "export-venues-csv";
const BRANCH = `change/${CHANGE}`;
const RUN = "BUILD1";
const RUN_BRANCH = `fabro/run/${RUN}`;

const result = (extra: Record<string, unknown> = {}) => ({ labels: [], state: null, message: "Built the export button.", outcome: "complete", change: CHANGE, ...extra });

/**
 * Issue 14 in building with its G2 at `g2sha` on the draft branch, and a succeeded build run whose
 * run branch adds `commits` on top. Call `finish()` to let the watcher handle the run.
 */
function built(opts: { commits?: { sha: string; message?: string; files?: NonNullable<Parameters<ReturnType<typeof harness>["github"]["commit"]>[2]>["files"] }[]; result?: unknown; summary?: string | null; target?: string } = {}) {
  h?.stop();
  h = harness({ runIds: [RUN] });
  h.github.addIssue(14, ALEX, { labels: ["type:feature", "state:building"] });
  h.store.addRun({ runId: "SPEC1", issue: 14, workflow: "spec", targetSha: HEAD_SHA });
  h.store.finishRun("SPEC1");
  h.store.setChange("SPEC1", CHANGE);
  h.github.commit("draft1", HEAD_SHA, { message: `Draft proposal ${CHANGE}` });
  h.github.heads.set(BRANCH, h.github.commit("g2sha", "draft1", { message: g2Subject(CHANGE) }));
  h.store.recordApproval({ issue: 14, change: CHANGE, commentId: 7001, g2Sha: "g2sha" });
  h.store.claimBuild(14);
  const target = opts.target ?? "g2sha";
  h.store.addRun({ runId: RUN, issue: 14, workflow: "build", targetSha: target });
  let at = target;
  for (const c of opts.commits ?? [{ sha: "group1", files: ["core/export.py"] }, { sha: "group2", files: ["core/admin.py"] }, { sha: "refactor", files: ["core/export.py"] }]) {
    at = h.github.commit(c.sha, at, { message: c.message ?? `Commit ${c.sha}`, files: c.files });
  }
  if (at !== target) h.github.heads.set(RUN_BRANCH, at);
  const artifacts = [resultArtifact(opts.result ?? result(), { stage: "finish@1" })];
  if (opts.summary !== null) artifacts.push(artifact(PR_SUMMARY, opts.summary ?? "Adds an Export to CSV button to the venue list."));
  h.fabro.setRun(RUN, { kind: "succeeded", reason: "completed" }, { artifacts });
  return { h, head: at };
}

const finish = () => h!.watcher.poll();
const bodies = () => h!.github.commentsOf(14).map((c) => c.body);
const notPublished = () => expect(bodies().at(-1)).toContain(BUILD_REPLIES.notPublished);

describe("change-builds: A build result is checked before use", () => {
  test("Usable result", async () => {
    expect(checkBuildResult(result())).toEqual({ change: CHANGE, message: "Built the export button.", outcome: "complete" });
    const { head } = built();
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe(head);
  });

  test("Another change", async () => {
    built({ result: result({ change: "add-venue-hours" }) });
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    expect(bodies().at(-1)).toContain("gave no result it could use");
  });

  test("A build result with a state", async () => {
    expect(checkBuildResult(result({ state: "preview-ready" }))).toBeNull();
    expect(checkBuildResult(result({ labels: ["needs-design"] }))).toBeNull();
    expect(checkBuildResult(result({ outcome: "passed" }))).toBeNull();
    built({ result: result({ state: "preview-ready" }) });
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    expect(h!.github.labelsOf(14)).toContain("state:building");
    expect(bodies().at(-1)).toContain("gave no result it could use");
  });
});

describe("run-status: The workflow result file", () => {
  test("Build result names its outcome", () => {
    expect(checkBuildResult(result({ outcome: "stopped" }))?.outcome).toBe("stopped");
  });

  test("No pull request summary", async () => {
    built({ summary: null });
    await finish();
    const [pr] = h!.github.pulls;
    expect(pr.body).toContain("Builds the change `export-venues-csv` for issue #14");
    expect(pr.body).not.toContain("Adds an Export");
  });
});

describe("change-builds: The run branch is checked before it is published", () => {
  test("No run branch", async () => {
    built({ commits: [] });
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    notPublished();
  });

  test("Nothing built", async () => {
    built({ commits: [] });
    h!.github.heads.set(RUN_BRANCH, "g2sha");
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    expect(h!.github.pulls).toEqual([]);
    notPublished();
  });
});

describe("change-builds: A build that stopped early isn't published", () => {
  test("Build stopped early", async () => {
    built({ result: result({ outcome: "stopped", message: "Group 3's tests fail on the empty venue list; I stopped there." }) });
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    expect(h!.github.pulls).toEqual([]);
    expect(bodies().at(-1)).toContain("I stopped there.");
    expect(bodies().at(-1)).toContain(BUILD_REPLIES.stopped);
    expect(h!.github.labelsOf(14)).toContain("state:building");
    expect(h!.store.hasBuildAttempt(14)).toBe(true);
  });

  test("Stopped before the first group", async () => {
    built({ commits: [], result: result({ outcome: "stopped", message: "The first group's tests can't run." }) });
    await finish();
    expect(bodies()).toHaveLength(1);
    expect(bodies()[0]).toContain("The first group's tests can't run.");
    expect(bodies()[0]).toContain(BUILD_REPLIES.stopped);
    expect(h!.github.callsTo("GET", /\/compare\//)).toEqual([]);
  });
});

describe("change-builds: A build may not touch protected files", () => {
  test("A workflow file changed", async () => {
    built({ commits: [{ sha: "group1", files: ["core/export.py", ".github/workflows/spek.yml"] }] });
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    notPublished();
    expect(bodies().at(-1)).toContain("group1");
    expect(bodies().at(-1)).toContain(".github/workflows/spek.yml");
  });

  test("A protected file changed and changed back", async () => {
    built({ commits: [{ sha: "touch", files: ["bin/publish-spek-page"] }, { sha: "undo", files: ["bin/publish-spek-page"] }] });
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    notPublished();
    expect(bodies().at(-1)).toContain("touch");
  });

  test("A rename out of a protected folder", async () => {
    built({ commits: [{ sha: "moved", files: [{ filename: "notes/workflow.toml", previous_filename: ".fabro/workflows/build/workflow.toml", status: "renamed" }] }] });
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    notPublished();
  });

  test("Too many files to list", async () => {
    built({ commits: [{ sha: "huge", files: Array.from({ length: 3000 }, (_, i) => `data/f${i}.csv`) }] });
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    notPublished();
    expect(bodies().at(-1)).toContain("too many files");
  });

  test("A pushed commit after G2 is checked too", async () => {
    // a retry targeted a head with a commit after G2 that the build itself never made
    built({ target: "pushed", commits: [{ sha: "group1", files: ["core/export.py"] }] });
    h!.github.commit("pushed", "g2sha", { message: "Tweak the workflow", files: [".fabro/workflows/build/workflow.toml"] });
    h!.github.heads.set(BRANCH, "pushed");
    h!.github.commit("group1", "pushed", { files: ["core/export.py"] });
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("pushed");
    notPublished();
    expect(bodies().at(-1)).toContain("pushed");
  });
});

describe("change-builds: Build commits close no issues", () => {
  test("A commit that would close an issue", async () => {
    for (const message of ["Add the export button\n\nFixes #3", "Closes: #3", "resolved natea/newenglandmusic#3", "fixes #3, fixes #4", "Close https://github.com/natea/newenglandmusic/issues/3"]) {
      expect(closesIssue(message)).toBe(true);
    }
    for (const message of ["Fix the export of #-less rows", "Prefix #3 stays", "Add a closed-venues filter"]) {
      expect(closesIssue(message)).toBe(false);
    }
    built({ commits: [{ sha: "group1", message: "Add the export button\n\nFixes #3", files: ["core/export.py"] }] });
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("g2sha");
    notPublished();
    expect(bodies().at(-1)).toContain("would close an issue");
  });
});

describe("change-builds: The draft branch is fast-forwarded to the build", () => {
  test("Work published", async () => {
    const { head } = built();
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe(head);
    expect(h!.github.heads.get(RUN_BRANCH)).toBe(head); // the run branch is left in place
    expect(h!.store.approval(14)?.buildHead).toBe(head);
    expect(h!.store.run(RUN)?.change).toBeNull();
  });

  test("The draft branch moved", async () => {
    built();
    h!.github.heads.set(BRANCH, h!.github.commit("byhand", "g2sha", { message: "Nate's fix" }));
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe("byhand");
    expect(h!.github.pulls).toEqual([]);
    expect(h!.store.approval(14)?.buildHead).toBeNull();
    notPublished();
  });
});

describe("change-builds: A pull request is opened for the change", () => {
  test("Build complete", async () => {
    built();
    await finish();
    const [pr] = h!.github.pulls;
    expect(pr).toMatchObject({ head: BRANCH, base: "main", title: "Issue 14", state: "open" });
    expect(pr.body).toContain("issue #14");
    expect(closesIssue(pr.body)).toBe(false);
    expect(pr.body).toContain("Adds an Export to CSV button");
    expect(h!.store.approval(14)?.pullRequest).toBe(pr.number);
  });

  test("A pull request already exists", async () => {
    built();
    h!.github.pulls.push({ number: 55, html_url: "https://github.com/natea/newenglandmusic/pull/55", head: BRANCH, base: "main", title: "x", body: "", state: "open" });
    await finish();
    expect(h!.github.pulls).toHaveLength(1);
    expect(h!.store.approval(14)?.pullRequest).toBe(55);
    expect(bodies().at(-1)).toContain("pull/55");
  });
});

describe("change-builds: The pull request summary is made safe", () => {
  test("Summary with a closing keyword and a mention", async () => {
    const clean = inertSummary("Fixes #3 and closes: natea/x#4, #5. Thanks @alex, mail a@b.c. <!-- hidden -->");
    expect(closesIssue(clean)).toBe(false);
    expect(clean).toContain("`@alex`");
    expect(clean).toContain("a@b.c");
    expect(clean).not.toContain("<!--");
    built({ summary: "Fixes #3\n\nthanks @alex" });
    await finish();
    const [pr] = h!.github.pulls;
    expect(closesIssue(pr.body)).toBe(false);
    expect(pr.body).not.toMatch(/(^|[^`])@alex/);
  });
});

describe("proposal-drafts: The bridge creates draft branches and never rewrites one", () => {
  test("Refs written for G2 and a build", async () => {
    h?.stop();
    h = harness({ runIds: ["BUILD2"] });
    Object.assign(h.github.files, workflowFolder("build"));
    h.github.addIssue(14, ALEX, { labels: ["state:spec-review"] });
    h.store.addRun({ runId: "SPEC1", issue: 14, workflow: "spec", targetSha: HEAD_SHA });
    h.store.finishRun("SPEC1");
    h.store.setChange("SPEC1", CHANGE);
    h.github.heads.set(BRANCH, h.github.commit("draft1", HEAD_SHA));
    await h.send("issue_comment", payloads.commentCreated(14, NATE, "/approve", { commentId: 7009, labels: ["state:spec-review"] }));
    const g2 = h.github.heads.get(BRANCH)!;
    const work = h.github.commit("work1", g2, { files: ["core/export.py"] });
    h.github.heads.set("fabro/run/BUILD2", work);
    h.fabro.setRun("BUILD2", { kind: "succeeded", reason: "completed" }, { artifacts: [resultArtifact(result())] });
    await finish();
    expect(h.github.heads.get(BRANCH)).toBe(work);
    const writes = h.github.calls.filter((c) => c.path.includes("/git/refs"));
    expect(writes.map((c) => `${c.method} ${c.path}`)).toEqual([
      `PATCH /repos/natea/newenglandmusic/git/refs/heads/${BRANCH}`,
      `PATCH /repos/natea/newenglandmusic/git/refs/heads/${BRANCH}`,
    ]);
    expect(writes.every((c) => (c.body as { force: boolean }).force === false)).toBe(true);
  });
});

describe("change-builds: The issue is told where the build is", () => {
  test("Link posted", async () => {
    built();
    await finish();
    const last = bodies().at(-1)!;
    expect(last).toContain("Built the export button.");
    expect(last).toContain("pull request #100");
    expect(last).toContain("runs/BUILD1");
    expect(h!.github.labelsOf(14)).toContain("state:awaiting-merge");
    expect(h!.github.labelsOf(14)).not.toContain("state:building");
  });

  test("Pages to check are recorded", async () => {
    built({ result: result({ preview: [{ path: "/venues/export/", check: "the export button" }] }) });
    await finish();
    expect(h!.store.approval(14)?.previewPaths).toEqual([{ path: "/venues/export/", check: "the export button" }]);
  });

  test("The comment fails after the branch moved", async () => {
    const { head } = built();
    h!.github.route("POST /repos/natea/newenglandmusic/issues/(\\d+)/comments", () => new Response("{}", { status: 500 }));
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe(head);
    expect(h!.github.pulls).toHaveLength(1);
    expect(h!.logs).toContainEqual(expect.stringContaining("published as pull request #100, but the comment failed"));
    expect(h!.logs.join("\n")).not.toContain("not published");
    expect(h!.github.labelsOf(14)).toContain("state:awaiting-merge");
  });

  test("The pull request can't be opened", async () => {
    const { head } = built();
    h!.github.git.fail.pulls = 403;
    await finish();
    expect(h!.github.heads.get(BRANCH)).toBe(head);
    expect(bodies().at(-1)).toContain(BUILD_REPLIES.noPullRequest(BRANCH));
    expect(h!.github.labelsOf(14)).toContain("state:building");
  });
});

describe("run-status: Run results move the issue", () => {
  test("A build run's work can't be published", async () => {
    built();
    h!.github.heads.set(BRANCH, h!.github.commit("byhand", "g2sha"));
    await finish();
    expect(h!.github.labelsOf(14)).toContain("state:building");
    expect(bodies().join("\n")).not.toContain("Built the export button.");
  });
});

describe("change-builds: A build can be published again by hand", () => {
  test("Published after the token was fixed", async () => {
    const { head } = built();
    h!.github.git.fail.pulls = 403;
    await finish();
    delete h!.github.git.fail.pulls;
    expect(await h!.watcher.republishBuild(RUN)).toBeNull();
    expect(h!.github.callsTo("PATCH", /\/git\/refs\//)).toHaveLength(1); // no second fast-forward
    expect(h!.github.heads.get(BRANCH)).toBe(head);
    expect(h!.github.pulls).toHaveLength(1);
    expect(bodies().at(-1)).toContain("pull request #100");
    expect(await h!.watcher.republishBuild(RUN)).toContain("already has pull request #100");
  });

  test("Not a build run", async () => {
    built();
    expect(await h!.watcher.republishBuild("SPEC1")).toContain("isn't a recorded build run");
    expect(h!.github.pulls).toEqual([]);
  });
});
