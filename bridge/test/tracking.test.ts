import { afterEach, describe, expect, test } from "bun:test";
import type { PublishedDraft } from "../src/store";
import { parseTasks } from "../src/tasks";
import { cleanTaskLine, TaskTracker } from "../src/tracking";
import { GitHub } from "../src/github";
import { harness, HEAD_SHA } from "./kit/harness";
import { payloads, ALEX } from "./kit/payloads";

let h: ReturnType<typeof harness>;
afterEach(() => h?.stop());

const CHANGE = "add-venue-list";
const BRANCH = `change/${CHANGE}`;
const TASKS_PATH = `openspec/changes/${CHANGE}/tasks.md`;
const G2 = `Confirm proposal ${CHANGE} (G2)`;
const TWO_GROUPS = "## 1. The list\n\n- [x] 1.1 Add it\n- [ ] 1.2 Test it\n\n## 2. The page\n\n- [ ] 2.1 Add the page\n";

/** Issue 9 with a published draft of add-venue-list, and that many of its own commits. */
function draft(opts: { tasks?: string | null; commits?: string[] } = {}) {
  h = harness();
  h.github.addIssue(9, ALEX, { labels: ["state:spec-review"] });
  h.store.claimSpec(9);
  h.store.addRun({ runId: "S1", issue: 9, workflow: "spec", targetSha: HEAD_SHA });
  h.store.finishRun("S1");
  h.store.setChange("S1", CHANGE);
  h.github.compares.set(`${HEAD_SHA}...${BRANCH}`, opts.commits ?? [`Draft proposal ${CHANGE}`, G2]);
  if (opts.tasks !== null) h.github.files[TASKS_PATH] = opts.tasks ?? TWO_GROUPS;
}

const push = (delivery?: string) => h.send("push", payloads.push(`refs/heads/${BRANCH}`), { delivery });
const sub = (group: string) => {
  const row = h.store.taskIssues(CHANGE).find((r) => r.group === group);
  if (!row) throw new Error(`no sub-issue for group ${group}`);
  return h.github.issues.get(row.issue) as unknown as { number: number; title: string; body: string; state: string; state_reason?: string; parent_issue_url?: string };
};
const writes = () => h.github.calls.filter((c) => c.method !== "GET" && c.path.includes("/issues"));

describe("issue-task-tracking: Tasks are read from tasks.md", () => {
  test("Groups and tasks", () => {
    const groups = parseTasks("## 1. The list\n\n- [x] 1.1 Add it\n- [ ] 1.2 Test it\n");
    expect(groups).toHaveLength(1);
    expect(groups[0].number).toBe("1");
    expect(groups[0].title).toBe("The list");
    expect(groups[0].tasks.map((t) => t.done)).toEqual([true, false]);
  });

  test("Indented lines", () => {
    const [group] = parseTasks("## 1. The list\n\n- [ ] 1.2 Test it\n  with care\n- [ ] 1.3 Ship\n");
    expect(group.tasks[0].lines).toEqual(["- [ ] 1.2 Test it", "  with care"]);
    expect(group.tasks).toHaveLength(2);
  });

  test("A checkbox that doesn't match", () => {
    const logs: string[] = [];
    const [group] = parseTasks("## 1. The list\n\n- [x] finish up\n- [ ] 1.1 Real\n", (m) => logs.push(m));
    expect(group.tasks).toHaveLength(1);
    expect(logs.join()).toContain("finish up");
  });

  test("Another heading", () => {
    const groups = parseTasks("## 4. Build\n\n- [x] 4.1 One\n\n## 4b. More\n\n- [x] 4b.1 Two\n\n## Follow-up\n\n- a plain bullet\n- [ ] 9.9 not in a group\n");
    expect(groups.map((g) => g.number)).toEqual(["4", "4b"]);
    expect(groups.map((g) => g.tasks.length)).toEqual([1, 1]);
  });

  test("A group with no tasks", async () => {
    draft({ tasks: "## 1. Empty\n\n## 2. Done\n\n- [x] 2.1 Yes\n" });
    await push();
    expect(sub("1").state).toBe("open");
    expect(sub("2").state).toBe("closed");
  });

  test("Nothing to read", async () => {
    draft({ tasks: null });
    await push();
    expect(writes()).toEqual([]);
    expect(h.logs.join()).toContain("no task groups");
    h.github.files[TASKS_PATH] = "# Tasks\n\nNothing here yet.\n";
    await push();
    expect(writes()).toEqual([]);
  });
});

