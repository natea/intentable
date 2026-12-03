import { afterEach, describe, expect, test } from "bun:test";
import { Assigner } from "../src/assignment";
import { MARKER } from "../src/issue";
import type { FabroQuestion } from "../src/fabro-api";
import { GitHub } from "../src/github";
import { addedFile, artifact, fakeGitHub, HEAD_SHA, harness, resultArtifact } from "./kit/harness";
import { NATE, payloads, ALEX, type User } from "./kit/payloads";

let fake: ReturnType<typeof fakeGitHub>;
let logs: string[];
afterEach(() => fake?.stop());

/** An assigner on a fake GitHub holding issue 42, which Alex opened, assigned to `assignees`. */
function assigner(assignees: string[]) {
  fake = fakeGitHub();
  logs = [];
  fake.addIssue(42, ALEX, { labels: ["state:needs-info"], assignees });
  return new Assigner({ github: new GitHub("test-token", fake.url), issueOwner: NATE.login, log: (m) => logs.push(m) });
}

const assigneeCalls = () =>
  fake.calls
    .filter((c) => c.path.endsWith("/issues/42/assignees"))
    .map((c) => `${c.method} ${(c.body as { assignees: string[] }).assignees.join(",")}`);

describe("issue-assignment: Other assignees are left alone", () => {
  test("Someone added by hand", async () => {
    const a = assigner([NATE.login, "casey"]);
    await a.holdBy(42, "submitter");
    expect(fake.assigneesOf(42).sort()).toEqual(["alex", "casey"]);
  });
});

describe("issue-assignment: The old holder goes only once the new one is assigned", () => {
  test("The old holder can't be removed", async () => {
    const a = assigner([NATE.login]);
    fake.assign.failRemove = 500;
    await a.holdBy(42, "submitter");
    expect(fake.assigneesOf(42).sort()).toEqual(["alex", "natea"]);
    expect(logs.join("\n")).toContain("removing natea failed");
  });

  test("Two changes at once", async () => {
    const a = assigner([ALEX.login]);
    fake.assign.delayMs = 20; // so the first change is still running when the second begins
    const first = a.holdBy(42, "issue owner");
    const second = a.holdBy(42, "submitter");
    await Promise.all([first, second]);
    expect(fake.assigneesOf(42)).toEqual(["alex"]);
    expect(assigneeCalls()).toEqual(["POST natea", "DELETE alex", "POST alex", "DELETE natea"]);
  });

  test("logins are compared without regard to case", async () => {
    const a = assigner(["NateA"]);
    await a.holdBy(42, "submitter");
    expect(fake.assigneesOf(42)).toEqual(["alex"]);
  });

  test("a failure is logged, never thrown", async () => {
    const a = assigner([]);
    fake.assign.failAdd = 500;
    await a.holdBy(42, "issue owner");
    fake.tracked.fail[42] = 500; // and reading the submitter fails
    await a.holdBy(42, "submitter");
    expect(fake.assigneesOf(42)).toEqual([]);
    expect(logs.join("\n")).toContain("assigning issue 42 to its issue owner failed");
    expect(logs.join("\n")).toContain("assigning issue 42 to its submitter failed");
  });
});

// From here, the whole bridge on the fake GitHub and Fabro.

let h: ReturnType<typeof harness> | undefined;
afterEach(() => {
  h?.stop();
  h = undefined;
});

const MARK_AR: User = { login: "sam", id: 1004 };
const DRAFT_FILES = [".openspec.yaml", "proposal.md", "design.md", "tasks.md", "specs/venues/spec.md"];
const DRAFT = { change: "add-venue-hours", labels: [], state: null, message: "This covers opening hours.", reviewed: "passed", files: DRAFT_FILES };
const CHOICE: FabroQuestion = {
  id: "ask#2",
  text: "Where should the list appear?",
  question_type: "multiple_choice",
  options: [
    { key: "weekly", label: "[A] Weekly list" },
    { key: "map", label: "[B] Map view" },
  ],
  allow_freeform: false,
};

