import { afterEach, describe, expect, test } from "bun:test";
import { hasMarker } from "../src/issue";
import { checkResult, labelGroup, latestResult } from "../src/status";
import { harness, resultArtifact } from "./kit/harness";
import { payloads, ALEX } from "./kit/payloads";

let h: ReturnType<typeof harness>;
afterEach(() => h?.stop());

const bodies = (n: number) => h.github.commentsOf(n).map((c) => c.body);

describe("run-status: Run start is reported", () => {
  test("Triage starts", async () => {
    h = harness();
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    const [comment] = bodies(42);
    expect(comment).toContain("(triage)");
    expect(comment).toContain(`Nate can follow [the run in Fabro](${h.fabro.url}/runs/RUN1).`);
    expect(hasMarker(comment)).toBe(true);
  });

  test("The link uses the web address", async () => {
    h = harness({ runLinkBase: "https://spark.example.ts.net:8444" });
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    const [comment] = bodies(42);
    expect(comment).toContain("https://spark.example.ts.net:8444/runs/RUN1");
    expect(comment).not.toContain(h.fabro.url);
  });
});

describe("run-status: A run that could not start is reported", () => {
  test("Run could not start", async () => {
    h = harness({ fabroFails: "error: /Users/backlit/.fabro/secret path refused" });
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    expect(h.github.labelsOf(42)).toEqual([]);
    const [comment] = bodies(42);
    expect(comment).toContain("couldn't start");
    expect(comment).toContain("Nate will look at it");
    expect(comment).not.toContain("/Users/backlit"); // Fabro's raw error stays off the public issue
  });

  test("The workflow is missing", async () => {
    h = harness();
    for (const path of Object.keys(h.github.files)) if (path.startsWith(".fabro/workflows/triage/")) delete h.github.files[path];
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    expect(h.starts()).toEqual([]);
    expect(h.github.labelsOf(42)).toEqual([]);
    expect(bodies(42).join()).toContain("couldn't start");
    expect(h.logs.join("\n")).toContain("has no .fabro/workflows/triage");
  });

  test("Fabro can't be reached", async () => {
    h = harness({ fabroDown: true });
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX), { delivery: "d-9" });
    expect(h.github.labelsOf(42)).toEqual([]);
    expect(bodies(42).join()).toContain("couldn't start");
    expect(h.store.claimDelivery("d-9")).toBe(true); // forgotten, so a redelivery tries again
  });

  test("Start refused after the run was created", async () => {
    h = harness();
    h.fabro.fail("start", 422, '{"errors":[{"detail":"not startable"}]}');
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    expect(h.fabro.created.map((r) => r.id)).toEqual(["RUN1"]);
    expect(h.github.labelsOf(42)).toEqual([]);
    expect(bodies(42).join()).toContain("couldn't start");
    expect(h.store.unfinishedRuns()).toEqual([]); // finished, so nothing starts it later
    await h.bridge.catchUp();
    expect(h.fabro.callsTo("POST", "/api/v1/runs/RUN1/start")).toHaveLength(1);
  });

  test("a start answered 409 counts as started", async () => {
    h = harness();
    h.fabro.fail("start", 409);
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    expect(h.github.labelsOf(42)).toEqual(["state:triage"]);
    expect(h.store.unfinishedRuns().map((r) => r.runId)).toEqual(["RUN1"]);
    expect(bodies(42).join()).toContain("(triage)");
  });

  test("a failed comment after the run started is only logged", async () => {
    h = harness();
    h.github.addIssue(42, ALEX);
    h.github.route("POST /repos/natea/newenglandmusic/issues/(\\d+)/comments", () => new Response("{}", { status: 502 }));
    await h.send("issues", payloads.issueOpened(42, ALEX));
    expect(h.github.labelsOf(42)).toEqual(["state:triage"]);
    expect(h.store.unfinishedRuns().map((r) => r.runId)).toEqual(["RUN1"]); // still watched
    expect(h.logs.join("\n")).toContain("saying so on issue 42 failed");
  });
});