describe("issue-task-tracking: Each task group gets a sub-issue", () => {
  test("Sub-issues created", async () => {
    draft();
    await push();
    expect(h.store.taskIssues(CHANGE).map((r) => r.group).sort()).toEqual(["1", "2"]);
    expect(sub("1").parent_issue_url).toContain("/issues/9");
    expect(sub("2").parent_issue_url).toContain("/issues/9");
    const attach = h.github.callsTo("POST", /\/issues\/9\/sub_issues$/)[0];
    expect((attach.body as { sub_issue_id: number }).sub_issue_id).toBe(sub("1").number + 5000);
    expect(h.starts()).toEqual([]);
  });

  test("A draft not yet confirmed", async () => {
    draft({ commits: [`Draft proposal ${CHANGE}`] });
    h.github.files[TASKS_PATH] = TWO_GROUPS;
    await push();
    expect(writes()).toEqual([]);
    h.github.compares.set(`${HEAD_SHA}...${BRANCH}`, [`Draft proposal ${CHANGE}`, "Confirm proposal add-venue-list (G2) later", `x ${G2}`, "Confirm proposal add-spec-workflow (G2)"]);
    await push();
    expect(writes()).toEqual([]);
  });

  test("G2 far down the branch", async () => {
    draft({ commits: [G2, ...Array.from({ length: 250 }, (_, i) => `Work ${i}`)].reverse() });
    await push();
    expect(h.store.taskIssues(CHANGE)).toHaveLength(2);
  });

  test("Created once", async () => {
    draft();
    await push();
    h.github.compares.clear();
    await push();
    expect(h.github.callsTo("POST", /\/issues$/)).toHaveLength(2);
  });

  test("Attaching fails", async () => {
    draft({ tasks: "## 1. The list\n\n- [ ] 1.1 Add it\n" });
    h.github.tracked.failAttach = 403;
    await push();
    expect(h.store.taskIssues(CHANGE)).toHaveLength(1);
    expect(sub("1").parent_issue_url).toBeNull();
    expect(h.logs.join()).toContain("403");
    h.github.tracked.failAttach = 0;
    await push();
    expect(h.github.callsTo("POST", /\/issues$/)).toHaveLength(1);
    expect(sub("1").parent_issue_url).toContain("/issues/9");
  });

  test("Two pushes at once", async () => {
    draft();
    const gh = new GitHub("t", h.github.url);
    const tracker = new TaskTracker({ github: gh, store: h.store, log: () => {} });
    const d: PublishedDraft = { change: CHANGE, issue: 9, targetSha: HEAD_SHA };
    const first = tracker.sync(d);
    const second = tracker.sync(d);
    h.github.files[TASKS_PATH] = TWO_GROUPS.replace("- [ ] 1.2", "- [x] 1.2");
    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(h.github.callsTo("POST", /\/issues$/)).toHaveLength(2);
    expect(sub("1").state).toBe("closed");
    expect(sub("1").body).toContain("- [x] 1.2");
  });

  test("A rejected sync doesn't block the queue", async () => {
    draft();
    h.github.compares.clear();
    h.github.route(`GET /repos/natea/newenglandmusic/compare/(.+)`, () => new Response("{}", { status: 500 }));
    const tracker = new TaskTracker({ github: new GitHub("t", h.github.url), store: h.store, log: () => {} });
    const d: PublishedDraft = { change: CHANGE, issue: 9, targetSha: HEAD_SHA };
    expect(await tracker.sync(d)).toBe(false);
    h.github.route(`GET /repos/natea/newenglandmusic/compare/(.+)`, () => ({ commits: [{ commit: { message: G2 } }] }));
    expect(await tracker.sync(d)).toBe(true);
    expect(h.store.taskIssues(CHANGE)).toHaveLength(2);
  });
});

