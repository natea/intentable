import { Delivery } from "../../src/delivery";
import { Assigner, type HoldBy } from "../../src/assignment";
import { Bridge, type Hooks } from "../../src/bridge";
import { type ArtifactEntry, FabroApi, type FabroAnswer, type FabroQuestion, type RunFile, type RunIntent, type RunStatus } from "../../src/fabro-api";
import { QuestionRelay } from "../../src/relay";
import { Daytona, type Sandbox, SandboxLimiter } from "../../src/sandboxes";
import { RunWatcher } from "../../src/status";
import { GitHub, type GitHubComment, type GitHubIssue, type GitHubLabel } from "../../src/github";
import { Store } from "../../src/store";
import { TaskTracker } from "../../src/tracking";
import { RunStarter } from "../../src/workflow";
import { fakeServer } from "./fake-server";
import { issue as makeIssue, SAM, NATE, ALEX, TEST_SECRET, type User, webhook } from "./payloads";

const REPO = "/repos/natea/newenglandmusic";

/** The default branch's head commit in the fake repository. */
export const HEAD_SHA = "0123456789abcdef0123456789abcdef01234567";

/** A workflow folder as natea/newenglandmusic holds one: its config and graph. */
export function workflowFolder(name: string, graph = `digraph ${name} { start -> done }`): Record<string, string> {
  return {
    [`.fabro/workflows/${name}/workflow.toml`]: `_version = 1\n\n[workflow]\ngraph = "workflow.fabro"\n`,
    [`.fabro/workflows/${name}/workflow.fabro`]: graph,
  };
}

