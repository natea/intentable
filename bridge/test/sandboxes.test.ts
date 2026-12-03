import { afterEach, describe, expect, test } from "bun:test";
import { CHECK_INTERVAL_SECONDS } from "../src/sandboxes";
import { harness, resultArtifact, TEST_DAYTONA_KEY } from "./kit/harness";

let h: ReturnType<typeof harness>;
afterEach(() => h?.stop());

/** A harness whose Fabro server knows the given runs. */
function withRuns(...ids: string[]) {
  h = harness();
  for (const id of ids) h.fabro.setRun(id, { kind: "running" });
  return h;
}

const HOUR = 60 * 60_000;

describe("sandbox-limits: Only this Fabro server's sandboxes are touched", () => {
  test("A sandbox Fabro doesn't manage", async () => {
    withRuns("R1");
    h.daytona.add("someone-elses", null, { name: "someone-elses" });
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual([]);
    const [list] = h.daytona.callsTo("GET", "/sandbox");
    expect(JSON.parse(list.query.get("labels") ?? "")).toEqual({ "sh.sandbox-driver.managed": "true" });
  });

  test("Another Fabro server's sandbox", async () => {
    withRuns("R1");
    h.daytona.add("s-other", "NOT-OURS");
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual([]);
  });

  test("Fabro doesn't answer about a sandbox's run", async () => {
    withRuns();
    h.fabro.route("GET /api/v1/runs/([^/]+)", () => new Response("{}", { status: 503 }));
    h.daytona.add("s1", "R1");
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual([]);
  });

  test("More sandboxes than one page", async () => {
    withRuns("R1", "R2", "R3");
    h.daytona.setPageSize(2);
    for (const id of ["R1", "R2", "R3"]) h.daytona.add(`s-${id}`, id);
    await h.sandboxes.check();
    expect(h.daytona.callsTo("GET", "/sandbox")).toHaveLength(2);
    expect(h.daytona.sandboxes.every((s) => s.autoStopInterval === 30)).toBe(true);
  });

  test("A sandbox being destroyed", async () => {
    withRuns("R1", "R2", "R3");
    h.daytona.add("s1", "R1", { state: "destroying" });
    h.daytona.add("s2", "R2", { state: "error" });
    h.daytona.add("s3", "R3", { state: "destroyed" });
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual([]);
  });

  test("A build sandbox's deadline is kept", async () => {
    withRuns("B1");
    h.store.addRun({ runId: "B1", issue: 14, workflow: "build" });
    h.daytona.add("s1", "B1", { autoStopInterval: 30, autoDeleteInterval: 60, autoDestroyAt: new Date(Date.now() + 5 * HOUR).toISOString() });
    await h.sandboxes.check();
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual([]);
  });
});

describe("sandbox-limits: Every sandbox gets three limits", () => {
  test("A new sandbox from Fabro", async () => {
    withRuns("R1");
    const sandbox = h.daytona.add("s1", "R1");
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual(["POST /sandbox/s1/autostop/30", "POST /sandbox/s1/autodelete/60", "POST /sandbox/s1/ttl/180"]);
    expect(sandbox.autoStopInterval).toBe(30);
    expect(sandbox.autoDeleteInterval).toBe(60);
    expect(Date.parse(sandbox.autoDestroyAt ?? "")).toBeGreaterThan(Date.now() + 2.9 * HOUR);
  });

  test("A longer idle stop is lowered", async () => {
    withRuns("R1");
    h.daytona.add("s1", "R1", { autoStopInterval: 120, autoDeleteInterval: 60, autoDestroyAt: new Date(Date.now() + HOUR).toISOString() });
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual(["POST /sandbox/s1/autostop/30"]);
  });

  test("A negative auto-delete", async () => {
    withRuns("R1");
    h.daytona.add("s1", "R1", { autoStopInterval: 30, autoDeleteInterval: -1, autoDestroyAt: new Date(Date.now() + HOUR).toISOString() });
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual(["POST /sandbox/s1/autodelete/60"]);
  });

  test("A stopped sandbox", async () => {
    withRuns("R1");
    const sandbox = h.daytona.add("s1", "R1", { state: "stopped", autoDeleteInterval: null });
    await h.sandboxes.check();
    expect(h.daytona.changes()).toContain("POST /sandbox/s1/autodelete/60");
    expect(sandbox.autoDeleteInterval).toBe(60);
  });

  test("An archived sandbox", async () => {
    withRuns("R1");
    h.daytona.add("s1", "R1", { state: "archived" });
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual(["POST /sandbox/s1/ttl/180"]);
  });

  test("a deadline later than the lifetime is brought forward", async () => {
    withRuns("R1");
    h.daytona.add("s1", "R1", { autoStopInterval: 30, autoDeleteInterval: 60, autoDestroyAt: new Date(Date.now() + 10 * HOUR).toISOString() });
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual(["POST /sandbox/s1/ttl/180"]);
  });

  test("A build run's sandbox", async () => {
    withRuns("B1");
    h.store.addRun({ runId: "B1", issue: 14, workflow: "build" });
    const sandbox = h.daytona.add("s1", "B1");
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual(["POST /sandbox/s1/autostop/30", "POST /sandbox/s1/autodelete/60", "POST /sandbox/s1/ttl/360"]);
    expect(Date.parse(sandbox.autoDestroyAt ?? "")).toBeGreaterThan(Date.now() + 5.9 * HOUR);
  });

  test("An archived build sandbox gets the build lifetime", async () => {
    withRuns("B1");
    h.store.addRun({ runId: "B1", issue: 14, workflow: "build" });
    h.daytona.add("s1", "B1", { state: "archived" });
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual(["POST /sandbox/s1/ttl/360"]);
  });

  test("A build started by hand", async () => {
    withRuns("HANDBUILD"); // the bridge has no record of it, so it can't tell it's a build
    h.daytona.add("s1", "HANDBUILD");
    await h.sandboxes.check();
    expect(h.daytona.changes()).toContain("POST /sandbox/s1/ttl/180");
  });

  test("the check runs every two minutes", () => {
    expect(CHECK_INTERVAL_SECONDS).toBe(120);
  });
});

