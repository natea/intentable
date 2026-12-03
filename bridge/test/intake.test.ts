import { afterEach, describe, expect, test } from "bun:test";
import { MARKER } from "../src/bridge";
import { HEAD_SHA, harness, resultArtifact, workflowFolder } from "./kit/harness";
import { SAM, NATE, payloads, ALEX, STRANGER } from "./kit/payloads";

let h: ReturnType<typeof harness>;
afterEach(() => h?.stop());

describe("issue-intake: Only correctly signed webhooks are accepted", () => {
  test("Bad or missing signature", async () => {
    h = harness();
    h.github.addIssue(42, ALEX);
    expect((await h.send("issues", payloads.issueOpened(42, ALEX), { secret: "wrong" })).status).toBe(401);
    expect((await h.send("issues", payloads.issueOpened(42, ALEX), { secret: null })).status).toBe(401);
    expect(h.starts()).toEqual([]);
  });

  test("Valid signature", async () => {
    h = harness();
    h.github.addIssue(42, ALEX);
    const req = (await import("./kit/payloads")).webhook("issues", payloads.issueOpened(42, ALEX));
    const { response, done } = await h.bridge.handle(
      new Request("http://bridge/webhook", { method: "POST", headers: req.headers, body: req.body }),
    );
    expect(response.status).toBe(202);
    expect(h.starts()).toEqual([]); // answered before any run was started
    await done;
    expect(h.starts()).toHaveLength(1);
  });
});

describe("issue-intake: Events the bridge doesn't handle are ignored", () => {
  test("Another repository", async () => {
    h = harness();
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX, { repo: "nycnoise/nycnoise" }));
    expect(h.starts()).toEqual([]);
    expect(h.github.labelsOf(42)).toEqual([]);
    expect(h.github.commentsOf(42)).toEqual([]);
  });

  test("Ping", async () => {
    h = harness();
    expect((await h.send("ping", payloads.ping())).status).toBe(202);
    expect(h.starts()).toEqual([]);
  });

  test("Comment on a closed issue", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"] });
    h.github.issues.get(42)!.state = "closed";
    await h.send("issue_comment", payloads.commentCreated(42, NATE, "Closing: done", { labels: ["state:needs-info"], closed: true }));
    expect(h.starts()).toEqual([]);
    expect(h.github.commentsOf(42)).toEqual([]);
  });

  test("Other actions and pull requests", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"] });
    await h.send("issues", payloads.issueOpened(42, ALEX, { action: "edited" }));
    await h.send("issue_comment", payloads.commentCreated(42, ALEX, "edited text", { action: "edited", labels: ["state:needs-info"] }));
    await h.send("issue_comment", payloads.commentCreated(42, ALEX, "on a PR", { pullRequest: true, labels: ["state:needs-info"] }));
    expect(h.starts()).toEqual([]);
  });
});

describe("issue-intake: Each delivery is handled once", () => {
  test("Redelivered event", async () => {
    h = harness();
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX), { delivery: "d-1" });
    await h.send("issues", payloads.issueOpened(42, ALEX), { delivery: "d-1" });
    expect(h.starts()).toHaveLength(1);
  });

  test("Redelivery after a failed start", async () => {
    h = harness({ fabroFails: "server unreachable" });
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX), { delivery: "d-1" });
    await h.send("issues", payloads.issueOpened(42, ALEX), { delivery: "d-1" });
    expect(h.starts()).toHaveLength(2);
  });
});

describe("issue-intake: Only intake users start runs", () => {
  test("Someone not on the list opens an issue", async () => {
    h = harness();
    h.github.addIssue(50, STRANGER);
    await h.send("issues", payloads.issueOpened(50, STRANGER));
    expect(h.starts()).toEqual([]);
    expect(h.github.labelsOf(50)).toEqual([]);
    expect(h.github.commentsOf(50)).toEqual([]);
  });

  test("A listed username now belongs to another account", async () => {
    h = harness();
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX)); // the bridge first sees alex as account 1001
    const impostor = { login: "Alex", id: 7777 };
    h.github.addIssue(43, impostor);
    await h.send("issues", payloads.issueOpened(43, impostor));
    expect(h.starts()).toHaveLength(1);
    expect(h.github.labelsOf(43)).toEqual([]);
  });

  test("Someone not on the list comments while waiting for information", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"] });
    await h.send("issue_comment", payloads.commentCreated(42, STRANGER, "me too", { labels: ["state:needs-info"] }));
    expect(h.starts()).toEqual([]);
  });
});