/** A GitHub repository in memory: issues with labels and comments, and the label list. */
export function fakeGitHub() {
  const issues = new Map<number, GitHubIssue & { comments: GitHubComment[] }>();
  const labels: GitHubLabel[] = [];
  let nextComment = 9000;
  const page = <T>(items: T[], query: URLSearchParams) => {
    const per = Number(query.get("per_page") ?? 30);
    const n = Number(query.get("page") ?? 1);
    return items.slice((n - 1) * per, n * per);
  };
  const get = (n: string) => {
    const issue = issues.get(Number(n));
    if (!issue) throw new Error(`no issue ${n}`);
    return issue;
  };
  /** The repository's files at every ref, keyed by path from the root. */
  const files: Record<string, string> = {
    ...workflowFolder("triage"),
    ...workflowFolder("clarify"),
    ...workflowFolder("spec"),
    ...workflowFolder("hello"),
  };
  /** The Git Data API's writes: trees and commits made, and steps made to answer an error. */
  const git = { trees: [] as unknown[], commits: [] as unknown[], fail: {} as Record<string, number> };
  const refsRead: string[] = [];
  /** Each draft's own commit messages, by "base...head". */
  const compares = new Map<string, string[]>();
  /** Issues the bridge created: their IDs, what each write answers, and issues deleted by hand. */
  const tracked = { nextNumber: 100, fail: {} as Record<number, number>, failCreate: 0, failAttach: 0, gone: new Set<number>() };
  /** Who it won't assign, and what each assignee call answers instead, after an optional delay. */
  const assign = { refuse: new Set<string>(), failAdd: 0, failRemove: 0, delayMs: 0 };
  const assigneesOf = (n: string) => (get(n).assignees ??= []);
  /** Comment edits made, and what an edit answers instead while `failEdit` is set. */
  const commentEdits = { edits: [] as { id: number; body: string }[], failEdit: 0 };
  const findComment = (id: string) => [...issues.values()].flatMap((i) => i.comments).find((c) => c.id === Number(id));
  const sameLogin = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  /** Branches besides main, with their head commits. */
  const heads = new Map<string, string>([["try-triage", "fedcba9876543210fedcba9876543210fedcba98"]]);
  /** Every commit the fake knows: its parents, message, tree and the files it touched. */
  type FakeCommit = { parents: string[]; message: string; tree: string; files: { filename: string; previous_filename?: string; status?: string }[] };
  const graph = new Map<string, FakeCommit>([
    [HEAD_SHA, { parents: [], message: "Initial commit", tree: `tree-of-${HEAD_SHA}`, files: [] }],
    ["fedcba9876543210fedcba9876543210fedcba98", { parents: [], message: "Try triage", tree: "tree-of-try", files: [] }],
  ]);
  /** Pull requests opened, in order. */
  const pulls: { number: number; html_url: string; head: string; base: string; title: string; body: string; state: "open" | "closed" }[] = [];
  const resolve = (ref: string) => (ref === "main" ? HEAD_SHA : (heads.get(ref) ?? (graph.has(ref) ? ref : null)));
  /** Every commit reachable from `sha`, itself included. */
  const ancestors = (sha: string) => {
    const seen = new Set<string>();
    const todo = [sha];
    while (todo.length) {
      const next = todo.pop()!;
      if (seen.has(next)) continue;
      seen.add(next);
      todo.push(...(graph.get(next)?.parents ?? []));
    }
    return seen;
  };
  /** The commits `head` has and `base` lacks, oldest first, following first parents. */
  const added = (base: string, head: string) => {
    const known = ancestors(base);
    const out: string[] = [];
    for (let at: string | undefined = head; at && !known.has(at); at = graph.get(at)?.parents[0]) out.unshift(at);
    return out;
  };
  let nextPull = 100;
  const contents = (path: string, ref: string, raw: boolean) => {
    refsRead.push(ref);
    if (files[path] !== undefined) return raw ? new Response(files[path]) : { type: "file", path };
    const prefix = `${path}/`;
    const children = new Map<string, "file" | "dir">();
    for (const key of Object.keys(files)) {
      if (!key.startsWith(prefix)) continue;
      const rest = key.slice(prefix.length);
      const slash = rest.indexOf("/");
      children.set(prefix + (slash < 0 ? rest : rest.slice(0, slash)), slash < 0 ? "file" : "dir");
    }
    if (!children.size) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    return [...children].map(([p, type]) => ({ type, path: p, name: p.split("/").at(-1) }));
  };
  const server = fakeServer({
    [`GET ${REPO}`]: () => ({ full_name: "natea/newenglandmusic", default_branch: "main" }),
    [`GET ${REPO}/commits/([^/]+)`]: (c, m) => {
      const sha = resolve(decodeURIComponent(m[1]));
      const commit = sha ? graph.get(sha) : undefined;
      if (!sha || !commit) return new Response("{}", { status: 404 });
      return {
        sha,
        commit: { message: commit.message, tree: { sha: commit.tree } },
        parents: commit.parents.map((p) => ({ sha: p })),
        files: page(commit.files, c.query),
      };
    },
    // one pattern for every compare, so a test's own route for it replaces this one
    [`GET ${REPO}/compare/(.+)`]: (c, m) => {
      const [baseRef, headRef] = decodeURIComponent(m[1]).split("...");
      // a test that sets the messages by hand gets them, without building the commits
      const canned = compares.get(`${baseRef}...${headRef}`);
      if (canned) return { commits: page(canned, c.query).map((message) => ({ commit: { message } })) };
      const base = resolve(baseRef);
      const head = resolve(headRef);
      if (!base || !head) return new Response("{}", { status: 404 });
      const ahead = added(base, head);
      const behind = added(head, base);
      const status = !ahead.length && !behind.length ? "identical" : !behind.length ? "ahead" : !ahead.length ? "behind" : "diverged";
      const commits = ahead.map((sha) => ({ sha, commit: { message: graph.get(sha)!.message }, parents: graph.get(sha)!.parents.map((p) => ({ sha: p })) }));
      return { status, ahead_by: ahead.length, behind_by: behind.length, total_commits: ahead.length, commits: page(commits, c.query) };
    },
    [`PATCH ${REPO}/git/refs/heads/(.+)`]: (c, m) => {
      if (git.fail.patch) return new Response("{}", { status: git.fail.patch });
      const branch = decodeURIComponent(m[1]);
      const { sha, force } = c.body as { sha: string; force?: boolean };
      const current = heads.get(branch);
      if (!current || !graph.has(sha)) return new Response("{}", { status: 422 });
      if (!force && !ancestors(sha).has(current)) return new Response(JSON.stringify({ message: "Update is not a fast forward" }), { status: 422 });
      heads.set(branch, sha);
      return { ref: `refs/heads/${branch}`, object: { sha } };
    },
    [`GET ${REPO}/pulls`]: (c) => {
      const head = c.query.get("head")?.split(":")[1];
      return pulls.filter((p) => p.state === (c.query.get("state") ?? "open") && (!head || p.head === head));
    },
    [`POST ${REPO}/pulls`]: (c) => {
      if (git.fail.pulls) return new Response("{}", { status: git.fail.pulls });
      const body = c.body as { head: string; base: string; title: string; body: string };
      if (pulls.some((p) => p.head === body.head && p.state === "open")) {
        return new Response(JSON.stringify({ message: "Validation Failed", errors: [{ message: `A pull request already exists for natea:${body.head}.` }] }), { status: 422 });
      }
      const number = nextPull++;
      pulls.push({ ...body, number, html_url: `https://github.com/natea/newenglandmusic/pull/${number}`, state: "open" });
      return new Response(JSON.stringify(pulls.at(-1)), { status: 201 });
    },
    [`GET ${REPO}/contents/(.+)`]: (c, m) =>
      contents(decodeURIComponent(m[1]), c.query.get("ref") ?? "", c.headers.get("accept") === "application/vnd.github.raw+json"),
    [`GET ${REPO}/issues`]: (c) => page([...issues.values()].map(({ comments, ...i }) => i), c.query),
    [`POST ${REPO}/issues`]: (c) => {
      if (tracked.failCreate) return new Response("{}", { status: tracked.failCreate });
      const { title, body } = c.body as { title: string; body: string };
      const number = tracked.nextNumber++;
      const created = { ...makeIssue(number, NATE), id: number + 5000, title, body, state_reason: null, parent_issue_url: null, comments: [] as GitHubComment[] };
      issues.set(number, created);
      const { comments, ...rest } = created;
      return new Response(JSON.stringify(rest), { status: 201 });
    },
    [`GET ${REPO}/issues/(\\d+)`]: (_c, m) => {
      const number = Number(m[1]);
      if (tracked.gone.has(number)) return new Response("{}", { status: 410 });
      if (tracked.fail[number]) return new Response("{}", { status: tracked.fail[number] });
      const { comments, ...rest } = get(m[1]);
      return rest;
    },
    [`PATCH ${REPO}/issues/(\\d+)`]: (c, m) => {
      const issue = get(m[1]);
      Object.assign(issue, c.body);
      return issue;
    },
    [`POST ${REPO}/issues/(\\d+)/sub_issues`]: (c, m) => {
      if (tracked.failAttach) return new Response("{}", { status: tracked.failAttach });
      const id = (c.body as { sub_issue_id: number }).sub_issue_id;
      const child = [...issues.values()].find((i) => (i as { id?: number }).id === id);
      if (!child) return new Response("{}", { status: 404 });
      (child as { parent_issue_url?: string }).parent_issue_url = `${REPO}/issues/${m[1]}`;
      return new Response("{}", { status: 201 });
    },
    [`POST ${REPO}/issues/(\\d+)/assignees`]: async (c, m) => {
      if (assign.delayMs) await Bun.sleep(assign.delayMs);
      if (assign.failAdd) return new Response("{}", { status: assign.failAdd });
      const assignees = assigneesOf(m[1]);
      for (const login of (c.body as { assignees: string[] }).assignees) {
        // like GitHub, someone it can't assign is left out of the answer, not refused
        const refused = [...assign.refuse].some((r) => sameLogin(r, login));
        if (!refused && !assignees.some((a) => sameLogin(a.login, login))) assignees.push({ login });
      }
      const { comments, ...rest } = get(m[1]);
      return new Response(JSON.stringify(rest), { status: 201 });
    },
    [`DELETE ${REPO}/issues/(\\d+)/assignees`]: async (c, m) => {
      if (assign.delayMs) await Bun.sleep(assign.delayMs);
      if (assign.failRemove) return new Response("{}", { status: assign.failRemove });
      const issue = get(m[1]);
      const gone = (c.body as { assignees: string[] }).assignees;
      issue.assignees = assigneesOf(m[1]).filter((a) => !gone.some((login) => sameLogin(login, a.login)));
      const { comments, ...rest } = issue;
      return rest;
    },
    [`GET ${REPO}/issues/comments/(\\d+)`]: (_c, m) => findComment(m[1]) ?? new Response("{}", { status: 404 }),
    [`PATCH ${REPO}/issues/comments/(\\d+)`]: (c, m) => {
      if (commentEdits.failEdit) return new Response("{}", { status: commentEdits.failEdit });
      const found = findComment(m[1]);
      if (!found) return new Response("{}", { status: 404 });
      found.body = (c.body as { body: string }).body;
      commentEdits.edits.push({ id: found.id, body: found.body });
      return found;
    },
    [`GET ${REPO}/issues/(\\d+)/comments`]: (c, m) => page(get(m[1]).comments, c.query),
    [`POST ${REPO}/issues/(\\d+)/comments`]: (c, m) => {
      const comment = { id: nextComment++, body: (c.body as { body: string }).body, user: NATE, created_at: new Date().toISOString() };
      get(m[1]).comments.push(comment);
      return comment;
    },
    [`POST ${REPO}/issues/(\\d+)/labels`]: (c, m) => {
      const issue = get(m[1]);
      for (const name of (c.body as { labels: string[] }).labels) {
        if (!issue.labels.some((l) => l.name === name)) issue.labels.push({ name });
      }
      return issue.labels;
    },
    [`DELETE ${REPO}/issues/(\\d+)/labels/(.+)`]: (_c, m) => {
      const issue = get(m[1]);
      issue.labels = issue.labels.filter((l) => l.name !== decodeURIComponent(m[2]));
      return issue.labels;
    },
    [`GET ${REPO}/git/ref/heads/(.+)`]: (_c, m) => {
      if (git.fail.ref) return new Response("{}", { status: git.fail.ref });
      const branch = decodeURIComponent(m[1]);
      return heads.has(branch) ? { ref: `refs/heads/${branch}`, object: { sha: heads.get(branch) } } : new Response("{}", { status: 404 });
    },
    [`GET ${REPO}/git/commits/([^/]+)`]: (_c, m) => ({ sha: m[1], tree: { sha: `tree-of-${m[1]}` } }),
    [`POST ${REPO}/git/trees`]: (c) => {
      if (git.fail.tree) return new Response("{}", { status: git.fail.tree });
      git.trees.push(c.body);
      return new Response(JSON.stringify({ sha: `tree${git.trees.length}` }), { status: 201 });
    },
    [`POST ${REPO}/git/commits`]: (c) => {
      if (git.fail.commit) return new Response("{}", { status: git.fail.commit });
      git.commits.push(c.body);
      const body = c.body as { message: string; tree: string; parents: string[] };
      const sha = `commit${git.commits.length}`;
      graph.set(sha, { parents: body.parents, message: body.message, tree: body.tree, files: [] });
      return new Response(JSON.stringify({ sha }), { status: 201 });
    },
    [`POST ${REPO}/git/refs`]: (c) => {
      const { ref, sha } = c.body as { ref: string; sha: string };
      const branch = ref.replace(/^refs\/heads\//, "");
      if (heads.has(branch)) return new Response("{}", { status: 422 });
      heads.set(branch, sha);
      return new Response(JSON.stringify({ ref, object: { sha } }), { status: 201 });
    },
    [`GET ${REPO}/labels`]: (c) => page(labels, c.query),
    [`POST ${REPO}/labels`]: (c) => {
      const label = c.body as GitHubLabel;
      labels.push(label);
      return label;
    },
  });
  return {
    ...server,
    issues,
    labels,
    files,
    refsRead,
    heads,
    compares,
    tracked,
    git,
    graph,
    pulls,
    assign,
    commentEdits,
    /** Adds a commit on top of `parent`, touching `files`, and returns its SHA. */
    commit(sha: string, parent: string, opts: { message?: string; files?: (string | FakeCommit["files"][number])[] } = {}) {
      const files = (opts.files ?? []).map((f) => (typeof f === "string" ? { filename: f, status: "modified" } : f));
      graph.set(sha, { parents: [parent], message: opts.message ?? `Commit ${sha}`, tree: `tree-of-${sha}`, files });
      return sha;
    },
    addIssue(
      number: number,
      user: User,
      opts: { labels?: string[]; comments?: { user: User; body: string }[]; pullRequest?: boolean; assignees?: string[] } = {},
    ) {
      const issue = {
        ...makeIssue(number, user),
        labels: (opts.labels ?? []).map((name) => ({ name })),
        assignees: (opts.assignees ?? []).map((login) => ({ login })),
        comments: (opts.comments ?? []).map((c) => ({ id: nextComment++, body: c.body, user: c.user, created_at: new Date().toISOString() })),
        ...(opts.pullRequest ? { pull_request: {} } : {}),
      };
      issues.set(number, issue);
      return issue;
    },
    labelsOf: (number: number) => get(String(number)).labels.map((l) => l.name),
    assigneesOf: (number: number) => assigneesOf(String(number)).map((a) => a.login),
    commentsOf: (number: number) => get(String(number)).comments,
  };
}

/** Fabro's REST API in memory: runs with a status, collected artifacts and waiting questions. */
export function fakeFabro() {
  type Run = {
    status: RunStatus;
    artifacts: (ArtifactEntry & { content: string })[];
    questions: FabroQuestion[];
    files?: { data: RunFile[]; meta: { truncated?: boolean } };
  };
  const runs = new Map<string, Run>();
  const answers: { runId: string; questionId: string; answer: FabroAnswer }[] = [];
  let answerStatus = 204; // Fabro answers 204 No Content when it accepts an answer
  /** Registered workflow versions by ID, as the bridge sent them. */
  const versions = new Map<string, { entrypoint: string; files: Record<string, string> }>();
  /** Every run Fabro created, with the intent it was created from. */
  const created: { id: string; intent: RunIntent }[] = [];
  const started: string[] = [];
  let runIds = ["RUN1", "RUN2", "RUN3", "RUN4"];
  const failures: { create?: { status: number; body: string }; start?: { status: number; body: string } } = {};
  const server = fakeServer({
    "POST /api/v1/workflow-versions": (c) => {
      const body = c.body as { entrypoint: string; files: Record<string, string> };
      const id = `wv-${new Bun.CryptoHasher("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 12)}`;
      versions.set(id, body);
      return new Response(JSON.stringify({ workflow_version_id: id }), { status: 201 });
    },
    "POST /api/v1/runs": (c) => {
      if (failures.create) return new Response(failures.create.body, { status: failures.create.status });
      const id = runIds[created.length] ?? `RUN${created.length + 1}`;
      created.push({ id, intent: c.body as RunIntent });
      runs.set(id, { status: { kind: "submitted" }, artifacts: [], questions: [] });
      return new Response(JSON.stringify({ id }), { status: 201 });
    },
    "POST /api/v1/runs/([^/]+)/start": (c, m) => {
      // Like Fabro, refuse a start without a JSON body.
      if (c.body === undefined || typeof c.body !== "object") {
        return new Response("Failed to parse the request body as JSON", { status: 400 });
      }
      if (failures.start) return new Response(failures.start.body, { status: failures.start.status });
      const run = runs.get(m[1]);
      if (!run) return new Response("{}", { status: 404 });
      if (run.status.kind !== "submitted") return new Response("{}", { status: 409 });
      started.push(m[1]);
      run.status = { kind: "running" };
      return { id: m[1] };
    },
    "GET /api/v1/runs/([^/]+)": (_c, m) => {
      const run = runs.get(m[1]);
      return run ? { id: m[1], lifecycle: { status: run.status } } : new Response("{}", { status: 404 });
    },
    "GET /api/v1/runs/([^/]+)/questions": (_c, m) => ({ data: runs.get(m[1])?.questions ?? [], meta: {} }),
    "POST /api/v1/runs/([^/]+)/questions/([^/]+)/answer": (c, m) => {
      answers.push({ runId: decodeURIComponent(m[1]), questionId: decodeURIComponent(m[2]), answer: c.body as FabroAnswer });
      return new Response(answerStatus === 204 ? null : "{}", { status: answerStatus });
    },
    "GET /api/v1/runs/([^/]+)/files": (_c, m) => runs.get(m[1])?.files ?? { data: [], meta: {} },
    "GET /api/v1/runs/([^/]+)/artifacts": (_c, m) => ({
      data: (runs.get(m[1])?.artifacts ?? []).map(({ content, ...e }) => e),
    }),
    "GET /api/v1/runs/([^/]+)/stages/([^/]+)/artifacts/download": (c, m) => {
      const entry = runs.get(m[1])?.artifacts.find(
        (a) => a.stage_id === decodeURIComponent(m[2]) && a.relative_path === c.query.get("filename") && String(a.retry) === c.query.get("retry"),
      );
      return entry ? new Response(entry.content) : new Response("{}", { status: 404 });
    },
  });
  return {
    ...server,
    runs,
    answers,
    versions,
    created,
    started,
    setRunIds(ids: string[]) {
      runIds = ids;
    },
    /** Makes creating, or starting, a run answer with an error. */
    fail(step: "create" | "start", status: number, body = "{}") {
      failures[step] = { status, body };
    },
    /** Lets creating, or starting, a run succeed again. */
    recover(step: "create" | "start") {
      delete failures[step];
    },
    setAnswerStatus(status: number) {
      answerStatus = status;
    },
    setRun(id: string, status: RunStatus, extra: Partial<Omit<Run, "status">> = {}) {
      runs.set(id, { status, artifacts: extra.artifacts ?? [], questions: extra.questions ?? [], files: extra.files });
    },
  };
}

export const TEST_DAYTONA_KEY = "dtn_test_key_never_logged";

/** Daytona's sandbox API in memory: sandboxes with labels and limits, paged as Daytona pages them. */
export function fakeDaytona() {
  const sandboxes: Sandbox[] = [];
  let pageSize = 100;
  let listStatus = 200;
  const refuse = new Set<string>(); // sandbox IDs whose limit changes are refused
  const find = (id: string) => sandboxes.find((s) => s.id === decodeURIComponent(id));
  const server = fakeServer({
    "GET /sandbox": (c) => {
      if (listStatus !== 200) return new Response("{}", { status: listStatus });
      const wanted = JSON.parse(c.query.get("labels") ?? "{}") as Record<string, string>;
      const matching = sandboxes.filter((s) => Object.entries(wanted).every(([k, v]) => s.labels?.[k] === v));
      const start = Number(c.query.get("cursor") ?? 0);
      const items = matching.slice(start, start + Math.min(pageSize, Number(c.query.get("limit") ?? 100)));
      const next = start + items.length;
      return { items, nextCursor: next < matching.length ? String(next) : null };
    },
    "POST /sandbox/([^/]+)/(autostop|autodelete|ttl)/(-?\\d+)": (_c, m) => {
      const sandbox = find(m[1]);
      if (!sandbox) return new Response("{}", { status: 404 });
      if (refuse.has(sandbox.id)) return new Response("{}", { status: 403 });
      const minutes = Number(m[3]);
      if (m[2] === "autostop") sandbox.autoStopInterval = minutes;
      if (m[2] === "autodelete") sandbox.autoDeleteInterval = minutes;
      if (m[2] === "ttl") sandbox.autoDestroyAt = new Date(Date.now() + minutes * 60_000).toISOString();
      return {};
    },
    "DELETE /sandbox/([^/]+)": (_c, m) => {
      const i = sandboxes.findIndex((s) => s.id === decodeURIComponent(m[1]));
      if (i < 0) return new Response("{}", { status: 404 });
      sandboxes.splice(i, 1);
      return {};
    },
  });
  return {
    ...server,
    sandboxes,
    /** Adds a sandbox; by default one Fabro made for `runId`, with Fabro's own settings. */
    add(id: string, runId: string | null, extra: Partial<Sandbox> = {}) {
      const sandbox: Sandbox = {
        id,
        name: `petri-${runId}-I0`,
        state: "started",
        labels: runId ? { "sh.sandbox-driver.managed": "true", "petri.run": runId } : {},
        autoStopInterval: 0,
        autoDeleteInterval: -1,
        autoDestroyAt: null,
        ...extra,
      };
      sandboxes.push(sandbox);
      return sandbox;
    },
    setPageSize(n: number) {
      pageSize = n;
    },
    setListStatus(status: number) {
      listStatus = status;
    },
    refuse(id: string) {
      refuse.add(id);
    },
    /** The limit changes and deletions made, as "METHOD path". */
    changes: () => server.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`),
  };
}

/** A file a run added, as Fabro records it after the sandbox is gone: a patch and no contents. */
export function addedFile(name: string, text: string): RunFile {
  const lines = text.split("\n").slice(0, -1);
  const patch = `diff --git a/${name} b/${name}\nnew file mode 100644\nindex 0000000..1234567\n--- /dev/null\n+++ b/${name}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}\n`).join("")}`;
  return { change_kind: "added", new_file: { name, contents: null }, old_file: { name: "", contents: null }, unified_patch: patch };
}

/** A file a stage collected, as Fabro lists it. */
export function artifact(relativePath: string, content: string, opts: { retry?: number; stage?: string } = {}) {
  return { stage_id: opts.stage ?? "finish@1", node_slug: "finish", retry: opts.retry ?? 0, relative_path: relativePath, size: content.length, content };
}

/** A collected workflow result, as Fabro lists it. */
export function resultArtifact(result: unknown, opts: { retry?: number; stage?: string } = {}) {
  const content = typeof result === "string" ? result : JSON.stringify(result);
  return { stage_id: opts.stage ?? "report@1", node_slug: "report", retry: opts.retry ?? 0, relative_path: ".intentable/result.json", size: content.length, content };
}

/** A bridge wired to a fake GitHub, a fake Fabro and a fresh store. */
export function harness(
  opts: {
    runIds?: string[];
    /** Fabro answers 422 with this text when asked to create a run. */
    fabroFails?: string;
    /** No Fabro server answers at all. */
    fabroDown?: boolean;
    workflowRef?: string;
    runLinkBase?: string;
    hooks?: Partial<Hooks>;
    /** The issue owner's login; natea by default, as the setting's default. */
    issueOwner?: string;
    /** Whether the bridge keeps sub-issues; it does unless this is false. */
    tracker?: boolean;
  } = {},
) {
  const github = fakeGitHub();
  const fabro = fakeFabro();
  const daytona = fakeDaytona();
  if (opts.runIds) fabro.setRunIds(opts.runIds);
  if (opts.fabroFails) fabro.fail("create", 422, opts.fabroFails);
  const store = new Store(":memory:");
  const logs: string[] = [];
  const gh = new GitHub("test-token", github.url);
  const delivery = new Delivery({ store, github: gh, log: (m) => logs.push(m) });
  const api = new FabroApi(opts.fabroDown ? "http://127.0.0.1:9" : fabro.url, "test-dev-token", opts.runLinkBase);
  const assigner = new Assigner({ github: gh, issueOwner: opts.issueOwner ?? NATE.login, log: (m) => logs.push(m) });
  const hold: HoldBy = (issue, holder) => assigner.holdBy(issue, holder);
  const relay = new QuestionRelay({ store, github: gh, fabro: api, hold });
  const sandboxes = new SandboxLimiter({
    daytona: new Daytona(TEST_DAYTONA_KEY, daytona.url),
    fabro: api,
    limits: { idleMinutes: 30, deleteMinutes: 60, lifetimeMinutes: 180, buildLifetimeMinutes: 360 },
    store,
    log: (m) => logs.push(m),
  });
  let bridgeRef: Bridge | undefined;
  /** The Pages site as tests see it, and how far the clock has moved on. */
  const pages = { live: true, clockMs: 0, texts: new Map<string, string>(), missing: new Set<string>() };
  const watcher = new RunWatcher({
    store,
    github: gh,
    fabro: api,
    relay: (r) => relay.relay(r),
    deleteSandboxes: (runId) => sandboxes.deleteForRun(runId),
    onSpecReview: async (issue) => bridgeRef?.startSpec(issue),
    pageLive: async (url) => pages.live && !pages.missing.has(url),
    // a page the test hasn't published serves nothing; the Spek job puts its policy tag after the doctype
    pageText: async (url) => (pages.live ? (pages.texts.get(url) ?? null) : null),
    afterRevision: async (issue) => bridgeRef?.feedback.startPending(issue),
    now: () => Date.now() + pages.clockMs,
    hold,
    log: (m) => logs.push(m),
  });
  const bridge = new Bridge({
    webhookSecret: TEST_SECRET,
    intakeUsers: [ALEX.login, SAM.login, NATE.login],
    ownerLogin: NATE.login,
    store,
    github: gh,
    fabro: new RunStarter({ github: gh, fabro: api, workflowRef: opts.workflowRef }),
    tracker: opts.tracker === false ? undefined : new TaskTracker({ github: gh, store, log: (m) => logs.push(m) }),
    hold,
    now: () => Date.now() + pages.clockMs,
    delivery,
    hooks: {
      runStarted: (i, w, r) => watcher.runStarted(i, w, r),
      runStartFailed: (i, w, r) => watcher.runStartFailed(i, w, r),
      reply: (i, c) => relay.answer(i, c),
      ...opts.hooks,
    },
    log: (m) => logs.push(m),
  });
  bridgeRef = bridge;
  /** Every attempt to create a run, with the workflow its version came from. */
  const starts = () =>
    fabro.callsTo("POST", "/api/v1/runs").map((c) => {
      const intent = c.body as RunIntent;
      const version = fabro.versions.get(intent.workflow_version_id);
      return { workflow: version?.entrypoint.split("/")[2] ?? "", intent, version };
    });
  return {
    github,
    /** The bridge's own GitHub client, pointed at the fake. */
    gh,
    delivery,
    fabro,
    daytona,
    sandboxes,
    starts,
    store,
    bridge,
    watcher,
    pages,
    relay,
    logs,
    /** Sends a webhook and waits for the bridge to finish with it. */
    async send(event: string, payload: unknown, o: { delivery?: string; secret?: string | null } = {}) {
      const req = webhook(event, payload, o);
      const { response, done } = await bridge.handle(
        new Request("http://bridge/webhook", { method: "POST", headers: req.headers, body: req.body }),
      );
      await done;
      return response;
    },
    stop() {
      github.stop();
      fabro.stop();
      daytona.stop();
      store.close();
    },
  };
}
