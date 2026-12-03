import { afterEach, describe, expect, test } from "bun:test";
import { moveAllowed } from "../src/labels";
import { addedFileText, CHOICE_QUESTION, type ProposalResult, draftLine, linkLine, roundComment, roundLine, sketchOptions, withLinkLine } from "../src/drafts";
import { FabroApi, type RunFile } from "../src/fabro-api";
import { GitHub } from "../src/github";
import { RunWatcher } from "../src/status";
import { addedFile, artifact, HEAD_SHA, harness } from "./kit/harness";
import { ALEX } from "./kit/payloads";

let h: ReturnType<typeof harness>;
afterEach(() => h?.stop());

const LINK = "Issue: [#42 Issue 42](https://github.com/natea/newenglandmusic/issues/42)";
const PAGE = "https://natea.github.io/newenglandmusic/changes/add-venue-hours/";
const FILES = [".openspec.yaml", "proposal.md", "design.md", "tasks.md", "specs/venues/spec.md"];
const DRAFT = { change: "add-venue-hours", labels: [], state: null, message: "This covers opening hours on venue pages.", reviewed: "passed", files: FILES };

/** A succeeded spec run for issue 42 that targeted HEAD_SHA, with its last stage's artifacts. */
function specRun(
  opts: {
    result?: unknown;
    files?: string[];
    extra?: ReturnType<typeof artifact>[];
    extraFiles?: RunFile[];
    truncated?: boolean;
    review?: string | null;
    target?: string | null;
  } = {},
) {
  h = harness();
  h.github.addIssue(42, ALEX, { labels: ["clarity:4", "state:spec-review"] });
  h.store.claimSpec(42);
  h.store.addRun({ runId: "S1", issue: 42, workflow: "spec", targetSha: opts.target === undefined ? HEAD_SHA : opts.target });
  const files = opts.files ?? FILES;
  const artifacts = [
    artifact(".intentable/result.json", JSON.stringify(opts.result ?? DRAFT)),
    ...(opts.review === null ? [] : [artifact(".intentable/review.md", opts.review ?? "Passed by the reviewers after 1 round(s).\n")]),
    ...(opts.extra ?? []),
  ];
  const change = (opts.result as { change?: string } | undefined)?.change ?? DRAFT.change;
  const data = [...files.map((f) => addedFile(`openspec/changes/${change}/${f}`, `# ${f}\n`)), ...(opts.extraFiles ?? [])];
  h.fabro.setRun("S1", { kind: "succeeded", reason: "completed" }, { artifacts, files: { data, meta: { truncated: opts.truncated ?? false } } });
}

const comments = () => h.github.commentsOf(42).map((c) => c.body);
const lastComment = () => comments().at(-1) ?? "";
const refWrites = () => h.github.calls.filter((c) => c.path.includes("/git/refs") || (c.path.includes("/git/ref") && c.method !== "GET"));