const assignees = (n = 42) => h!.github.assigneesOf(n).sort();
const bodies = (n = 42) => h!.github.commentsOf(n).map((c) => c.body);
const logged = () => h!.logs.join("\n");
const assigneeWrites = () => h!.github.calls.filter((c) => /\/issues\/\d+\/assignees$/.test(c.path));
/** Where in GitHub's calls the first assignment of issue 42 and the first comment containing `text` came. */
const order = (text: string) => ({
  assigned: h!.github.calls.findIndex((c) => c.method === "POST" && c.path.endsWith("/issues/42/assignees")),
  posted: h!.github.calls.findIndex((c) => c.method === "POST" && c.path.endsWith("/issues/42/comments") && String((c.body as { body: string }).body).includes(text)),
});

/** A run for issue 42 that has succeeded with this result. */
function finished(workflow: "triage" | "clarify", state: string, result: unknown, opts: { assignees?: string[]; user?: User; owner?: string } = {}) {
  h = harness({ issueOwner: opts.owner });
  h.github.addIssue(42, opts.user ?? ALEX, { labels: [`state:${state}`], assignees: opts.assignees });
  h.store.addRun({ runId: "R1", issue: 42, workflow });
  h.fabro.setRun("R1", { kind: "succeeded", reason: "completed" }, { artifacts: [resultArtifact(result)] });
  return h;
}

/** A succeeded spec run for issue 42 with a draft, or `result` instead. */
function specRun(opts: { result?: unknown; assignees?: string[]; user?: User } = {}) {
  h = harness();
  h.github.addIssue(42, opts.user ?? ALEX, { labels: ["clarity:4", "state:spec-review"], assignees: opts.assignees });
  h.store.claimSpec(42);
  h.store.addRun({ runId: "S1", issue: 42, workflow: "spec", targetSha: HEAD_SHA });
  const data = DRAFT_FILES.map((f) => addedFile(`openspec/changes/add-venue-hours/${f}`, `# ${f}\n`));
  h.fabro.setRun("S1", { kind: "succeeded", reason: "completed" }, {
    artifacts: [artifact(".intentable/result.json", JSON.stringify(opts.result ?? DRAFT)), artifact(".intentable/review.md", "Passed.\n")],
    files: { data, meta: { truncated: false } },
  });
  return h;
}

/** Issue 42 in needs-info with a clarify run waiting on `questions`, relayed once. */
async function waitingOn(questions: FabroQuestion[], opts: { assignees?: string[] } = {}) {
  h = harness();
  h.github.addIssue(42, ALEX, { labels: ["state:needs-info"], assignees: opts.assignees });
  h.store.addRun({ runId: "R1", issue: 42, workflow: "clarify" });
  h.fabro.setRun("R1", { kind: "blocked", blocked_reason: "human_input_required" }, { questions });
  await h.watcher.poll();
  return h;
}

let nextComment = 7000;
const reply = (user: User, body: string) =>
  h!.send("issue_comment", payloads.commentCreated(42, user, body, { commentId: nextComment++, labels: ["state:needs-info"] }));