describe("issue-intake: A new issue starts triage", () => {
  test("Issue opened", async () => {
    h = harness();
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    expect(h.github.labelsOf(42)).toEqual(["state:triage"]);
    expect(h.starts()).toHaveLength(1);
    expect(h.starts()[0].workflow).toBe("triage");
    expect(h.store.unfinishedRuns()).toEqual([
      { runId: "RUN1", issue: 42, workflow: "triage", finished: false, targetSha: HEAD_SHA, change: null },
    ]);
  });
});

describe("issue-intake: A reply to a waiting issue starts clarify", () => {
  test("Reply while waiting for information", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"] });
    await h.send("issue_comment", payloads.commentCreated(42, ALEX, "On the venue page", { labels: ["state:needs-info"] }));
    expect(h.starts()).toHaveLength(1);
    expect(h.starts()[0].workflow).toBe("clarify");
  });

  test("Second comment while clarify is running", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"] });
    await h.send("issue_comment", payloads.commentCreated(42, ALEX, "first", { commentId: 1, labels: ["state:needs-info"] }));
    await h.send("issue_comment", payloads.commentCreated(42, ALEX, "second", { commentId: 2, labels: ["state:needs-info"] }));
    expect(h.starts()).toHaveLength(1);
  });

  test("Comment on an issue in another state", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:building"] });
    await h.send("issue_comment", payloads.commentCreated(42, SAM, "looks good", { labels: ["state:building"] }));
    expect(h.starts()).toEqual([]);
  });

  test("The bridge's own comment", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"] });
    await h.send("issue_comment", payloads.commentCreated(42, ALEX, `A question\n${MARKER}`, { labels: ["state:needs-info"] }));
    expect(h.starts()).toEqual([]);
  });
});

describe("issue-intake: Runs carry the issue and target the fork", () => {
  test("Triage run for issue 42", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { comments: [{ user: SAM, body: "+1, with a map" }] });
    await h.send("issues", payloads.issueOpened(42, ALEX));
    const [{ workflow, intent, version }] = h.starts();
    expect(workflow).toBe("triage");
    expect(version).toEqual({
      entrypoint: ".fabro/workflows/triage/workflow.fabro",
      files: workflowFolder("triage"),
      workflow_dependencies: {},
    } as never);
    expect(h.github.refsRead.every((ref) => ref === HEAD_SHA)).toBe(true); // the default branch's head
    expect(intent).toEqual({
      workflow_version_id: intent.workflow_version_id,
      target: { kind: "git", repo: "natea/newenglandmusic", branch: "main", sha: HEAD_SHA },
      environment_id: "daytona",
      args: {
        inputs: {
          issue_number: "42",
          issue_title: "Issue 42",
          issue_body: "Body of issue 42",
          issue_author: "alex",
          issue_thread: JSON.stringify([{ author: "mark-g", body: "+1, with a map" }]),
        },
        labels: { issue: "42" },
      },
    });
    expect(JSON.stringify(intent)).not.toContain("nycnoise/nycnoise");
    expect(h.fabro.started).toEqual(["RUN1"]);
  });

  test("Issue text that looks like a value", async () => {
    h = harness();
    h.github.addIssue(7, ALEX);
    h.github.issues.get(7)!.title = "2026-11-01";
    await h.send("issues", payloads.issueOpened(7, ALEX));
    const { inputs } = h.starts()[0].intent.args;
    expect(inputs.issue_title).toBe("2026-11-01");
    expect(inputs.issue_thread).toBe("[]");
    expect(Object.values(inputs).every((v) => typeof v === "string")).toBe(true);
  });

  test("Test branch from configuration", async () => {
    h = harness({ workflowRef: "try-triage" });
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    const head = h.github.heads.get("try-triage") ?? "";
    expect(h.github.refsRead.length).toBeGreaterThan(0);
    expect(h.github.refsRead.every((ref) => ref === head)).toBe(true); // read at the branch's head commit
    expect(h.starts()[0].intent.target).toEqual({ kind: "git", repo: "natea/newenglandmusic", branch: "try-triage", sha: head });
  });

  test("No `fabro` command on the host", async () => {
    const path = process.env.PATH;
    process.env.PATH = "";
    try {
      h = harness();
      h.github.addIssue(42, ALEX);
      await h.send("issues", payloads.issueOpened(42, ALEX));
      expect(h.fabro.started).toEqual(["RUN1"]);
    } finally {
      process.env.PATH = path;
    }
  });

  test("A workflow with child workflows", async () => {
    h = harness();
    Object.assign(
      h.github.files,
      workflowFolder("triage", 'digraph triage { child [stack.child_workflow="child.fabro"] }'),
    );
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    expect(h.fabro.callsTo("POST", "/api/v1/workflow-versions")).toEqual([]);
    expect(h.starts()).toEqual([]);
    expect(h.github.labelsOf(42)).toEqual([]);
    expect(h.github.commentsOf(42).map((c) => c.body).join()).toContain("couldn't start");
    expect(h.logs.join("\n")).toContain("child workflows");
  });
});

