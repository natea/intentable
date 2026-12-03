import { afterEach, describe, expect, test } from "bun:test";
import { GitHub, MAX_COMMIT_FILES } from "../src/github";
import { fakeGitHub, HEAD_SHA } from "./kit/harness";
import { NATE } from "./kit/payloads";

let fake: ReturnType<typeof fakeGitHub>;
const client = () => new GitHub("test-token", fake.url);

afterEach(() => fake?.stop());

describe("GitHub calls for kept rounds", () => {
  test("reads a comment, or null when it is gone, and edits it", async () => {
    fake = fakeGitHub();
    const issue = fake.addIssue(26, NATE, { comments: [{ user: NATE, body: "old" }] });
    const id = issue.comments[0].id;
    expect(await client().getComment(id)).toEqual({ id, body: "old" });
    expect(await client().getComment(1)).toBeNull();
    await client().editComment(id, "new");
    expect(fake.callsTo("PATCH", /\/issues\/comments\//).at(-1)?.body).toEqual({ body: "new" });
    expect(fake.commentsOf(26)[0].body).toBe("new");
    fake.commentEdits.failEdit = 403;
    await expect(client().editComment(id, "newer")).rejects.toThrow("403");
  });
});

describe("GitHub calls for delivery and the board", () => {
  test("reads a pull request's merge, and null for none", async () => {
    fake = fakeGitHub();
    fake.route("GET /repos/natea/newenglandmusic/pulls/(\\d+)", (_c, m) =>
      m[1] === "38"
        ? { number: 38, state: "closed", merged: true, merge_commit_sha: "f6fc2f1", head: { ref: "change/enrich-artists-daily" } }
        : new Response("{}", { status: 404 }),
    );
    expect(await client().pullRequest(38)).toEqual({ number: 38, state: "closed", merged: true, mergeSha: "f6fc2f1", head: "change/enrich-artists-daily" });
    expect(await client().pullRequest(99)).toBeNull();
  });

  test("finds the newest deployment whose latest status is success", async () => {
    fake = fakeGitHub();
    fake.route("GET /repos/natea/newenglandmusic/deployments", (c) => {
      expect(c.query.get("environment")).toBe("main - newenglandmusic");
      return [{ id: 2, sha: "new" }, { id: 1, sha: "old" }];
    });
    fake.route("GET /repos/natea/newenglandmusic/deployments/(\\d+)/statuses", (_c, m) =>
      m[1] === "2" ? [{ state: "in_progress" }] : [{ state: "success", environment_url: "https://newenglandmusic.onrender.com" }],
    );
    expect(await client().latestDeployment("main - newenglandmusic")).toEqual({ sha: "old", url: "https://newenglandmusic.onrender.com" });
  });

  test("sends GraphQL with its variables and throws its errors", async () => {
    fake = fakeGitHub();
    fake.route("POST /graphql", (c) => {
      const body = c.body as { query: string; variables: { n: number } };
      return body.variables.n === 1 ? { data: { ok: true } } : { errors: [{ message: "no such project" }] };
    });
    expect(await client().graphql<{ ok: boolean }>("query($n: Int!) { ok }", { n: 1 })).toEqual({ ok: true });
    expect(client().graphql("query($n: Int!) { ok }", { n: 2 })).rejects.toThrow("no such project");
  });
});

describe("GitHub calls for G2 and builds", () => {
  test("reads a branch's head and tree, or null for a missing branch", async () => {
    fake = fakeGitHub();
    fake.heads.set("change/x", fake.commit("draft1", HEAD_SHA));
    expect(await client().branchCommit("change/x")).toEqual({ sha: "draft1", tree: "tree-of-draft1" });
    expect(await client().branchCommit("change/missing")).toBeNull();
  });

  test("an empty commit keeps the tree and has one parent", async () => {
    fake = fakeGitHub();
    const sha = await client().createEmptyCommit({ parent: HEAD_SHA, tree: `tree-of-${HEAD_SHA}`, message: "Confirm proposal x (G2)" });
    expect(fake.git.commits.at(-1)).toEqual({ message: "Confirm proposal x (G2)", tree: `tree-of-${HEAD_SHA}`, parents: [HEAD_SHA] });
    expect(fake.graph.get(sha)?.parents).toEqual([HEAD_SHA]);
  });

  test("fast-forwards a branch, and reports a refusal without throwing", async () => {
    fake = fakeGitHub();
    fake.heads.set("change/x", fake.commit("draft1", HEAD_SHA));
    fake.commit("g2", "draft1");
    fake.commit("elsewhere", HEAD_SHA);
    expect(await client().fastForward("change/x", "g2")).toBe("moved");
    expect(fake.heads.get("change/x")).toBe("g2");
    expect(await client().fastForward("change/x", "elsewhere")).toBe("refused");
    expect(fake.heads.get("change/x")).toBe("g2");
    const patch = fake.callsTo("PATCH", /\/git\/refs\/heads\//).at(-1);
    expect(patch?.body).toEqual({ sha: "elsewhere", force: false });
    fake.git.fail.patch = 500;
    await expect(client().fastForward("change/x", "g2")).rejects.toThrow("500");
  });

  test("commits changed and removed files on a parent, moving no branch", async () => {
    fake = fakeGitHub();
    fake.heads.set("change/x", fake.commit("draft1", HEAD_SHA));
    const sha = await client().commitTree({ parent: "draft1", files: { "a/c.html": "new" }, removed: ["a/b.html"], message: "Revise proposal x" });
    expect(fake.git.trees.at(-1)).toEqual({
      base_tree: "tree-of-draft1",
      tree: [
        { path: "a/c.html", mode: "100644", type: "blob", content: "new" },
        { path: "a/b.html", mode: "100644", type: "blob", sha: null },
      ],
    });
    expect(fake.graph.get(sha)?.parents).toEqual(["draft1"]);
    expect(fake.heads.get("change/x")).toBe("draft1");
    // a parent that is no longer the branch's head can't be fast-forwarded onto it later
    fake.heads.set("change/x", fake.commit("natefix", "draft1"));
    expect(await client().fastForward("change/x", sha)).toBe("refused");
    fake.git.fail.tree = 500;
    await expect(client().commitTree({ parent: "draft1", files: {}, removed: [], message: "m" })).rejects.toThrow("500");
  });

  test("compares two refs, reading every page of commits", async () => {
    fake = fakeGitHub();
    let at = HEAD_SHA;
    for (let i = 1; i <= 230; i++) at = fake.commit(`c${i}`, at, { message: `Commit ${i}` });
    fake.heads.set("fabro/run/R1", at);
    const comparison = await client().compare(HEAD_SHA, "fabro/run/R1");
    expect(comparison).toMatchObject({ status: "ahead", aheadBy: 230, behindBy: 0 });
    expect(comparison?.commits).toHaveLength(230);
    expect(comparison?.commits[0]).toEqual({ sha: "c1", message: "Commit 1", parents: 1 });
    expect(await client().compare(HEAD_SHA, "fabro/run/missing")).toBeNull();
    expect((await client().compare("c5", "c3"))?.status).toBe("behind");
  });

  test("lists every file of a commit, and says when GitHub's cap may have cut it", async () => {
    fake = fakeGitHub();
    fake.commit("small", HEAD_SHA, { files: [{ filename: "b.py", previous_filename: ".fabro/a.py", status: "renamed" }, "c.py"] });
    expect(await client().commitFiles("small")).toEqual({
      files: [
        { filename: "b.py", previous_filename: ".fabro/a.py", status: "renamed" },
        { filename: "c.py", previous_filename: undefined, status: "modified" },
      ],
      complete: true,
    });
    fake.commit("huge", HEAD_SHA, { files: Array.from({ length: MAX_COMMIT_FILES }, (_, i) => `f${i}.py`) });
    const huge = await client().commitFiles("huge");
    expect(huge.files).toHaveLength(MAX_COMMIT_FILES);
    expect(huge.complete).toBe(false);
  });

  test("says whether a path exists at a ref", async () => {
    fake = fakeGitHub();
    fake.files["openspec/changes/x/sketches/a.html"] = "<html>";
    expect(await client().pathExists("openspec/changes/x/sketches", "change/x")).toBe(true);
    expect(await client().pathExists("openspec/changes/y/sketches", "change/x")).toBe(false);
  });

  test("opens a pull request, and finds the open one when it already exists", async () => {
    fake = fakeGitHub();
    const opened = await client().createPullRequest({ head: "change/x", base: "main", title: "T", body: "B" });
    expect(opened).toEqual({ number: 100, html_url: "https://github.com/natea/newenglandmusic/pull/100" });
    expect(await client().createPullRequest({ head: "change/x", base: "main", title: "T", body: "B" })).toBe("exists");
    expect(await client().openPullRequestFrom("change/x")).toEqual({ number: 100, html_url: "https://github.com/natea/newenglandmusic/pull/100" });
    expect(fake.callsTo("GET", /\/pulls$/).at(-1)?.query.get("head")).toBe("natea:change/x");
    expect(await client().openPullRequestFrom("change/y")).toBeNull();
    fake.git.fail.pulls = 403;
    await expect(client().createPullRequest({ head: "change/z", base: "main", title: "T", body: "B" })).rejects.toThrow("403");
  });
});