describe("issue-assignment: The issue owner holds an issue the agent is working on", () => {
  test("A new issue", async () => {
    h = harness();
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    expect(assignees()).toEqual(["natea"]);
  });

  test("Ready to write up", async () => {
    finished("clarify", "needs-info", { labels: ["clarity:4"], state: "spec-review" }, { assignees: ["alex"] });
    await h!.watcher.poll();
    expect(h!.github.labelsOf(42)).toContain("state:spec-review");
    expect(assignees()).toEqual(["natea"]);
  });

  test("A reply starts clarify", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"], assignees: ["alex"] });
    await reply(ALEX, "The calendar page");
    expect(h.starts().map((s) => s.workflow)).toEqual(["clarify"]);
    expect(assignees()).toEqual(["natea"]);
  });

  test("A run resumed after a restart", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"], assignees: ["alex"] });
    h.fabro.setRun("R42", { kind: "submitted" });
    h.store.addRun({ runId: "R42", issue: 42, workflow: "clarify", started: false });
    await h.bridge.catchUp();
    expect(h.fabro.started).toEqual(["R42"]);
    expect(assignees()).toEqual(["natea"]);
  });

  test("A reply answers a waiting question", async () => {
    await waitingOn([CHOICE]);
    expect(assignees()).toEqual(["alex"]);
    await reply(ALEX, "b");
    expect(h!.fabro.answers).toHaveLength(1);
    expect(assignees()).toEqual(["natea"]);
  });

  test("A draft is published", async () => {
    specRun({ assignees: ["alex"] });
    await h!.watcher.poll();
    expect(h!.github.heads.get("change/add-venue-hours")).toBeDefined();
    expect(assignees()).toEqual(["natea"]);
  });

  test("Triage parks it", async () => {
    finished("triage", "triage", { labels: [], state: "parked", message: "Set aside for now." }, { assignees: ["natea"] });
    await h!.watcher.poll();
    expect(h!.github.labelsOf(42)).toContain("state:parked");
    expect(assignees()).toEqual(["natea"]);
    expect(assigneeWrites()).toEqual([]);
  });

  test("A different issue owner", async () => {
    h = harness({ issueOwner: "intentable-bot" });
    h.github.addIssue(42, ALEX);
    await h.send("issues", payloads.issueOpened(42, ALEX));
    expect(assignees()).toEqual(["intentable-bot"]);
  });
});

describe("issue-assignment: The issue owner holds an issue when the agent can't go on with it", () => {
  test("The agent couldn't start", async () => {
    h = harness();
    h.fabro.fail("start", 422);
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"], assignees: ["alex"] });
    await reply(ALEX, "The calendar page");
    expect(bodies().join()).toContain("couldn't start");
    expect(assignees()).toEqual(["natea"]);
  });

  test("The agent stopped", async () => {
    await waitingOn([CHOICE]);
    expect(assignees()).toEqual(["alex"]);
    h!.fabro.setRun("R1", { kind: "failed", reason: "cancelled" });
    await h!.watcher.poll();
    expect(bodies().at(-1)).toContain("stopped before finishing");
    expect(assignees()).toEqual(["natea"]);
  });

  test("No usable result", async () => {
    finished("clarify", "needs-info", "not json", { assignees: ["alex"] });
    await h!.watcher.poll();
    expect(bodies().at(-1)).toContain("gave no result it could use");
    expect(assignees()).toEqual(["natea"]);
  });

  test("A draft that can't be published", async () => {
    specRun({ assignees: ["alex"] });
    h!.github.heads.set("change/add-venue-hours", "abc");
    await h!.watcher.poll();
    expect(bodies().at(-1)).toContain("couldn't be published");
    expect(assignees()).toEqual(["natea"]);
  });

  test("A suggested step refused", async () => {
    finished("clarify", "needs-info", { labels: [], state: "parked", message: "Set aside." }, { assignees: ["alex"] });
    await h!.watcher.poll();
    expect(h!.github.labelsOf(42)).toEqual(["state:needs-info"]);
    expect(bodies().at(-1)).toContain("wasn't taken");
    expect(assignees()).toEqual(["natea"]);
  });

  test("An answer that can't be taken", async () => {
    await waitingOn([CHOICE]);
    h!.fabro.setAnswerStatus(400);
    await reply(ALEX, "a");
    expect(bodies().at(-1)).toContain("couldn't take that answer");
    expect(assignees()).toEqual(["natea"]);
  });

  test("A question that's gone", async () => {
    await waitingOn([CHOICE]);
    h!.fabro.runs.get("R1")!.questions = [];
    await reply(ALEX, "a");
    expect(bodies().at(-1)).toContain("no longer needs an answer");
    expect(assignees()).toEqual(["natea"]);

    await waitingOn([CHOICE]);
    h!.fabro.setAnswerStatus(409);
    await reply(ALEX, "a");
    expect(bodies().at(-1)).toContain("no longer needs an answer");
    expect(assignees()).toEqual(["natea"]);
  });

  test("A question only Nate can answer", async () => {
    await waitingOn([{ id: "q-9", text: "Pick any", question_type: "multi_select", options: [{ key: "a", label: "A" }], allow_freeform: false }], {
      assignees: ["alex"],
    });
    expect(bodies()).toEqual([expect.stringContaining("The agent has a question Nate will answer in Fabro.")]);
    expect(assignees()).toEqual(["natea"]);
  });
});

