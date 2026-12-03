import { afterEach, describe, expect, test } from "bun:test";
import { DELIVERY_REPLIES } from "../src/delivery";
import { HEAD_SHA, harness } from "./kit/harness";
import { NATE } from "./kit/payloads";

const REPO = "/repos/natea/newenglandmusic";
const SITE = "https://newenglandmusic.onrender.com";
const ENV = "main - newenglandmusic";
let h: ReturnType<typeof harness> | undefined;
afterEach(() => h?.stop());

type Pull = { number: number; state: "open" | "closed"; merged: boolean; merge_commit_sha: string | null; head: { ref: string } };

/**
 * Issue 25 confirmed and built: its change enrich-artists-daily has pull request #38. `pulls`
 * answers GET /pulls/<n>; `deploys` are the environment's deployments, newest first, each with
 * its latest status. The merge f6fc2f1 and the later deploy 8877aa3 are commits on main.
 */
function shipped(opts: { state?: string; pull?: Partial<Pull>; deploys?: { sha: string; state: string; environment?: string }[] } = {}) {
  h = harness();
  const pulls = new Map<number, Pull>([
    [38, { number: 38, state: "open", merged: false, merge_commit_sha: null, head: { ref: "change/enrich-artists-daily" }, ...opts.pull }],
  ]);
  h.github.addIssue(25, NATE, { labels: ["type:feature", `state:${opts.state ?? "awaiting-merge"}`] });
  h.store.recordApproval({ issue: 25, change: "enrich-artists-daily", commentId: 1, g2Sha: "g2sha" });
  h.store.setPullRequest(25, 38);
  h.github.commit("f6fc2f1", HEAD_SHA, { message: "Merge pull request #38" });
  h.github.commit("8877aa3", "f6fc2f1", { message: "Merge pull request #37" });
  h.github.commit("e48236f", HEAD_SHA, { message: "Merge pull request #33" });
  const deploys = opts.deploys ?? [];
  h.github.route(`GET ${REPO}/pulls/(\\d+)`, (_c, m) => pulls.get(Number(m[1])) ?? new Response("{}", { status: 404 }));
  h.github.route(`GET ${REPO}/deployments`, (c) =>
    deploys.map((d, i) => ({ id: i + 1, sha: d.sha, environment: d.environment ?? ENV })).filter((d) => d.environment === c.query.get("environment")),
  );
  h.github.route(`GET ${REPO}/deployments/(\\d+)/statuses`, (_c, m) => {
    const d = deploys[Number(m[1]) - 1];
    return [{ state: d.state, environment_url: d.environment?.startsWith("preview-pr-") ? PREVIEW : SITE }];
  });
  return { pulls, deploys };
}

const labels = () => h!.github.labelsOf(25);
const bodies = () => h!.github.commentsOf(25).map((c) => c.body);
const issueState = () => (h!.github.issues.get(25) as { state?: string }).state ?? "open";
const merge = (pulls: Map<number, Pull>, number = 38, sha = "f6fc2f1") => pulls.set(number, { ...pulls.get(number)!, state: "closed", merged: true, merge_commit_sha: sha });
const closed = (number: number) => ({ action: "closed", number, pull_request: { number, head: { ref: "change/enrich-artists-daily" } }, repository: { full_name: "natea/newenglandmusic" } });
const PREVIEW = "https://preview-pr-38-abc.a.run.app";
const previewUp = (number = 38, state = "success") => ({
  deployment: { sha: "headsha", environment: `preview-pr-${number}` },
  deployment_status: { state, environment_url: PREVIEW },
  repository: { full_name: "natea/newenglandmusic" },
});
const deployed = (sha: string, state = "success", environment = ENV) => ({
  deployment: { sha, environment },
  deployment_status: { state, environment_url: SITE },
  repository: { full_name: "natea/newenglandmusic" },
});