describe("issue-intake: Catch-up also runs every 5 minutes", () => {
  test("An issue whose webhook timed out", async () => {
    h = harness();
    const issue = h.github.addIssue(47, SAM) as { created_at?: string };
    issue.created_at = new Date().toISOString();
    await h.bridge.catchUp({ periodic: true });
    expect(h.starts()).toEqual([]);
    h.pages.clockMs = 2 * 60_000;
    await h.bridge.catchUp({ periodic: true });
    expect(h.github.labelsOf(47)).toEqual(["state:triage"]);
    expect(h.starts().map((s) => s.workflow)).toEqual(["triage"]);
  });

  test("A reply whose webhook timed out", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, {
      labels: ["state:needs-info"],
      comments: [
        { user: ALEX, body: `Which page? ${MARKER}` },
        { user: ALEX, body: "The calendar page" },
      ],
    });
    await h.bridge.catchUp({ periodic: true });
    expect(h.starts()).toEqual([]);
    h.pages.clockMs = 2 * 60_000;
    await h.bridge.catchUp({ periodic: true });
    expect(h.starts().map((s) => s.workflow)).toEqual(["clarify"]);
  });
});

describe("issue-intake: Some catch-up steps run only on start", () => {
  test("An unassigned issue stays unassigned", async () => {
    h = harness();
    h.github.addIssue(26, ALEX, { labels: ["state:spec-review"] });
    h.store.claimSpec(26);
    h.store.addRun({ runId: "SPEC1", issue: 26, workflow: "spec" });
    await h.bridge.catchUp({ periodic: true });
    expect(h.github.assigneesOf(26)).toEqual([]);
    await h.bridge.catchUp();
    expect(h.github.assigneesOf(26)).not.toEqual([]);
  });
});

describe("issue-intake: Retry hints are logged once", () => {
  test("A retry hint logged once", async () => {
    h = harness();
    h.store.claimSpec(30);
    await h.bridge.catchUp();
    await h.bridge.catchUp({ periodic: true });
    await h.bridge.catchUp({ periodic: true });
    expect(h.logs.filter((l) => l.includes("issue 30 has a spec attempt"))).toHaveLength(1);
  });
});