describe("issue-assignment: The submitter holds an issue when it needs clarification", () => {
  test("Triage asks a question", async () => {
    finished("triage", "triage", { labels: ["clarity:2"], state: "needs-info", message: "Which page should this appear on?" }, { assignees: ["natea"] });
    await h!.watcher.poll();
    expect(assignees()).toEqual(["alex"]);
    const { assigned, posted } = order("Which page should this appear on?");
    expect(assigned).toBeGreaterThanOrEqual(0);
    expect(assigned).toBeLessThan(posted);
  });

  test("Clarify asks again", async () => {
    finished("clarify", "needs-info", { labels: [], state: "needs-info", message: "And which week?" }, { assignees: ["natea"] });
    await h!.watcher.poll();
    expect(h!.github.labelsOf(42)).toEqual(["state:needs-info"]);
    expect(assignees()).toEqual(["alex"]);
  });

  test("A spec run sends it back", async () => {
    specRun({ user: MARK_AR, assignees: ["natea"], result: { state: "needs-info", labels: ["clarity:3"], message: "Which venues?" } });
    await h!.watcher.poll();
    expect(h!.github.labelsOf(42)).toContain("state:needs-info");
    expect(assignees()).toEqual(["sam"]);
  });

  test("A run waits on a question", async () => {
    await waitingOn([CHOICE], { assignees: ["natea"] });
    expect(assignees()).toEqual(["alex"]);
    const { assigned, posted } = order("Where should the list appear?");
    expect(assigned).toBeGreaterThanOrEqual(0);
    expect(assigned).toBeLessThan(posted);
  });

  test("A reply that doesn't fit", async () => {
    await waitingOn([CHOICE]);
    const before = assigneeWrites().length;
    await reply(ALEX, "maybe");
    expect(bodies().at(-1)).toContain("one of the letters shown");
    expect(assigneeWrites()).toHaveLength(before);
    expect(assignees()).toEqual(["alex"]);
  });

  test("A question already posted", async () => {
    await waitingOn([CHOICE]);
    h!.github.issues.get(42)!.assignees = [{ login: "casey" }]; // Nate's, by hand
    const before = assigneeWrites().length;
    await h!.watcher.poll();
    expect(assigneeWrites()).toHaveLength(before);
    expect(assignees()).toEqual(["casey"]);
  });

  test("The issue owner submitted it", async () => {
    finished("triage", "triage", { labels: [], state: "needs-info", message: "Which page?" }, { user: NATE, assignees: ["natea"], owner: "Natea" });
    await h!.watcher.poll();
    expect(h!.github.labelsOf(42)).toContain("state:needs-info");
    expect(assignees()).toEqual(["natea"]);
  });
});

describe("issue-assignment: The old holder goes only once the new one is assigned, in the bridge", () => {
  test("Someone GitHub won't assign", async () => {
    finished("triage", "triage", { labels: [], state: "needs-info", message: "Which page?" }, { assignees: ["natea"] });
    h!.github.assign.refuse.add("alex");
    await h!.watcher.poll();
    expect(assignees()).toEqual(["natea"]);
    expect(logged()).toContain("GitHub didn't assign alex to issue 42");
    expect(bodies().at(-1)).toContain("Which page?");
  });

  test("GitHub refuses the change", async () => {
    finished("triage", "triage", { labels: ["clarity:2"], state: "needs-info", message: "Which page?" }, { assignees: ["natea"] });
    h!.github.assign.failAdd = 500;
    await h!.watcher.poll();
    expect(logged()).toContain("assigning issue 42 to its submitter failed");
    expect(h!.github.labelsOf(42).sort()).toEqual(["clarity:2", "state:needs-info"]);
    expect(bodies().at(-1)).toContain("Which page?");
  });
});