describe("sandbox-limits: Runs the bridge didn't start are covered", () => {
  test("A preserved sandbox", async () => {
    withRuns("HAND"); // started by Nate with --preserve-sandbox; the bridge has no record of it
    h.daytona.add("s-hand", "HAND");
    await h.sandboxes.check();
    expect(h.store.unfinishedRuns()).toEqual([]);
    expect(h.daytona.changes()).toHaveLength(3);
  });
});

describe("sandbox-limits: Limits are never extended", () => {
  test("A sandbox that already has its limits", async () => {
    withRuns("R1");
    h.daytona.add("s1", "R1", { autoStopInterval: 30, autoDeleteInterval: 60, autoDestroyAt: new Date(Date.now() + HOUR).toISOString() });
    await h.sandboxes.check();
    expect(h.daytona.changes()).toEqual([]);
  });
});

describe("sandbox-limits: Failures are logged and retried", () => {
  test("Daytona refuses one sandbox", async () => {
    withRuns("R1", "R2");
    h.daytona.add("s1", "R1");
    const second = h.daytona.add("s2", "R2");
    h.daytona.refuse("s1");
    await h.sandboxes.check();
    expect(second.autoStopInterval).toBe(30);
    expect(h.logs.some((l) => l.includes("petri-R1-I0") && l.includes("idle stop") && l.includes("failed"))).toBe(true);
  });

  test("The list can't be read", async () => {
    withRuns("R1");
    h.daytona.add("s1", "R1");
    h.daytona.setListStatus(503);
    await h.sandboxes.check();
    expect(h.logs.join("\n")).toContain("couldn't list Daytona sandboxes");
    h.daytona.setListStatus(200);
    await h.sandboxes.check(); // the next check, two minutes later
    expect(h.daytona.changes()).toHaveLength(3);
  });

  test("Nothing to do", async () => {
    withRuns("R1");
    h.daytona.add("s1", "R1", { autoStopInterval: 30, autoDeleteInterval: 60, autoDestroyAt: new Date(Date.now() + HOUR).toISOString() });
    await h.sandboxes.check();
    expect(h.logs).toEqual([]);
  });
});

describe("sandbox-limits: The Daytona key stays private", () => {
  test("The key never appears in output", async () => {
    withRuns("R1");
    h.daytona.add("s1", "R1");
    h.daytona.refuse("s1");
    await h.sandboxes.check();
    h.daytona.setListStatus(500);
    await h.sandboxes.check();
    expect(h.logs.length).toBeGreaterThan(0);
    expect(h.logs.join("\n")).not.toContain(TEST_DAYTONA_KEY);
    expect(h.daytona.calls.every((c) => c.headers.get("authorization") === `Bearer ${TEST_DAYTONA_KEY}`)).toBe(true);
    expect(h.daytona.calls.every((c) => !c.path.includes(TEST_DAYTONA_KEY) && !c.query.toString().includes(TEST_DAYTONA_KEY))).toBe(true);
  });
});

describe("sandbox-limits: A succeeded run's sandbox is deleted", () => {
  test("Triage finishes", async () => {
    h = harness();
    h.github.addIssue(42, { login: "alex", id: 1001 }, { labels: ["state:triage"] });
    h.store.addRun({ runId: "R1", issue: 42, workflow: "triage" });
    h.fabro.setRun("R1", { kind: "succeeded", reason: "completed" }, { artifacts: [resultArtifact({ labels: [], state: "needs-info", message: "Which page?" })] });
    h.daytona.add("s1", "R1");
    h.daytona.add("s-other-run", "R9");
    await h.watcher.poll();
    expect(h.github.labelsOf(42)).toContain("state:needs-info"); // the result was handled
    expect(h.daytona.sandboxes.map((s) => s.id)).toEqual(["s-other-run"]);
  });

  test("A failed run's sandbox", async () => {
    h = harness();
    h.github.addIssue(42, { login: "alex", id: 1001 }, { labels: ["state:triage"] });
    h.store.addRun({ runId: "R1", issue: 42, workflow: "triage" });
    h.fabro.setRun("R1", { kind: "failed", reason: "step failed" });
    h.daytona.add("s1", "R1");
    await h.watcher.poll();
    expect(h.daytona.sandboxes.map((s) => s.id)).toEqual(["s1"]);
    expect(h.daytona.changes()).toEqual([]);
  });

  test("The sandbox is already gone", async () => {
    h = harness();
    h.github.addIssue(42, { login: "alex", id: 1001 }, { labels: ["state:triage"] });
    h.store.addRun({ runId: "R1", issue: 42, workflow: "triage" });
    h.fabro.setRun("R1", { kind: "succeeded", reason: "completed" }, { artifacts: [resultArtifact({ labels: [], state: "needs-info", message: "Which page?" })] });
    await h.watcher.poll();
    expect(h.logs.filter((l) => l.includes("sandbox"))).toEqual([]);
  });
});