describe("issue-intake: Missed events are caught up on start", () => {
  test("Issue opened while the bridge was down", async () => {
    h = harness();
    h.github.addIssue(43, SAM);
    await h.bridge.catchUp();
    expect(h.github.labelsOf(43)).toEqual(["state:triage"]);
    expect(h.starts().map((s) => s.workflow)).toEqual(["triage"]);
  });

  test("Reply written while the bridge was down", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, {
      labels: ["state:needs-info"],
      comments: [
        { user: ALEX, body: `Which page? ${MARKER}` },
        { user: ALEX, body: "The calendar page" },
      ],
    });
    await h.bridge.catchUp();
    expect(h.starts().map((s) => s.workflow)).toEqual(["clarify"]);
  });

  test("Catch-up skips pull requests and busy issues", async () => {
    h = harness();
    h.github.addIssue(60, ALEX, { pullRequest: true });
    h.github.addIssue(44, ALEX, { labels: ["state:needs-info"], comments: [{ user: ALEX, body: "answer" }] });
    h.store.addRun({ runId: "OLD", issue: 44, workflow: "clarify" });
    await h.bridge.catchUp();
    expect(h.starts()).toEqual([]);
  });

  test("A run created but not started", async () => {
    h = harness();
    h.github.addIssue(45, ALEX, { labels: ["state:triage"] });
    h.fabro.setRun("R45", { kind: "submitted" });
    h.store.addRun({ runId: "R45", issue: 45, workflow: "triage", started: false });
    await h.bridge.catchUp();
    expect(h.fabro.started).toEqual(["R45"]);
    expect(h.starts()).toEqual([]); // no second run created
    expect(h.store.unstartedRuns()).toEqual([]);
    expect(h.github.commentsOf(45).map((c) => c.body).join()).toContain("(triage)");
  });

  test("ignores outsiders and issues that already have a state", async () => {
    h = harness();
    h.github.addIssue(50, STRANGER);
    h.github.addIssue(51, ALEX, { labels: ["state:parked"] });
    await h.bridge.catchUp();
    expect(h.starts()).toEqual([]);
  });
});

/** A clarify run for an issue, succeeded with this result. */
function clarified(issue: number, runId: string, result: unknown) {
  h.github.addIssue(issue, ALEX, { labels: ["type:feature", "clarity:2", "state:needs-info"] });
  h.store.addRun({ runId, issue, workflow: "clarify" });
  h.fabro.setRun(runId, { kind: "succeeded", reason: "completed" }, { artifacts: [resultArtifact(result)] });
}

describe("issue-intake: Spec review starts a spec run", () => {
  test("Clarify writes it up", async () => {
    h = harness();
    clarified(42, "R1", { labels: ["clarity:4"], state: "spec-review", message: "A page per venue." });
    await h.watcher.poll();
    expect(h.github.labelsOf(42)).toContain("state:spec-review");
    expect(h.starts().map((s) => s.workflow)).toEqual(["spec"]);
    const comments = h.github.commentsOf(42).map((c) => c.body);
    expect(comments[0]).toContain("A page per venue.");
    expect(comments[1]).toContain("writing this up as a proposal (spec)");
    expect(h.store.hasSpecAttempt(42)).toBe(true);
  });

  test("Back to spec-review after a question", async () => {
    h = harness();
    h.store.claimSpec(42);
    h.store.clearSpec(42); // a spec run sent it back earlier
    clarified(42, "R1", { labels: ["clarity:4"], state: "spec-review", message: "Clear now." });
    await h.watcher.poll();
    expect(h.starts().map((s) => s.workflow)).toEqual(["spec"]);
  });

  test("A move refused", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:parked"] });
    h.store.addRun({ runId: "R1", issue: 42, workflow: "clarify" });
    h.fabro.setRun("R1", { kind: "succeeded", reason: "completed" }, { artifacts: [resultArtifact({ labels: ["clarity:4"], state: "spec-review" })] });
    await h.watcher.poll();
    expect(h.starts()).toEqual([]);
  });

  test("Already tried", async () => {
    h = harness();
    for (const path of Object.keys(h.github.files)) if (path.startsWith(".fabro/workflows/spec/")) delete h.github.files[path];
    clarified(42, "R1", { labels: ["clarity:4"], state: "spec-review", message: "A page per venue." });
    await h.watcher.poll();
    const failures = () => h.github.commentsOf(42).filter((c) => c.body.includes("couldn't start")).length;
    expect(failures()).toBe(1);
    // a later move to spec-review starts nothing and posts no second failure
    h.github.issues.get(42)!.labels = [{ name: "state:needs-info" }];
    h.store.addRun({ runId: "R2", issue: 42, workflow: "clarify" });
    h.fabro.setRun("R2", { kind: "succeeded", reason: "completed" }, { artifacts: [resultArtifact({ labels: ["clarity:4"], state: "spec-review" })] });
    await h.watcher.poll();
    expect(h.starts()).toEqual([]);
    expect(failures()).toBe(1);
    expect(h.logs.join("\n")).toContain("retry-spec.ts 42");
  });
});