describe("issue-assignment: Catch-up assigns only issues with nobody", () => {
  test("Issues from before this change", async () => {
    h = harness();
    h.github.addIssue(9, ALEX, { labels: ["state:spec-review"] });
    h.store.claimSpec(9); // its spec run is long done
    await h.bridge.catchUp();
    expect(assignees(9)).toEqual(["natea"]);
  });

  test("A question waiting", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:spec-review"] });
    h.store.claimSpec(42);
    h.store.addRun({ runId: "S1", issue: 42, workflow: "spec" });
    h.store.addQuestion({ runId: "S1", questionId: "ask#1", issue: 42, commentId: 1 });
    await h.bridge.catchUp();
    expect(assignees()).toEqual(["alex"]);
  });

  test("Waiting on the submitter", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"], comments: [{ user: NATE, body: `Which page?\n${MARKER}` }] });
    await h.bridge.catchUp();
    expect(h.starts()).toEqual([]);
    expect(assignees()).toEqual(["alex"]);
  });

  test("A run still going", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, { labels: ["state:needs-info"] });
    h.store.addRun({ runId: "R1", issue: 42, workflow: "clarify" });
    await h.bridge.catchUp();
    expect(assignees()).toEqual(["natea"]);
  });

  test("Assigned by hand", async () => {
    h = harness();
    h.github.addIssue(9, ALEX, { labels: ["state:spec-review"], assignees: ["casey"] });
    h.store.claimSpec(9);
    await h.bridge.catchUp();
    expect(assignees(9)).toEqual(["casey"]);
    expect(assigneeWrites()).toEqual([]);
  });

  test("Parked, sub-issues and pull requests", async () => {
    h = harness();
    h.github.addIssue(5, ALEX, { labels: ["state:parked"] });
    h.github.addIssue(101, NATE, { labels: ["state:triage"] });
    h.store.addTaskIssue("add-venue-hours", "1", 101, 5101);
    h.github.addIssue(60, ALEX, { labels: ["state:triage"], pullRequest: true });
    await h.bridge.catchUp();
    expect(assigneeWrites()).toEqual([]);
  });

  test("a reply caught up starts clarify, and the issue owner keeps it", async () => {
    h = harness();
    h.github.addIssue(42, ALEX, {
      labels: ["state:needs-info"],
      comments: [
        { user: NATE, body: `Which page?\n${MARKER}` },
        { user: ALEX, body: "The calendar page" },
      ],
    });
    await h.bridge.catchUp();
    expect(h.starts().map((s) => s.workflow)).toEqual(["clarify"]);
    expect(assignees()).toEqual(["natea"]);
    expect(assigneeWrites().map((c) => c.method)).toEqual(["POST"]); // assigned once, at the start
  });

  test("assigns with no task tracker too", async () => {
    h = harness({ tracker: false });
    h.github.addIssue(9, ALEX, { labels: ["state:spec-review"] });
    h.store.claimSpec(9);
    await h.bridge.catchUp();
    expect(assignees(9)).toEqual(["natea"]);
  });
});

describe("issue-assignment: Who holds it from building on comes later", () => {
  test("a build run that stops leaves the assignees as they are", async () => {
    h = harness();
    h.github.addIssue(14, ALEX, { labels: ["state:building"], assignees: ["alex"] });
    h.store.addRun({ runId: "B1", issue: 14, workflow: "build" });
    h.fabro.setRun("B1", { kind: "failed", reason: "cancelled" });
    await h.watcher.poll();
    expect(bodies(14).at(-1)).toContain("stopped before finishing");
    expect(assigneeWrites()).toEqual([]);
  });
});