describe("proposal-drafts: A succeeded spec run's draft is committed to its draft branch", () => {
  test("Draft committed", async () => {
    specRun();
    await h.watcher.poll();
    expect(h.github.heads.get("change/add-venue-hours")).toBe("commit1");
    const commit = h.github.git.commits[0] as { message: string; parents: string[] };
    expect(commit.parents).toEqual([HEAD_SHA]);
    expect(commit.message.startsWith("Draft proposal add-venue-hours\n\nPassed by the reviewers after 1 round(s).")).toBe(true);
    const tree = h.github.git.trees[0] as { base_tree: string; tree: { path: string; mode: string; content: string }[] };
    expect(tree.base_tree).toBe(`tree-of-${HEAD_SHA}`);
    expect(tree.tree.map((e) => e.path).sort()).toEqual(FILES.map((f) => `openspec/changes/add-venue-hours/${f}`).sort());
    expect(tree.tree.every((e) => e.mode === "100644")).toBe(true);
    expect(tree.tree.find((e) => e.path.endsWith("/proposal.md"))?.content).toBe(`${LINK}\n\n# proposal.md\n`);
    expect(tree.tree.find((e) => e.path.endsWith("/specs/venues/spec.md"))?.content).toBe("# specs/venues/spec.md\n");
  });

  test("Text while the sandbox lives", async () => {
    specRun();
    const run = h.fabro.runs.get("S1")!;
    run.files!.data = FILES.map((f) => ({
      change_kind: "added",
      new_file: { name: `openspec/changes/add-venue-hours/${f}`, contents: `live ${f}\n` },
    }));
    await h.watcher.poll();
    const tree = h.github.git.trees[0] as { tree: { path: string; content: string }[] };
    expect(tree.tree.find((e) => e.path.endsWith("/design.md"))?.content).toBe(`${LINK}\n\nlive design.md\n`);
    expect(tree.tree.find((e) => e.path.endsWith("/.openspec.yaml"))?.content).toBe("live .openspec.yaml\n");
  });

  test("Text from the stored diff", () => {
    const patch = (body: string) => `diff --git a/x b/x\nnew file mode 100644\n--- /dev/null\n+++ b/x\n${body}`;
    expect(addedFileText(patch("@@ -0,0 +1,2 @@\n+one\n+\n"))).toBe("one\n\n");
    expect(addedFileText(patch("@@ -0,0 +1 @@\n+one\n\\ No newline at end of file\n"))).toBe("one");
    expect(addedFileText("diff --git a/x b/x\nnew file mode 100644\nindex 0000000..e69de29\n")).toBe("");
    expect(addedFileText(patch("@@ -0,0 +1,2 @@\n+only one\n"))).toBeNull();
    expect(addedFileText(patch("@@ -1,1 +1,1 @@\n-old\n+new\n"))).toBeNull();
  });

  test("Summary from the result's stage", async () => {
    specRun({ extra: [artifact(".intentable/review.md", "Not passed by the reviewers after 5 rounds.\n", { retry: 1 })] });
    await h.watcher.poll();
    expect((h.github.git.commits[0] as { message: string }).message).toContain("Not passed by the reviewers after 5 rounds.");
  });

  test("Only the change's folder", async () => {
    specRun({ extraFiles: [addedFile("core/views/venue.py", "print('stray')\n")] });
    await h.watcher.poll();
    const tree = h.github.git.trees[0] as { tree: { path: string }[] };
    expect(tree.tree.map((e) => e.path)).toHaveLength(FILES.length);
    expect(tree.tree.map((e) => e.path)).not.toContain("core/views/venue.py");
  });
});

describe("proposal-drafts: Draft names are checked before they are committed", () => {
  test("Branch already exists", async () => {
    specRun();
    h.github.heads.set("change/add-venue-hours", "abc");
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(lastComment()).toContain("couldn't be published");
  });

  test("Unsafe name", async () => {
    specRun({ result: { ...DRAFT, change: "x/../../main" } });
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(lastComment()).toContain("gave no result it could use");
  });

  test("Change folder already at the base", async () => {
    specRun();
    h.github.files["openspec/changes/add-venue-hours/proposal.md"] = "# old";
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(lastComment()).toContain("couldn't be published");
  });
});

describe("proposal-drafts: Draft files are checked before they are committed", () => {
  test("Unsafe path", async () => {
    specRun({ extraFiles: [addedFile("openspec/changes/add-venue-hours/../../../bridge/src/main.ts", "x\n")] });
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(lastComment()).toContain("couldn't be published");
  });

  test("No files or too many", async () => {
    specRun({ files: [], result: { ...DRAFT, files: [] } });
    await h.watcher.poll();
    expect(lastComment()).toContain("couldn't be published");
    h.stop();
    const many = Array.from({ length: 101 }, (_, i) => `specs/s${i}/spec.md`);
    specRun({ files: many, result: { ...DRAFT, files: many } });
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(lastComment()).toContain("couldn't be published");
  });

  test("A file missing", async () => {
    specRun({ files: FILES.filter((f) => f !== "design.md") });
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(lastComment()).toContain("couldn't be published");
  });

  test("A truncated record", async () => {
    specRun({ truncated: true });
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(lastComment()).toContain("couldn't be published");
  });

  test("A file that isn't whole new text", async () => {
    specRun({ extraFiles: [{ change_kind: "added", binary: true, new_file: { name: "openspec/changes/add-venue-hours/x.png", contents: null } }] });
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(lastComment()).toContain("couldn't be published");
  });

  test("the review summary is missing", async () => {
    specRun({ review: null });
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(lastComment()).toContain("couldn't be published");
  });
});