describe("issue-intake: Nate can retry a spec run", () => {
  test("Retry after a failed run", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:spec-review"] });
    h.store.claimSpec(42);
    h.store.addRun({ runId: "S1", issue: 42, workflow: "spec" });
    h.store.finishRun("S1");
    expect(await h.bridge.retrySpec(42)).toBeNull();
    expect(h.starts().map((s) => s.workflow)).toEqual(["spec"]);
  });

  test("Nothing to retry", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"] });
    expect(await h.bridge.retrySpec(42)).toContain("not spec-review");
    h.github.addIssue(43, ALEX, { labels: ["state:spec-review"] });
    h.store.addRun({ runId: "S2", issue: 43, workflow: "spec" });
    expect(await h.bridge.retrySpec(43)).toContain("unfinished run");
    h.github.addIssue(44, ALEX, { labels: ["state:spec-review"] });
    h.store.addRun({ runId: "S3", issue: 44, workflow: "spec" });
    h.store.finishRun("S3");
    h.store.setChange("S3", "add-venue-hours");
    expect(await h.bridge.retrySpec(44)).toContain("already has a published draft");
    expect(h.starts()).toEqual([]);
  });
});

describe("issue-intake: Spec runs are caught up on start", () => {
  test("Written up while the bridge was down", async () => {
    h = harness();
    h.github.addIssue(45, ALEX, { labels: ["state:spec-review"] });
    await h.bridge.catchUp();
    expect(h.starts().map((s) => s.workflow)).toEqual(["spec"]);
    expect(h.starts()[0].intent.args.labels).toEqual({ issue: "45" });
  });

  test("Issue with a run going", async () => {
    h = harness();
    h.github.addIssue(46, ALEX, { labels: ["state:spec-review"] });
    h.store.addRun({ runId: "C1", issue: 46, workflow: "clarify" });
    await h.bridge.catchUp();
    expect(h.starts()).toEqual([]);
  });

  test("Spec attempt already recorded", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:spec-review"] });
    h.store.claimSpec(42);
    await h.bridge.catchUp();
    expect(h.starts()).toEqual([]);
    expect(h.logs.join("\n")).toContain("retry-spec.ts 42");
  });
});

describe("issue-intake: Issues the bridge created start no runs", () => {
  const MARKED = "A task\n\n<!-- intentable-bridge -->";

  test("A sub-issue is opened", async () => {
    h = harness();
    const issue = h.github.addIssue(42, NATE);
    issue.body = MARKED;
    await h.send("issues", { ...payloads.issueOpened(42, NATE), issue });
    expect(h.starts()).toEqual([]);
    expect(h.github.labelsOf(42)).toEqual([]);
  });

  test("Catch-up meets a sub-issue", async () => {
    h = harness();
    h.github.addIssue(42, NATE).body = MARKED;
    await h.bridge.catchUp();
    expect(h.starts()).toEqual([]);
    expect(h.github.labelsOf(42)).toEqual([]);
  });

  test("A sub-issue with its marker removed", async () => {
    h = harness();
    h.github.addIssue(42, NATE).body = "Marker edited away";
    h.store.addTaskIssue("add-x", "1", 42, 5042);
    await h.bridge.catchUp();
    expect(h.starts()).toEqual([]);
    expect(h.github.labelsOf(42)).toEqual([]);
  });

  test("A comment on a sub-issue", async () => {
    h = harness();
    const issue = h.github.addIssue(42, NATE, { labels: ["state:needs-info"] });
    issue.body = MARKED;
    const payload = payloads.commentCreated(42, ALEX, "Is this done?", { labels: ["state:needs-info"] });
    payload.issue.body = MARKED;
    await h.send("issue_comment", payload);
    expect(h.starts()).toEqual([]);
  });

  test("An ordinary issue", async () => {
    h = harness();
    h.github.addIssue(42, NATE);
    await h.send("issues", payloads.issueOpened(42, NATE));
    expect(h.starts().map((s) => s.workflow)).toEqual(["triage"]);
  });
});

describe("issue-intake: Pushes", () => {
  test("A push", async () => {
    h = harness();
    h.github.addIssue(42, ALEX);
    await h.send("push", payloads.push("refs/heads/main"));
    expect(h.starts()).toEqual([]);
    expect(h.github.labelsOf(42)).toEqual([]);
    expect(h.github.calls).toEqual([]);
  });
});