describe("change-delivery: A merged pull request moves its issue to merged", () => {
  test("Nate merges the pull request", async () => {
    const { pulls } = shipped();
    merge(pulls);
    await h!.send("pull_request", closed(38));
    expect(labels()).toContain("state:merged");
    expect(h!.store.approval(25)?.mergeSha).toBe("f6fc2f1");
    expect(bodies()).toEqual([]);
  });

  test("A pull request the bridge didn't open", async () => {
    const { pulls } = shipped();
    pulls.set(37, { number: 37, state: "closed", merged: true, merge_commit_sha: "8877aa3", head: { ref: "change/retry-hiccups" } });
    await h!.send("pull_request", closed(37));
    expect(labels()).toContain("state:awaiting-merge");
  });

  test("The merge webhook missed", async () => {
    const { pulls } = shipped();
    merge(pulls);
    await h!.bridge.catchUp({ periodic: true });
    expect(labels()).toContain("state:merged");
  });
});

describe("change-delivery: A pull request closed unmerged leaves the issue waiting", () => {
  test("Closed without merging", async () => {
    const { pulls } = shipped();
    pulls.set(38, { ...pulls.get(38)!, state: "closed" });
    await h!.send("pull_request", closed(38));
    expect(labels()).toContain("state:awaiting-merge");
    expect(bodies()).toEqual([]);
  });

  test("A new pull request from the draft branch", async () => {
    const { pulls } = shipped();
    pulls.set(38, { ...pulls.get(38)!, state: "closed" });
    await h!.send("pull_request", closed(38));
    pulls.set(60, { number: 60, state: "open", merged: false, merge_commit_sha: null, head: { ref: "change/enrich-artists-daily" } });
    await h!.send("pull_request", { action: "opened", number: 60, pull_request: { number: 60, head: { ref: "change/enrich-artists-daily" } }, repository: { full_name: "natea/newenglandmusic" } });
    expect(h!.store.approval(25)?.pullRequest).toBe(60);
    merge(pulls, 60, "f6fc2f1");
    await h!.send("pull_request", closed(60));
    expect(labels()).toContain("state:merged");
  });
});

describe("change-delivery: A confirmed deploy moves its issues to deployed and closes them", () => {
  test("Render deploys the merge", async () => {
    const { pulls } = shipped();
    merge(pulls);
    await h!.send("pull_request", closed(38));
    await h!.send("deployment_status", deployed("8877aa3"));
    expect(labels()).toContain("state:deployed");
    expect(bodies().at(-1)).toContain(DELIVERY_REPLIES.live(SITE));
    expect(issueState()).toBe("closed");
  });

  test("A deploy from before the merge", async () => {
    const { pulls } = shipped();
    merge(pulls);
    await h!.send("pull_request", closed(38));
    await h!.send("deployment_status", deployed("e48236f"));
    expect(labels()).toContain("state:merged");
    expect(issueState()).toBe("open");
  });

  test("A deploy that failed", async () => {
    const { pulls } = shipped();
    merge(pulls);
    await h!.send("pull_request", closed(38));
    await h!.send("deployment_status", deployed("8877aa3", "failure"));
    expect(labels()).toContain("state:merged");
  });

  test("Another environment", async () => {
    const { pulls } = shipped();
    merge(pulls);
    await h!.send("pull_request", closed(38));
    await h!.send("deployment_status", deployed("8877aa3", "success", "github-pages"));
    expect(labels()).toContain("state:merged");
  });
});

describe("change-delivery: Deploys are read from GitHub's deployments", () => {
  test("A deploy whose webhook was missed", async () => {
    const { pulls } = shipped({ state: "merged", deploys: [{ sha: "8877aa3", state: "success" }] });
    merge(pulls);
    h!.store.setMergeSha(25, "f6fc2f1");
    await h!.bridge.catchUp({ periodic: true });
    expect(labels()).toContain("state:deployed");
    expect(issueState()).toBe("closed");
  });
});

