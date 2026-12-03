import { Database } from "bun:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { Store } from "../src/store";

describe("store", () => {
  test("claims each delivery once, and can forget one", () => {
    const store = new Store(":memory:");
    expect(store.claimDelivery("d1")).toBe(true);
    expect(store.claimDelivery("d1")).toBe(false);
    store.forgetDelivery("d1");
    expect(store.claimDelivery("d1")).toBe(true);
  });

  test("tracks unfinished runs per issue", () => {
    const store = new Store(":memory:");
    store.addRun({ runId: "r1", issue: 42, workflow: "triage" });
    expect(store.hasUnfinishedRun(42)).toBe(true);
    expect(store.hasUnfinishedRun(43)).toBe(false);
    expect(store.unfinishedRuns()).toEqual([
      { runId: "r1", issue: 42, workflow: "triage", finished: false, targetSha: null, change: null },
    ]);
    store.finishRun("r1");
    expect(store.hasUnfinishedRun(42)).toBe(false);
  });

  test("posts each question once and answers the oldest first", () => {
    const store = new Store(":memory:");
    expect(store.addQuestion({ runId: "r1", questionId: "q-1", issue: 42, commentId: 100 })).toBe(true);
    expect(store.addQuestion({ runId: "r1", questionId: "q-1", issue: 42, commentId: 101 })).toBe(false);
    store.addQuestion({ runId: "r1", questionId: "q-2", issue: 42, commentId: 102 });
    expect(store.openQuestion(42)).toEqual({ runId: "r1", questionId: "q-1" });
    store.markAnswered("r1", "q-1");
    expect(store.openQuestion(42)).toEqual({ runId: "r1", questionId: "q-2" });
  });

  test("handles each comment once", () => {
    const store = new Store(":memory:");
    expect(store.claimComment(7)).toBe(true);
    expect(store.claimComment(7)).toBe(false);
  });

  test("pins the first account seen under an intake login, ignoring case", () => {
    const store = new Store(":memory:");
    expect(store.pinIntakeAccount("Alex", 111)).toBe(111);
    expect(store.pinIntakeAccount("alex", 999)).toBe(111);
  });

  test("records an issue's G2 and what its build made of it", () => {
    const store = new Store(":memory:");
    expect(store.approval(14)).toBeNull();
    store.recordApproval({ issue: 14, change: "export-venues-csv", commentId: 77, g2Sha: "g2sha" });
    expect(store.approval(14)).toMatchObject({ change: "export-venues-csv", commentId: 77, g2Sha: "g2sha", buildHead: null, pullRequest: null });
    store.setBuildHead(14, "headsha");
    store.setPullRequest(14, 31);
    expect(store.approval(14)).toMatchObject({ buildHead: "headsha", pullRequest: 31 });
  });

  test("claims one build attempt per issue until it is cleared", () => {
    const store = new Store(":memory:");
    expect(store.claimBuild(14)).toBe(true);
    expect(store.claimBuild(14)).toBe(false);
    expect(store.hasBuildAttempt(14)).toBe(true);
    expect(store.buildAttemptsWithoutRun()).toEqual([14]);
    store.addRun({ runId: "b1", issue: 14, workflow: "build" });
    expect(store.buildAttemptsWithoutRun()).toEqual([]);
    expect(store.latestBuildRun(14)?.runId).toBe("b1");
    store.clearBuild(14);
    expect(store.hasBuildAttempt(14)).toBe(false);
  });

  test("a build run never counts as the issue's published draft", () => {
    const store = new Store(":memory:");
    store.addRun({ runId: "s1", issue: 14, workflow: "spec" });
    store.setChange("s1", "export-venues-csv");
    store.addRun({ runId: "b1", issue: 14, workflow: "build" });
    expect(store.publishedChange(14)).toBe("export-venues-csv");
    expect(store.run("b1")?.change).toBeNull();
  });

  test("keeps its data in a file across reopening", () => {
    const path = `${require("node:os").tmpdir()}/bridge-store-${crypto.randomUUID()}/bridge.db`;
    const first = new Store(path);
    first.claimDelivery("d1");
    first.recordApproval({ issue: 14, change: "export-venues-csv", commentId: 77, g2Sha: "g2sha" });
    first.claimBuild(14);
    first.close();
    const second = new Store(path);
    expect(second.claimDelivery("d1")).toBe(false);
    expect(second.approval(14)?.g2Sha).toBe("g2sha");
    expect(second.hasBuildAttempt(14)).toBe(true);
  });

  test("migrates an older database, whose runs all count as started", () => {
    const dir = mkdtempSync(join(tmpdir(), "bridge-store-"));
    const path = join(dir, "old.db");
    const old = new Database(path);
    old.exec(`CREATE TABLE runs (run_id TEXT PRIMARY KEY, issue INTEGER NOT NULL, workflow TEXT NOT NULL,
      finished INTEGER NOT NULL DEFAULT 0, started_at TEXT NOT NULL);
      INSERT INTO runs VALUES ('old1', 42, 'triage', 0, '2026-11-01T00:00:00Z');`);
    old.close();
    const store = new Store(path);
    expect(store.unfinishedRuns().map((r) => r.runId)).toEqual(["old1"]);
    expect(store.unstartedRuns()).toEqual([]);
    store.addRun({ runId: "new1", issue: 43, workflow: "triage", started: false });
    expect(store.unstartedRuns().map((r) => r.runId)).toEqual(["new1"]);
    store.markStarted("new1");
    expect(store.unstartedRuns()).toEqual([]);
    store.close();
  });

  test("gains a waiting draft's round and keeps round edits across a reopen", () => {
    const path = join(mkdtempSync(join(tmpdir(), "store-")), "bridge.db");
    const old = new Database(path);
    // waiting_drafts as the store made it before keep-sketch-rounds
    old.exec(`CREATE TABLE waiting_drafts (run_id TEXT PRIMARY KEY, issue INTEGER NOT NULL, body TEXT NOT NULL, plain_body TEXT NOT NULL,
      urls TEXT NOT NULL, published_at TEXT NOT NULL, expect TEXT, change TEXT, offered TEXT);
      INSERT INTO waiting_drafts VALUES ('rev0', 26, 'b', 'p', '[]', '2026-11-11T19:12:00Z', NULL, 'x', '["c"]');`);
    old.close();
    let store = new Store(path);
    expect(store.waitingDrafts()[0]).toMatchObject({ runId: "rev0", round: null, roundComment: null });
    store.addWaitingDraft({ runId: "rev1", issue: 26, body: "b", plainBody: "p", urls: [], change: "x", offered: ["c"], round: 2, roundComment: 8800 });
    store.addRoundEdit({ commentId: 8800, issue: 26, change: "x", round: 1, revisionUrl: "u" });
    store.close();
    store = new Store(path);
    expect(store.waitingDrafts().find((d) => d.runId === "rev1")).toMatchObject({ round: 2, roundComment: 8800 });
    expect(store.roundEdits()).toMatchObject([{ commentId: 8800, issue: 26, change: "x", round: 1, revisionUrl: "u" }]);
    store.removeRoundEdit(8800);
    expect(store.roundEdits()).toEqual([]);
    store.close();
    const fresh = new Store(":memory:");
    fresh.addWaitingDraft({ runId: "rev1", issue: 26, body: "b", plainBody: "p", urls: [], round: 2, roundComment: 8800 });
    expect(fresh.waitingDrafts()[0]).toMatchObject({ round: 2, roundComment: 8800 });
  });

  test("gains a run's retry flag and feedback's moved flag, and keeps them across a reopen", () => {
    const path = join(mkdtempSync(join(tmpdir(), "store-")), "bridge.db");
    const old = new Database(path);
    // runs and feedback as the store made them before catch-missed-feedback
    old.exec(`CREATE TABLE runs (run_id TEXT PRIMARY KEY, issue INTEGER NOT NULL, workflow TEXT NOT NULL,
      finished INTEGER NOT NULL DEFAULT 0, started_at TEXT NOT NULL, started INTEGER NOT NULL DEFAULT 1,
      target_sha TEXT, change TEXT, revision INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE feedback (comment_id INTEGER PRIMARY KEY, issue INTEGER NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL,
      run_id TEXT, received_at TEXT NOT NULL);
      INSERT INTO runs (run_id, issue, workflow, started_at, revision) VALUES ('rev1', 26, 'spec', '2026-11-11T19:12:00Z', 1);
      INSERT INTO feedback VALUES (6801, 26, 'natea', 'bandcamp?', 'rev1', '2026-11-11T19:06:00Z');`);
    old.close();
    let store = new Store(path);
    expect(store.run("rev1")?.retry).toBeUndefined();
    expect(store.reopenFeedback("rev1", true)).toBe(1);
    expect(store.pendingAfterMove(26)).toBe(true);
    store.addRun({ runId: "rev2", issue: 26, workflow: "spec", revision: true, retry: true });
    store.close();
    store = new Store(path);
    expect(store.run("rev2")?.retry).toBe(true);
    expect(store.pendingAfterMove(26)).toBe(true);
    store.answerFeedback([6801], "rev2");
    expect(store.pendingAfterMove(26)).toBe(false);
    expect(store.feedbackOf("rev2").map((f) => f.commentId)).toEqual([6801]);
    store.close();
  });

  test("gains the merge commit on approvals, and finds a G2 by pull request or change", () => {
    const path = join(mkdtempSync(join(tmpdir(), "store-")), "bridge.db");
    const old = new Database(path);
    // approvals as the store made them before add-delivery-board
    old.exec(`CREATE TABLE approvals (issue INTEGER PRIMARY KEY, change TEXT NOT NULL, comment_id INTEGER NOT NULL, g2_sha TEXT NOT NULL,
      build_head TEXT, pull_request INTEGER, approved_at TEXT NOT NULL);
      INSERT INTO approvals VALUES (25, 'enrich-artists-daily', 1, 'g2sha', 'head', 38, '2026-11-11T15:00:00Z');`);
    old.close();
    let store = new Store(path);
    expect(store.approval(25)?.mergeSha).toBeNull();
    expect(store.approvalByPullRequest(38)?.issue).toBe(25);
    expect(store.approvalByChange("enrich-artists-daily")?.issue).toBe(25);
    store.setMergeSha(25, "f6fc2f1");
    store.close();
    store = new Store(path);
    expect(store.approval(25)?.mergeSha).toBe("f6fc2f1");
    expect(store.approvalByPullRequest(99)).toBeNull();
    store.close();
  });

  test("keeps feedback, picks and draft states across a reopened database", () => {
    const path = join(mkdtempSync(join(tmpdir(), "store-")), "bridge.db");
    let store = new Store(path);
    expect(store.addFeedback(26, { id: 1, author: "natea", body: "play the video" })).toBe(true);
    expect(store.addFeedback(26, { id: 1, author: "natea", body: "play the video" })).toBe(false);
    store.addFeedback(26, { id: 2, author: "alex", body: "bigger cards" });
    store.setPick({ issue: 26, letter: "a", commentId: 3, head: "h1", afterG2: false });
    store.setPick({ issue: 26, letter: "c", commentId: 4, head: "h2", afterG2: true });
    store.setDraftState({ change: "x", issue: 26, labels: ["needs-design"], offered: ["a", "b", "c"] });
    store.setDraftState({ change: "x", issue: 26, commentId: 99, offered: ["c"] });
    store.addRun({ runId: "rev1", issue: 26, workflow: "spec", revision: true });
    store.close();
    store = new Store(path);
    expect(store.pendingFeedback(26).map((f) => f.commentId)).toEqual([1, 2]);
    expect(store.issuesWithPendingFeedback()).toEqual([26]);
    store.answerFeedback([1, 2], "rev1");
    expect(store.pendingFeedback(26)).toEqual([]);
    expect(store.feedbackOf("rev1").map((f) => f.author)).toEqual(["natea", "alex"]);
    // a later pick replaces the earlier one
    expect(store.pick(26)).toEqual({ issue: 26, letter: "c", commentId: 4, head: "h2", afterG2: true });
    store.clearPick(26);
    expect(store.pick(26)).toBeNull();
    // fields left out keep their value
    expect(store.draftState("x")).toEqual({ change: "x", issue: 26, head: null, labels: ["needs-design"], offered: ["c"], commentId: 99 });
    expect(store.run("rev1")?.revision).toBe(true);
    store.close();
  });

  test("a revision run never becomes the published draft", () => {
    const store = new Store(":memory:");
    store.addRun({ runId: "spec1", issue: 26, workflow: "spec", targetSha: "base" });
    store.setChange("spec1", "x");
    store.addRun({ runId: "rev1", issue: 26, workflow: "spec", targetSha: "draft1", revision: true });
    expect(store.draftRun(26)?.runId).toBe("spec1");
    expect(store.publishedDraft("x")?.targetSha).toBe("base");
  });

  test("a waiting draft carries what a revision's comment waits for", () => {
    const store = new Store(":memory:");
    store.addWaitingDraft({ runId: "rev1", issue: 26, body: "b", plainBody: "p", urls: ["u"], expect: { "u/c.html": "text" }, change: "x", offered: ["c"] });
    expect(store.hasWaitingDraft(26)).toBe(true);
    expect(store.waitingDrafts()[0]).toMatchObject({ expect: { "u/c.html": "text" }, change: "x", offered: ["c"] });
    store.removeWaitingDraft("rev1");
    expect(store.hasWaitingDraft(26)).toBe(false);
  });
});