describe("run-status: Run results move the issue", () => {
  test("Triage asks for more information", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:triage"] });
    h.store.addRun({ runId: "R1", issue: 42, workflow: "triage" });
    h.fabro.setRun("R1", { kind: "succeeded", reason: "completed" }, {
      artifacts: [resultArtifact({ labels: ["type:feature", "clarity:2"], state: "needs-info", message: "Which page should this appear on?" })],
    });
    await h.watcher.poll();
    expect(h.github.labelsOf(42).sort()).toEqual(["clarity:2", "state:needs-info", "type:feature"]);
    expect(bodies(42).at(-1)).toContain("Which page should this appear on?");
    expect(h.store.hasUnfinishedRun(42)).toBe(false);
  });

  test("Clarify finds the issue clear", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["type:feature", "clarity:2", "state:needs-info"] });
    h.store.addRun({ runId: "R2", issue: 42, workflow: "clarify" });
    h.fabro.setRun("R2", { kind: "succeeded", reason: "partial_success" }, {
      artifacts: [resultArtifact({ labels: ["clarity:4"], state: "spec-review" })],
    });
    await h.watcher.poll();
    expect(h.github.labelsOf(42).sort()).toEqual(["clarity:4", "state:spec-review", "type:feature"]);
  });

  test("Fabro fails while reading a run's result", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["clarity:2", "state:needs-info"] });
    h.store.addRun({ runId: "R9", issue: 42, workflow: "clarify" });
    h.daytona.add("sb-9", "R9");
    h.fabro.setRun("R9", { kind: "succeeded", reason: "completed" });
    h.fabro.route("GET /api/v1/runs/([^/]+)/artifacts", () => new Response("{}", { status: 503 }));
    await h.watcher.poll();
    expect(bodies(42).at(-1)).toContain("gave no result it could use");
    expect(h.github.labelsOf(42).sort()).toEqual(["clarity:2", "state:needs-info"]);
    expect(h.store.unfinishedRuns()).toEqual([]);
    expect(h.daytona.sandboxes).toEqual([]);
  });

  test("applies nothing when the result's move is refused", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:triage"] });
    h.store.addRun({ runId: "R3", issue: 42, workflow: "triage" });
    h.fabro.setRun("R3", { kind: "succeeded", reason: "completed" }, {
      artifacts: [resultArtifact({ labels: ["type:bug"], state: "building", message: "Building now" })],
    });
    await h.watcher.poll();
    expect(h.github.labelsOf(42)).toEqual(["state:triage"]);
    expect(bodies(42).join("\n")).not.toContain("Building now");
  });
});

describe("run-status: Failed and lost runs are reported", () => {
  test("Run fails", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:triage"] });
    h.store.addRun({ runId: "R4", issue: 42, workflow: "triage" });
    h.fabro.setRun("R4", { kind: "failed", reason: "cancelled" });
    await h.watcher.poll();
    expect(h.github.labelsOf(42)).toEqual(["state:triage"]);
    expect(bodies(42)[0]).toContain("stopped before finishing");
    expect(bodies(42)[0]).toContain(`${h.fabro.url}/runs/R4`);
    expect(h.store.hasUnfinishedRun(42)).toBe(false);
    await h.watcher.poll();
    expect(bodies(42)).toHaveLength(1); // not checked again
  });

  test("Run removed from Fabro", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:triage"] });
    h.store.addRun({ runId: "GONE", issue: 42, workflow: "triage" });
    await h.watcher.poll();
    expect(bodies(42)[0]).toContain("stopped before finishing");
    expect(h.store.hasUnfinishedRun(42)).toBe(false);
  });

  test("a dead run is reported; paused and running runs are left to wait", async () => {
    h = harness();
    for (const [id, issue] of [["D", 1], ["P", 2], ["N", 3]] as const) {
      h.github.addIssue(issue, ALEX, { labels: ["state:triage"] });
      h.store.addRun({ runId: id, issue, workflow: "triage" });
    }
    h.fabro.setRun("D", { kind: "dead" });
    h.fabro.setRun("P", { kind: "paused" });
    h.fabro.setRun("N", { kind: "running" });
    await h.watcher.poll();
    expect(bodies(1)).toHaveLength(1);
    expect(bodies(2)).toEqual([]);
    expect(bodies(3)).toEqual([]);
    expect(h.store.unfinishedRuns().map((r) => r.runId)).toEqual(["P", "N"]);
  });
});

describe("run-status: The workflow result file", () => {
  test("Result missing", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:triage"] });
    h.store.addRun({ runId: "R5", issue: 42, workflow: "triage" });
    h.fabro.setRun("R5", { kind: "succeeded", reason: "completed" });
    await h.watcher.poll();
    expect(h.github.labelsOf(42)).toEqual(["state:triage"]);
    expect(bodies(42)[0]).toContain("gave no result");
    expect(bodies(42)[0]).toContain("Nate will look at it");
  });

  test("reads the writing step's highest retry", () => {
    const entries = [resultArtifact({ state: "parked" }, { retry: 0 }), resultArtifact({ state: "needs-info" }, { retry: 2 }), resultArtifact({}, { retry: 1 })];
    expect(latestResult(entries)?.retry).toBe(2);
    expect(latestResult([])).toBeNull();
  });
});

describe("run-status: Results are checked before use", () => {
  test("Result names a state label", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:triage"] });
    h.store.addRun({ runId: "R6", issue: 42, workflow: "triage" });
    h.fabro.setRun("R6", { kind: "succeeded", reason: "completed" }, {
      artifacts: [resultArtifact({ labels: ["type:bug", "state:building"], state: null })],
    });
    await h.watcher.poll();
    expect(h.github.labelsOf(42)).toEqual(["state:triage"]);
    expect(bodies(42)[0]).toContain("gave no result");
  });

  test("checkResult refuses unknown labels, unknown states and malformed files", () => {
    expect(checkResult({ labels: ["made-up"] })).toBeNull();
    expect(checkResult({ state: "shipping" })).toBeNull();
    expect(checkResult({ message: 3 })).toBeNull();
    expect(checkResult("nope")).toBeNull();
    expect(checkResult({})).toEqual({ labels: [], state: null, message: null });
  });

  test("labels replace their group, P1 to P5 included", () => {
    expect(labelGroup("clarity:3")).toBe("clarity:");
    expect(labelGroup("P2")).toBe("P");
    expect(labelGroup("needs-design")).toBeNull();
  });
});