describe("change-delivery: Catch-up takes an issue past its pull request", () => {
  test("Issue 25 after deploy", async () => {
    const { pulls } = shipped({ state: "building", deploys: [{ sha: "8877aa3", state: "in_progress" }, { sha: "8877aa3", state: "success" }] });
    merge(pulls);
    await h!.bridge.catchUp();
    expect(labels()).toContain("state:deployed");
    expect(labels()).not.toContain("state:building");
    expect(bodies().at(-1)).toContain(DELIVERY_REPLIES.live(SITE));
    expect(issueState()).toBe("closed");
  });

  test("An issue built by hand", async () => {
    shipped({ state: "building" });
    h!.store.setPullRequest(25, null as unknown as number);
    await h!.bridge.catchUp({ periodic: true });
    expect(labels()).toContain("state:building");
  });
});

describe("label-protocol: Moves this change allows", () => {
  test("A run asks for a delivery state", async () => {
    const { moveAllowed } = await import("../src/labels");
    expect(moveAllowed("building", "merged", "run")).toBe(false);
    expect(moveAllowed("building", "awaiting-merge", "run")).toBe(false);
    expect(moveAllowed("building", "awaiting-merge", "delivery")).toBe(true);
    expect(moveAllowed("awaiting-merge", "preview-ready", "delivery")).toBe(true);
    expect(moveAllowed("awaiting-merge", "preview-ready", "run")).toBe(false);
    expect(moveAllowed("preview-ready", "merged", "delivery")).toBe(true);
    expect(moveAllowed("building", "preview-ready", "delivery")).toBe(false);
  });
});

describe("change-delivery: A ready preview moves its issue to preview-ready", () => {
  test("The preview comes up", async () => {
    shipped();
    h!.store.setPreviewPaths(25, [{ path: "/discover/", check: "the Start button over the thumbnail" }]);
    await h!.send("deployment_status", previewUp());
    expect(labels()).toContain("state:preview-ready");
    const body = bodies().at(-1)!;
    expect(body).toContain(`The preview of this change is ready to check before it's merged: ${PREVIEW}/`);
    expect(body).toContain(`- [the Start button over the thumbnail](${PREVIEW}/discover/)`);
  });

  test("No pages named", async () => {
    shipped();
    await h!.send("deployment_status", previewUp());
    expect(labels()).toContain("state:preview-ready");
    expect(bodies().at(-1)).not.toContain("Where to look");
  });

  test("A redeploy of a ready preview", async () => {
    shipped();
    await h!.send("deployment_status", previewUp());
    await h!.send("deployment_status", previewUp());
    expect(bodies().filter((b) => b.includes("ready to check"))).toHaveLength(1);
  });

  test("Another pull request's preview", async () => {
    shipped();
    await h!.send("deployment_status", previewUp(99));
    expect(labels()).toContain("state:awaiting-merge");
    expect(bodies()).toEqual([]);
  });

  test("A preview that failed", async () => {
    shipped();
    await h!.send("deployment_status", previewUp(38, "failure"));
    expect(labels()).toContain("state:awaiting-merge");
  });

  test("The preview's webhook missed", async () => {
    shipped({ deploys: [{ sha: "headsha", state: "success", environment: "preview-pr-38" }] });
    await h!.bridge.catchUp({ periodic: true });
    expect(labels()).toContain("state:preview-ready");
    expect(bodies().at(-1)).toContain(PREVIEW);
  });

  test("Merged from preview-ready", async () => {
    const { pulls } = shipped({ state: "preview-ready" });
    merge(pulls);
    await h!.send("pull_request", closed(38));
    expect(labels()).toContain("state:merged");
  });

  test("Merged with no preview", async () => {
    const { pulls } = shipped();
    merge(pulls);
    await h!.send("pull_request", closed(38));
    expect(labels()).toContain("state:merged");
  });
});