describe("proposal-drafts: A draft that can't be published is reported", () => {
  test("Fabro fails while reading the result", async () => {
    specRun();
    h.daytona.add("sb-1", "S1");
    h.fabro.route("GET /api/v1/runs/([^/]+)/artifacts", () => new Response("{}", { status: 503 }));
    await h.watcher.poll();
    expect(lastComment()).toContain("couldn't be published");
    expect(h.store.unfinishedRuns()).toEqual([]);
    expect(h.daytona.sandboxes).toEqual([]);
  });

  test("No commit recorded for the run", async () => {
    specRun({ target: null });
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(lastComment()).toContain("couldn't be published");
  });

  test("GitHub refuses the write", async () => {
    specRun();
    h.github.git.fail.tree = 403;
    await h.watcher.poll();
    expect(lastComment()).toContain("couldn't be published");
    expect(lastComment()).toContain("Nate will look at it");
    expect(h.github.labelsOf(42).sort()).toEqual(["clarity:4", "state:spec-review"]);
    expect(h.store.unfinishedRuns()).toEqual([]);
  });
});

describe("proposal-drafts: The bridge creates draft branches and never rewrites one", () => {
  test("Refs written", async () => {
    specRun();
    await h.watcher.poll();
    const writes = refWrites();
    expect(writes.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /repos/natea/newenglandmusic/git/refs"]);
    expect((writes[0].body as { ref: string }).ref).toBe("refs/heads/change/add-venue-hours");
    expect(h.github.calls.some((c) => c.method === "PATCH" || (c.method === "DELETE" && c.path.includes("/git/")))).toBe(false);
  });
});

describe("proposal-drafts: The issue is told where to read the proposal", () => {
  test("Link posted", async () => {
    specRun();
    await h.watcher.poll();
    expect(lastComment()).toContain("This covers opening hours on venue pages.");
    expect(lastComment()).toContain(`[read the proposal](${PAGE}#/changes/add-venue-hours)`);
    expect(lastComment()).toContain("[`change/add-venue-hours`](https://github.com/natea/newenglandmusic/tree/change/add-venue-hours)");
    expect(lastComment()).not.toContain("Reply here");
    expect(h.github.labelsOf(42)).toContain("state:spec-review");
  });

  test("Reviewers not satisfied", async () => {
    specRun({ result: { ...DRAFT, reviewed: "not-passed" } });
    await h.watcher.poll();
    expect(lastComment()).toContain("The reviewers didn't pass it");
  });

  test("Needs design", async () => {
    specRun({ result: { ...DRAFT, labels: ["needs-design"] } });
    await h.watcher.poll();
    expect(h.github.labelsOf(42)).toContain("needs-design");
    expect(h.github.labelsOf(42)).toContain("state:spec-review");
  });
});

describe("proposal-drafts: Sketches are shown for picking", () => {
  test("Other sketch names", async () => {
    const files = [...FILES, "sketches/a.html", "sketches/b.html", "sketches/@natea.html", "sketches/final design.html"];
    specRun({ files, result: { ...DRAFT, labels: ["needs-design"], files } });
    await h.watcher.poll();
    expect(lastComment()).toContain("Reply here with a or b.");
    expect(lastComment()).not.toContain("@natea");
    expect(lastComment()).not.toContain("final design");
  });

  test("Sketches linked", async () => {
    const files = [...FILES, "sketches/a.html", "sketches/b.html", "sketches/c.html", "sketches/options.json"];
    specRun({ files, result: { ...DRAFT, labels: ["needs-design"], files } });
    await h.watcher.poll();
    for (const s of ["a", "b", "c"]) {
      expect(lastComment()).toContain(`[${s.toUpperCase()}: sketch](${PAGE}sketches/${s}.html)`);
      expect(lastComment()).toContain(`<img src="${PAGE}sketches/${s}.png"`);
    }
    expect(lastComment()).not.toContain("options.json");
    expect(lastComment()).toContain("Reply here with a, b or c.");
  });

  test("Sketch labels from the options", () => {
    const options = sketchOptions(JSON.stringify([{ file: "a.html", label: "Cards [x](http://e.example) @alex | <b>" }, { file: "b.html" }]));
    expect(options["a.html"].label).toBe("Cards x alex b");
    expect(options["b.html"].label).toBeUndefined();
    expect(sketchOptions(JSON.stringify([{ file: "a.html", label: 'The "calendar" view' }]))["a.html"].label).toBe("The calendar view");
    expect(sketchOptions("not json")).toEqual({});
  });

  test("Why and risk for each sketch", async () => {
    const files = [...FILES, "sketches/a.html", "sketches/b.html", "sketches/options.json"];
    specRun({ files, result: { ...DRAFT, labels: ["needs-design"], files } });
    const options = JSON.stringify([
      { file: "a.html", label: "Cards", thesis: "Reads like the act index.", risk: "Cards waste space for 730 venues." },
      { file: "b.html", label: "Table", thesis: "Dense and scannable." },
    ]);
    const run = h.fabro.runs.get("S1")!;
    run.files!.data = run.files!.data.map((f) => (f.new_file.name.endsWith("options.json") ? addedFile(f.new_file.name, `${options}\n`) : f));
    await h.watcher.poll();
    expect(lastComment()).toContain("| **Why:** Reads like the act index. | **Why:** Dense and scannable. |");
    expect(lastComment()).toContain("| **Risk:** Cards waste space for 730 venues. |   |");
  });

  test("Why and risk are cleaned", () => {
    const options = sketchOptions(
      JSON.stringify([{ file: "a.html", thesis: "See #9 and www.x.example, ask @alex | now", risk: `${"long ".repeat(100)}end` }]),
    );
    expect(options["a.html"].thesis).toBe("See 9 and ask alex now");
    expect(options["a.html"].risk?.length).toBeLessThanOrEqual(301);
    expect(options["a.html"].risk?.endsWith("long…")).toBe(true);
  });
});

describe("proposal-drafts: A draft's comment waits for its pages", () => {
  const FILES_WITH_SKETCHES = [...FILES, "sketches/a.html", "sketches/b.html", "sketches/c.html", "sketches/options.json"];
  const withSketches = () => specRun({ files: FILES_WITH_SKETCHES, result: { ...DRAFT, labels: ["needs-design"], files: FILES_WITH_SKETCHES } });

  test("Comment after the thumbnails", async () => {
    withSketches();
    h.pages.live = false;
    await h.watcher.poll();
    expect(h.github.heads.has("change/add-venue-hours")).toBe(true);
    expect(h.github.labelsOf(42)).toContain("needs-design");
    expect(comments().join("\n")).not.toContain(DRAFT.message);
    h.pages.live = true;
    await h.watcher.poll();
    expect(lastComment()).toContain(DRAFT.message);
    expect(lastComment()).toContain("sketches/a.png");
    await h.watcher.poll();
    expect(comments().filter((c) => c.includes(DRAFT.message))).toHaveLength(1);
  });

  test("Pages that never appear", async () => {
    withSketches();
    h.pages.live = false;
    await h.watcher.poll();
    h.pages.clockMs = 11 * 60 * 1000;
    await h.watcher.poll();
    expect(lastComment()).toContain(DRAFT.message);
    expect(lastComment()).toContain("Reply here with a, b or c.");
    expect(lastComment()).toContain("[A: sketch]");
    expect(lastComment()).not.toContain(".png");
    expect(lastComment().indexOf("Reply here")).toBeLessThan(lastComment().indexOf("read the proposal"));
  });

  test("The wait survives a restart", async () => {
    withSketches();
    h.pages.live = false;
    await h.watcher.poll();
    expect(h.store.waitingDrafts().map((d) => d.runId)).toEqual(["S1"]);
    const restarted = new RunWatcher({
      store: h.store,
      github: new GitHub("test-token", h.github.url),
      fabro: new FabroApi(h.fabro.url, "test-dev-token"),
      pageLive: async () => true,
    });
    await restarted.poll();
    expect(lastComment()).toContain(DRAFT.message);
    expect(h.store.waitingDrafts()).toEqual([]);
  });
});

describe("proposal-drafts: A spec result is checked before use", () => {
  test("Spec result with a state", async () => {
    specRun({ result: { ...DRAFT, state: "building" } });
    await h.watcher.poll();
    expect(h.github.git.trees).toEqual([]);
    expect(h.github.labelsOf(42).sort()).toEqual(["clarity:4", "state:spec-review"]);
    expect(lastComment()).toContain("gave no result it could use");
  });
});

describe("proposal-drafts: A spec result is checked before use, each rule", () => {
  for (const [name, result] of [
    ["another label with a change", { ...DRAFT, labels: ["ai-shippable"] }],
    ["a bad reviewed", { ...DRAFT, reviewed: "maybe" }],
    ["no files list", { ...DRAFT, files: undefined }],
    ["no message", { ...DRAFT, message: "" }],
    ["a send-back with the wrong clarity", { state: "needs-info", labels: ["clarity:4"], message: "Which?" }],
    ["a send-back with a change", { state: "needs-info", labels: ["clarity:3"], message: "Which?", change: "x" }],
  ] as const) {
    test(name, async () => {
      specRun({ result });
      await h.watcher.poll();
      expect(h.github.git.trees).toEqual([]);
      expect(lastComment()).toContain("gave no result it could use");
    });
  }
});

describe("proposal-drafts: The run's change is remembered", () => {
  test("Change recorded", async () => {
    specRun();
    await h.watcher.poll();
    expect(h.store.run("S1")?.change).toBe("add-venue-hours");
  });
});

describe("proposal-drafts: After the branch exists, a failure isn't called unpublished", () => {
  test("Labelling fails", async () => {
    specRun({ result: { ...DRAFT, labels: ["needs-design"] } });
    h.github.route("POST /repos/natea/newenglandmusic/issues/(\\d+)/labels", () => new Response("{}", { status: 500 }));
    await h.watcher.poll();
    expect(h.github.heads.has("change/add-venue-hours")).toBe(true);
    expect(lastComment()).toContain(DRAFT.message);
    expect(lastComment()).not.toContain("couldn't be published");
  });

  test("The comment is refused, then accepted", async () => {
    specRun();
    h.pages.live = false;
    await h.watcher.poll();
    const route = "POST /repos/natea/newenglandmusic/issues/(\\d+)/comments";
    h.github.route(route, () => new Response("{}", { status: 500 }));
    h.pages.live = true;
    await h.watcher.poll();
    expect(h.store.waitingDrafts()).toHaveLength(1);
    expect(h.logs.join("\n")).toContain("posting the draft comment");
    h.github.route(route, (c, m) => {
      const issue = h.github.issues.get(Number(m[1]))!;
      const comment = { id: 9999, body: (c.body as { body: string }).body, user: issue.user, created_at: "" };
      issue.comments.push(comment);
      return comment;
    });
    await h.watcher.poll();
    expect(h.store.waitingDrafts()).toEqual([]);
    expect(lastComment()).toContain(DRAFT.message);
  });

  test("A refusal that never clears", async () => {
    specRun();
    h.pages.live = false;
    await h.watcher.poll();
    h.github.route("POST /repos/natea/newenglandmusic/issues/(\\d+)/comments", () => new Response("{}", { status: 410 }));
    h.pages.live = true;
    h.pages.clockMs = 25 * 60 * 60 * 1000;
    await h.watcher.poll();
    expect(h.store.waitingDrafts()).toEqual([]);
    expect(h.logs.join("\n")).toContain("giving up");
  });
});

describe("proposal-drafts: A spec run can send the issue back", () => {
  test("The question fails to post", async () => {
    specRun({ result: { state: "needs-info", labels: ["clarity:3"], message: "Which venues?" }, files: [] });
    h.github.route("POST /repos/natea/newenglandmusic/issues/(\\d+)/comments", () => new Response("{}", { status: 500 }));
    await h.watcher.poll();
    expect(h.github.labelsOf(42)).toContain("state:needs-info");
    expect(h.store.hasSpecAttempt(42)).toBe(false);
    expect(h.logs.join("\n")).toContain("failed partway");
  });

  test("Back for a question", async () => {
    specRun({ result: { state: "needs-info", labels: ["clarity:3"], message: "Which venues should show opening hours?" }, files: [] });
    await h.watcher.poll();
    expect(h.github.labelsOf(42).sort()).toEqual(["clarity:3", "state:needs-info"]);
    expect(lastComment()).toContain("Which venues should show opening hours?");
    expect(h.github.git.trees).toEqual([]);
    expect(h.store.hasSpecAttempt(42)).toBe(false);
  });
});

describe("label-protocol: Moves this change allows", () => {
  test("A spec run sends the issue back", () => {
    expect(moveAllowed("spec-review", "needs-info")).toBe(true);
    expect(moveAllowed("spec-review", "building")).toBe(false);
  });
});

describe("run-status: Run results move the issue", () => {
  test("A spec run's draft can't be published", async () => {
    specRun({ result: { ...DRAFT, labels: ["needs-design"] } });
    h.github.heads.set("change/add-venue-hours", "abc");
    await h.watcher.poll();
    expect(h.github.labelsOf(42)).not.toContain("needs-design");
    expect(comments().join("\n")).not.toContain(DRAFT.message);
  });
});

describe("run-status: The workflow result file", () => {
  test("Spec result names its change", async () => {
    specRun({ result: { labels: [], state: null, message: "…", change: "add-venue-hours", reviewed: "passed", files: FILES } });
    await h.watcher.poll();
    expect(h.github.heads.has("change/add-venue-hours")).toBe(true);
  });
});

describe("proposal-drafts: A draft can be published again by hand", () => {
  test("Published after the token was fixed", async () => {
    specRun();
    h.github.git.fail.tree = 403;
    await h.watcher.poll();
    delete h.github.git.fail.tree;
    const before = comments().length;
    expect(await h.watcher.republish("S1")).toBeNull();
    expect(h.github.heads.has("change/add-venue-hours")).toBe(true);
    await h.watcher.postReadyDrafts(); // the running bridge's next poll
    expect(comments().length).toBe(before + 1);
    expect(lastComment()).toContain(PAGE);
    expect(h.fabro.created).toEqual([]);
  });

  test("Not a spec run", async () => {
    specRun();
    h.store.addRun({ runId: "C1", issue: 42, workflow: "clarify" });
    expect(await h.watcher.republish("C1")).toContain("isn't a recorded spec run");
    expect(h.github.git.trees).toEqual([]);
  });

  test("Already published", async () => {
    specRun();
    await h.watcher.poll();
    const before = comments().length;
    expect(await h.watcher.republish("S1")).toContain("already exists");
    expect(comments().length).toBe(before);
  });
});

describe("issue-task-tracking: A draft links back to its issue", () => {
  const treeFile = (name: string) =>
    (h.github.git.trees[0] as { tree: { path: string; content: string }[] }).tree.find((e) => e.path.endsWith(`/${name}`))?.content;

  test("Link line added", async () => {
    specRun();
    h.github.issues.get(42)!.title = "Create venue page and venue listing";
    await h.watcher.poll();
    const line = "Issue: [#42 Create venue page and venue listing](https://github.com/natea/newenglandmusic/issues/42)";
    for (const name of ["proposal.md", "design.md", "tasks.md"]) expect(treeFile(name)).toBe(`${line}\n\n# ${name}\n`);
    expect(treeFile("venues/spec.md")).toBe("# specs/venues/spec.md\n");
    expect(treeFile(".openspec.yaml")).toBe("# .openspec.yaml\n");
  });

  test("Title with Markdown in it", () => {
    const line = linkLine(9, 'Fix [the] (list) \\ <b> | `x` *y* _z_ "q"\nnext @alex #9 https://x.example/a');
    expect(line).toBe("Issue: [#9 Fix the list b x y z q next alex 9](https://github.com/natea/newenglandmusic/issues/9)");
  });

  test("A title with nothing left", () => {
    expect(linkLine(9, "[*]")).toBe("Issue: [#9](https://github.com/natea/newenglandmusic/issues/9)");
  });

  test("A draft with no design", async () => {
    specRun({ files: [".openspec.yaml", "proposal.md", "tasks.md"], result: { ...DRAFT, files: [".openspec.yaml", "proposal.md", "tasks.md"] } });
    await h.watcher.poll();
    expect(treeFile("design.md")).toBeUndefined();
    expect(treeFile("tasks.md")).toStartWith("Issue: ");
  });

  test("A file with no heading gets the line at its top", () => {
    expect(withLinkLine("plain text\n", "L")).toBe("L\n\nplain text\n");
    expect(withLinkLine("note\n\n# Title\n", "L")).toBe("note\n\nL\n\n# Title\n");
  });

  test("Republished draft", async () => {
    specRun();
    await h.watcher.republish("S1");
    expect(treeFile("proposal.md")).toBe(`${LINK}\n\n# proposal.md\n`);
  });
});

describe("design-feedback: The round's comment points to its kept sketches (the rewrite)", () => {
  const CHANGE = "add-band-discovery-swipe";
  const PAGES = `https://natea.github.io/newenglandmusic/changes/${CHANGE}`;
  const URL = "https://github.com/natea/newenglandmusic/issues/26#issuecomment-9001";
  const options = sketchOptions(JSON.stringify(["a", "b", "c"].map((l) => ({ file: `${l}.html`, label: `Option ${l}` }))));
  const result = (kind: "draft" | "revision", files: string[]): ProposalResult => ({ kind, change: CHANGE, labels: ["needs-design"], message: "", reviewed: "passed", files });

  test("a draft's comment", () => {
    const body = `Three ways.\n\n${draftLine(result("draft", ["sketches/a.html", "sketches/b.html", "sketches/c.html"]), "run", options)}`;
    const edited = roundComment(body, CHANGE, 1, URL);
    expect(edited).toContain(`[A: Option a](${PAGES}/sketches/round-1-a.html)`);
    expect(edited).toContain(`<img src="${PAGES}/sketches/round-1-c.png" width="260" alt="C: Option c">`);
    expect(edited).not.toContain("Which design should we use?");
    expect(edited).toContain(roundLine(1, URL));
    expect(edited).toContain("Three ways.");
    expect(roundComment(edited, CHANGE, 1, URL)).toBe(edited);
  });

  test("a revision's comment, with versioned thumbnails and one sketch", () => {
    const body = draftLine(result("revision", ["sketches/c.html"]), "run", options, true, "commit7");
    expect(body).toContain("c.png?v=commit7");
    const edited = roundComment(body, CHANGE, 2, URL);
    expect(edited).toContain(`${PAGES}/sketches/round-2-c.png"`);
    expect(edited).not.toContain("?v=");
    expect(edited).not.toContain("to use this design");
    expect(edited.split("\n")[0]).toBe(roundLine(2, URL));
  });

  test("a comment with neither question", () => {
    const body = `Old wording.\n\n| [A](${PAGES}/sketches/a.html) |\n| --- |\n`;
    const edited = roundComment(body, CHANGE, 1, URL);
    expect(edited).toBe(`Old wording.\n\n${roundLine(1, URL)}\n\n| [A](${PAGES}/sketches/round-1-a.html) |\n| --- |\n`);
    expect(roundComment(edited, CHANGE, 1, URL)).toBe(edited);
  });

  test("another change's sketches are left alone", () => {
    const body = `${CHOICE_QUESTION}a or b.\n\n| [A](https://natea.github.io/newenglandmusic/changes/other/sketches/a.html) |`;
    expect(roundComment(body, CHANGE, 1, URL)).toContain("changes/other/sketches/a.html");
  });
});