describe("issue-task-tracking: What a sub-issue says", () => {
  test("A group title with nothing left", async () => {
    draft({ tasks: "## 1. ***\n\n- [ ] 1.1 Add it\n" });
    await push();
    expect(sub("1").title).toBe(`Group 1 (${CHANGE})`);
  });

  test("Title and body", async () => {
    draft();
    await push();
    expect(sub("1").title).toBe(`The list (${CHANGE})`);
    const body = sub("1").body;
    expect(body).toContain("#9");
    expect(body).toContain(`https://natea.github.io/newenglandmusic/changes/${CHANGE}/#/changes/${CHANGE}`);
    expect(body).toContain("- [x] 1.1 Add it\n- [ ] 1.2 Test it");
    expect(body).toContain("overwritten");
    expect(body).toContain("Questions go on #9");
    expect(body.endsWith("<!-- intentable-bridge -->")).toBe(true);
  });

  test("Agent text in a body", () => {
    const line = cleanTaskLine("- [ ] 1.1 Ask @alex about #9 at https://x.example/a or www.x.example <!-- hide");
    expect(line).not.toMatch(/@alex|#9|x\.example|<!--/);
    expect(line).toContain("1.1 Ask");
  });

  test("Other task text stays as written", () => {
    const line = "- [ ] 1.2 Edit `core/views/venue_list.py` for /venues/<slug> (and \"more\") | *now*";
    expect(cleanTaskLine(line)).toBe(line);
  });
});

describe("issue-task-tracking: Sub-issues follow tasks.md", () => {
  test("A task is ticked", async () => {
    draft();
    await push();
    h.github.files[TASKS_PATH] = "## 1. The list\n\n- [x] 1.1 Add it\n- [x] 1.2 Test it\n- [ ] 1.3 More\n\n## 2. The page\n\n- [ ] 2.1 Add the page\n";
    await push();
    expect(sub("1").body).toContain("- [x] 1.2 Test it");
    expect(sub("1").state).toBe("open");
  });

  test("A group is finished", async () => {
    draft();
    await push();
    h.github.files[TASKS_PATH] = TWO_GROUPS.replace("- [ ] 1.2", "- [x] 1.2");
    await push();
    expect(sub("1").state).toBe("closed");
    expect(sub("1").state_reason).toBe("completed");
  });

  test("A task is unticked", async () => {
    draft({ tasks: TWO_GROUPS.replace("- [ ] 1.2", "- [x] 1.2") });
    await push();
    expect(sub("1").state).toBe("closed");
    h.github.files[TASKS_PATH] = TWO_GROUPS;
    await push();
    expect(sub("1").state).toBe("open");
    expect(sub("1").body).toContain("- [ ] 1.2 Test it");
  });

  test("Groups change", async () => {
    draft({ tasks: "## 1. A\n\n- [ ] 1.1 x\n\n## 3. C\n\n- [ ] 3.1 z\n" });
    await push();
    const third = sub("3").number;
    h.github.files[TASKS_PATH] = "## 1. A\n\n- [ ] 1.1 x\n\n## 5. E\n\n- [ ] 5.1 y\n";
    await push();
    expect(sub("5").state).toBe("open");
    const removed = h.github.issues.get(third) as unknown as { state: string; state_reason: string };
    expect(removed.state).toBe("closed");
    expect(removed.state_reason).toBe("not_planned");
  });

  test("A group is renamed", async () => {
    draft();
    await push();
    const number = sub("2").number;
    h.github.files[TASKS_PATH] = TWO_GROUPS.replace("The page", "The venue page");
    await push();
    expect(sub("2").number).toBe(number);
    expect(sub("2").title).toBe(`The venue page (${CHANGE})`);
  });

  test("A push that leaves tasks.md alone", async () => {
    draft();
    await push();
    sub("2").body = "someone edited this";
    const before = writes().length;
    await push();
    const after = writes().slice(before);
    expect(after).toHaveLength(1);
    expect(after[0].path).toEndWith(`/issues/${sub("2").number}`);
  });

  test("Tasks moved to the archive", async () => {
    draft();
    await push();
    delete h.github.files[TASKS_PATH];
    h.github.files[`openspec/changes/archive/2026-11-09-add-venue-list/tasks.md`] = TWO_GROUPS.replace("- [ ] 1.2", "- [x] 1.2");
    // a change whose name only ends the same way doesn't match
    h.github.files[`openspec/changes/archive/2026-11-09-more-add-venue-list/tasks.md`] = "## 1. Other\n\n- [ ] 1.1 Not this\n";
    await push();
    expect(sub("1").state).toBe("closed");
    expect(sub("1").title).toBe(`The list (${CHANGE})`);
  });

  test("A sub-issue deleted by hand", async () => {
    draft();
    await push();
    h.github.tracked.gone.add(sub("1").number);
    h.github.files[TASKS_PATH] = TWO_GROUPS.replace("- [ ] 2.1", "- [x] 2.1");
    await push();
    expect(h.logs.join()).toContain("410");
    expect(sub("2").state).toBe("closed");
  });

  test("Another branch", async () => {
    draft();
    await h.send("push", payloads.push("refs/heads/main"));
    await h.send("push", payloads.push("refs/heads/change/nobody-published-this"));
    await h.send("push", payloads.push("refs/tags/change/add-venue-list"));
    expect(h.github.calls).toEqual([]);
  });

  test("A box ticked by hand", async () => {
    draft();
    await push();
    sub("1").body = sub("1").body.replace("- [ ] 1.2", "- [x] 1.2");
    await push();
    expect(sub("1").body).toContain("- [ ] 1.2 Test it");
  });
});

describe("issue-task-tracking: A sync doesn't write what hasn't changed", () => {
  test("Nothing changed for a group", async () => {
    draft();
    await push();
    const before = writes().length;
    h.github.files[TASKS_PATH] = TWO_GROUPS.replace("Add the page", "Add the venue page");
    await push();
    const after = writes().slice(before);
    expect(after).toHaveLength(1);
    expect(after[0].path).toEndWith(`/issues/${sub("2").number}`);
    await push();
    expect(writes().length).toBe(before + 1);
  });
});

describe("issue-intake: Each delivery is handled once", () => {
  test("Redelivery after a failed sync", async () => {
    draft();
    h.github.tracked.failCreate = 500;
    await push("d-1");
    expect(h.store.taskIssues(CHANGE)).toEqual([]);
    h.github.tracked.failCreate = 0;
    await push("d-1");
    expect(h.store.taskIssues(CHANGE)).toHaveLength(2);
    const before = h.github.callsTo("POST", /\/issues$/).length;
    await push("d-1");
    expect(h.github.callsTo("POST", /\/issues$/)).toHaveLength(before);
  });

  test("Redelivery after the compare answered 500", async () => {
    draft();
    h.github.route(`GET /repos/natea/newenglandmusic/compare/(.+)`, () => new Response("{}", { status: 500 }));
    await push("d-2");
    h.github.route(`GET /repos/natea/newenglandmusic/compare/(.+)`, () => ({ commits: [{ commit: { message: G2 } }] }));
    await push("d-2");
    expect(h.store.taskIssues(CHANGE)).toHaveLength(2);
  });
});

describe("issue-task-tracking: Missed syncs are caught up on start", () => {
  test("Push while the bridge was down", async () => {
    draft();
    await push();
    h.github.files[TASKS_PATH] = TWO_GROUPS.replace("- [ ] 1.2", "- [x] 1.2");
    await h.bridge.catchUp();
    expect(sub("1").state).toBe("closed");
  });

  test("Confirmed while the bridge was down", async () => {
    draft();
    await h.bridge.catchUp();
    expect(h.store.taskIssues(CHANGE)).toHaveLength(2);
    expect(h.starts()).toEqual([]);
  });

  test("GitHub refuses a sync", async () => {
    draft();
    h.github.addIssue(11, ALEX, { labels: ["state:spec-review"] });
    h.store.addRun({ runId: "S2", issue: 11, workflow: "spec", targetSha: HEAD_SHA });
    h.store.finishRun("S2");
    h.store.setChange("S2", "add-about-page");
    h.store.claimSpec(11);
    h.github.files["openspec/changes/add-about-page/tasks.md"] = "## 1. About\n\n- [ ] 1.1 Page\n";
    h.github.route("GET /repos/natea/newenglandmusic/compare/(.+)", (_c, m) =>
      m[1].includes("add-venue-list") ? new Response("{}", { status: 500 }) : { commits: [{ commit: { message: "Confirm proposal add-about-page (G2)" } }] },
    );
    await h.bridge.catchUp();
    expect(h.logs.join()).toContain("500");
    expect(h.store.taskIssues("add-about-page")).toHaveLength(1);
  });

  test("A closed issue's draft isn't synced", async () => {
    draft();
    h.github.issues.get(9)!.state = "closed";
    h.github.route("GET /repos/natea/newenglandmusic/issues", () => []);
    await h.bridge.catchUp();
    expect(h.store.taskIssues(CHANGE)).toEqual([]);
  });
});
