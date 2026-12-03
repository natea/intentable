import { TARGET_REPO } from "./config";

export type GitHubUser = { login: string; id: number };
export type GitHubIssue = {
  number: number;
  title: string;
  body: string | null;
  user: GitHubUser;
  labels: { name: string }[];
  state?: "open" | "closed";
  pull_request?: unknown;
  created_at?: string;
  assignees?: { login: string }[];
};
/** An issue as a sync reads it. */
export type TrackedIssue = {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed";
  state_reason?: string | null;
  parent_issue_url?: string | null;
};
export type GitHubComment = { id: number; body: string; user: GitHubUser; created_at: string };
export type GitHubLabel = { name: string; description?: string | null };
/** A commit as the comparison lists it: its SHA, message and how many parents it has. */
export type CompareCommit = { sha: string; message: string; parents: number };
export type Comparison = { status: string; aheadBy: number; behindBy: number; commits: CompareCommit[] };
/** A file a commit touched; a rename also names where the file was. */
export type CommitFile = { filename: string; previous_filename?: string; status?: string };
export type PullRequest = { number: number; html_url: string };
/** A pull request as far as delivery needs it (see change-delivery). */
export type PullRequestState = { number: number; state: "open" | "closed"; merged: boolean; mergeSha: string | null; head: string };
/** A deployment GitHub reports as succeeded, with the address it serves. */
export type Deployment = { sha: string; url: string };

/** GitHub lists at most this many files of one commit, however many pages are read. */
export const MAX_COMMIT_FILES = 3000;

/** The few GitHub REST calls the bridge makes, all on the target repository. */
export class GitHub {
  constructor(
    private readonly token: string,
    private readonly baseUrl = "https://api.github.com",
    private readonly repo = TARGET_REPO,
  ) {}

  private async call(method: string, path: string, body?: unknown, accept = "application/vnd.github+json"): Promise<Response> {
    const response = await fetch(`${this.baseUrl}/repos/${this.repo}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        accept,
        "x-github-api-version": "2022-11-28",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok && response.status !== 404) {
      throw new Error(`GitHub ${method} ${path} answered ${response.status}`);
    }
    return response;
  }

  /** Every page of a list endpoint, 100 items at a time. */
  private async all<T>(path: string): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; ; page++) {
      const sep = path.includes("?") ? "&" : "?";
      const response = await this.call("GET", `${path}${sep}per_page=100&page=${page}`);
      const batch = (await response.json()) as T[];
      items.push(...batch);
      if (batch.length < 100) return items;
    }
  }

  async issue(number: number): Promise<GitHubIssue> {
    return (await this.call("GET", `/issues/${number}`)).json() as Promise<GitHubIssue>;
  }

  /** The issue's comments, oldest first. */
  comments(number: number): Promise<GitHubComment[]> {
    return this.all<GitHubComment>(`/issues/${number}/comments`);
  }

  /** Open issues; GitHub includes pull requests, which callers skip. */
  openIssues(): Promise<GitHubIssue[]> {
    return this.all<GitHubIssue>("/issues?state=open");
  }

  /** Posts a comment and returns its ID. */
  async comment(number: number, body: string): Promise<number> {
    return ((await (await this.call("POST", `/issues/${number}/comments`, { body })).json()) as { id: number }).id;
  }

  /** One issue comment, or null when it is gone. */
  async getComment(id: number): Promise<{ id: number; body: string } | null> {
    const response = await this.call("GET", `/issues/comments/${id}`);
    if (response.status === 404) return null;
    const found = (await response.json()) as { id: number; body: string };
    return { id: found.id, body: found.body };
  }

  /** Replaces an issue comment's text; an edit sends no notification. */
  async editComment(id: number, body: string): Promise<void> {
    await this.strict("PATCH", `/issues/comments/${id}`, { body });
  }

  async addLabels(number: number, labels: string[]): Promise<void> {
    if (labels.length) await this.call("POST", `/issues/${number}/labels`, { labels });
  }

  async removeLabel(number: number, label: string): Promise<void> {
    await this.call("DELETE", `/issues/${number}/labels/${encodeURIComponent(label)}`);
  }

  /** Assigns a person, and returns who is assigned in GitHub's answer, which leaves out anyone it won't assign. */
  async addAssignee(number: number, login: string): Promise<string[]> {
    return assigneesIn(await this.strict("POST", `/issues/${number}/assignees`, { assignees: [login] }));
  }

  /** Unassigns a person, and returns who is still assigned. */
  async removeAssignee(number: number, login: string): Promise<string[]> {
    return assigneesIn(await this.strict("DELETE", `/issues/${number}/assignees`, { assignees: [login] }));
  }

  labels(): Promise<GitHubLabel[]> {
    return this.all<GitHubLabel>("/labels");
  }

  /** The repository's default branch and the commit at its head. */
  async defaultBranchHead(): Promise<{ branch: string; sha: string }> {
    const branch = ((await (await this.call("GET", "")).json()) as { default_branch: string }).default_branch;
    return this.branchHead(branch);
  }

  /** A branch and the commit at its head; fails when the branch doesn't exist. */
  async branchHead(branch: string): Promise<{ branch: string; sha: string }> {
    const response = await this.call("GET", `/commits/${encodeURIComponent(branch)}`);
    if (response.status === 404) throw new Error(`${this.repo} has no branch ${branch}`);
    return { branch, sha: ((await response.json()) as { sha: string }).sha };
  }

  /**
   * Every file under a folder at a ref, keyed by its path from the repository root, as text;
   * null when the folder doesn't exist there.
   */
  async folder(path: string, ref: string): Promise<Record<string, string> | null> {
    const contents = async (p: string) => this.call("GET", `/contents/${encodePath(p)}?ref=${encodeURIComponent(ref)}`);
    const listing = await contents(path);
    if (listing.status === 404) return null;
    const items = (await listing.json()) as unknown;
    if (!Array.isArray(items)) return null; // a file, not a folder
    const files: Record<string, string> = {};
    for (const item of items as { type: string; path: string }[]) {
      if (item.type === "dir") {
        Object.assign(files, (await this.folder(item.path, ref)) ?? {});
      } else if (item.type === "file") {
        const raw = await this.call("GET", `/contents/${encodePath(item.path)}?ref=${encodeURIComponent(ref)}`, undefined, "application/vnd.github.raw+json");
        files[item.path] = await raw.text();
      }
    }
    return files;
  }

  async createLabel(label: { name: string; description: string; color: string }): Promise<void> {
    await this.call("POST", "/labels", label);
  }

  /** A call whose status the caller reads; fails only when GitHub can't be reached. */
  private async raw(method: string, path: string, body?: unknown): Promise<Response> {
    return fetch(`${this.baseUrl}/repos/${this.repo}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  /** A call that fails on any answer but success, a 404 and a 410 included. */
  private async strict(method: string, path: string, body?: unknown): Promise<Response> {
    const response = await this.raw(method, path, body);
    if (!response.ok) throw new Error(`GitHub ${method} ${path} answered ${response.status}`);
    return response;
  }

  /** A file's text at a ref, or null when it, or the ref, isn't there. */
  async fileText(path: string, ref: string): Promise<string | null> {
    const response = await this.call("GET", `/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`, undefined, "application/vnd.github.raw+json");
    return response.status === 404 ? null : response.text();
  }

  /** The names directly in a folder at a ref, or null when it isn't there. */
  async folderNames(path: string, ref: string): Promise<string[] | null> {
    const response = await this.call("GET", `/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`);
    if (response.status === 404) return null;
    const items = (await response.json()) as unknown;
    return Array.isArray(items) ? (items as { name: string }[]).map((i) => i.name) : null;
  }

  /** The messages of the commits on `head` since `base`, every page; null when either isn't there. */
  async commitMessages(base: string, head: string): Promise<string[] | null> {
    const messages: string[] = [];
    for (let page = 1; ; page++) {
      const response = await this.call("GET", `/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=100&page=${page}`);
      if (response.status === 404) return null;
      const { commits } = (await response.json()) as { commits: { commit: { message: string } }[] };
      messages.push(...commits.map((c) => c.commit.message));
      if (commits.length < 100) return messages;
    }
  }

  async trackedIssue(number: number): Promise<TrackedIssue> {
    return (await this.strict("GET", `/issues/${number}`)).json() as Promise<TrackedIssue>;
  }

  async createIssue(title: string, body: string): Promise<TrackedIssue> {
    return (await this.strict("POST", "/issues", { title, body })).json() as Promise<TrackedIssue>;
  }

  async editIssue(number: number, fields: { title?: string; body?: string; state?: "open" | "closed"; state_reason?: string }): Promise<void> {
    await this.strict("PATCH", `/issues/${number}`, fields);
  }

  /** Attaches an issue, by its numeric ID and not its number, as a sub-issue of `parent`. */
  async addSubIssue(parent: number, subIssueId: number): Promise<void> {
    await this.strict("POST", `/issues/${parent}/sub_issues`, { sub_issue_id: subIssueId });
  }

  /** The repository's default branch. */
  async defaultBranch(): Promise<string> {
    return ((await (await this.call("GET", "")).json()) as { default_branch: string }).default_branch;
  }

  /** A branch's head commit and its tree, or null when the branch doesn't exist. */
  async branchCommit(branch: string): Promise<{ sha: string; tree: string } | null> {
    const response = await this.call("GET", `/commits/${encodeURIComponent(branch)}`);
    if (response.status === 404) return null;
    const commit = (await response.json()) as { sha: string; commit: { tree: { sha: string } } };
    return { sha: commit.sha, tree: commit.commit.tree.sha };
  }

  /** Makes a commit with `tree` on top of `parent` that changes nothing, and returns its SHA. */
  async createEmptyCommit(opts: { parent: string; tree: string; message: string }): Promise<string> {
    const response = await this.raw("POST", "/git/commits", { message: opts.message, tree: opts.tree, parents: [opts.parent] });
    if (response.status !== 201) throw new Error(`GitHub commit answered ${response.status}`);
    return ((await response.json()) as { sha: string }).sha;
  }

  /**
   * Moves `branch` to `sha`, only as a fast-forward: "refused" when GitHub answers 422, as it
   * does when `sha` doesn't hold the branch's head. Any other failure is thrown.
   */
  async fastForward(branch: string, sha: string): Promise<"moved" | "refused"> {
    const response = await this.raw("PATCH", `/git/refs/heads/${encodePath(branch)}`, { sha, force: false });
    if (response.status === 200) return "moved";
    if (response.status === 422) return "refused";
    throw new Error(`GitHub fast-forward of ${branch} answered ${response.status}`);
  }

  /** How `head` stands against `base`, with every commit `head` adds, oldest first; null when either is missing. */
  async compare(base: string, head: string): Promise<Comparison | null> {
    type Page = {
      status: string;
      ahead_by: number;
      behind_by: number;
      total_commits: number;
      commits: { sha: string; commit: { message: string }; parents: unknown[] }[];
    };
    const commits: CompareCommit[] = [];
    let first: Page | null = null;
    for (let page = 1; ; page++) {
      const response = await this.call("GET", `/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=100&page=${page}`);
      if (response.status === 404) return null;
      const body = (await response.json()) as Page;
      first ??= body;
      commits.push(...body.commits.map((c) => ({ sha: c.sha, message: c.commit.message, parents: c.parents.length })));
      if (body.commits.length < 100 || commits.length >= first.total_commits) break;
    }
    return { status: first.status, aheadBy: first.ahead_by, behindBy: first.behind_by, commits };
  }

  /** Every file a commit touched, reading every page; `complete` is false when GitHub's cap may have cut the list. */
  async commitFiles(sha: string): Promise<{ files: CommitFile[]; complete: boolean }> {
    const files: CommitFile[] = [];
    for (let page = 1; ; page++) {
      const response = await this.call("GET", `/commits/${encodeURIComponent(sha)}?per_page=100&page=${page}`);
      if (response.status === 404) throw new Error(`GitHub has no commit ${sha}`);
      const batch = ((await response.json()) as { files?: CommitFile[] }).files ?? [];
      files.push(...batch.map((f) => ({ filename: f.filename, previous_filename: f.previous_filename, status: f.status })));
      if (batch.length < 100) break;
    }
    return { files, complete: files.length < MAX_COMMIT_FILES };
  }

  /** Whether a file or folder exists at a ref. */
  async pathExists(path: string, ref: string): Promise<boolean> {
    const response = await this.call("GET", `/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`);
    return response.status !== 404;
  }

  /** Opens a pull request; "exists" when GitHub answers 422 because one is already open from `head`. */
  async createPullRequest(opts: { head: string; base: string; title: string; body: string }): Promise<PullRequest | "exists"> {
    const response = await this.raw("POST", "/pulls", opts);
    if (response.status === 201) {
      const pr = (await response.json()) as PullRequest;
      return { number: pr.number, html_url: pr.html_url };
    }
    if (response.status === 422) {
      const text = await response.text();
      if (/already exists/i.test(text)) return "exists";
    }
    throw new Error(`GitHub pull request answered ${response.status}`);
  }

  /** One pull request's state, merge and head branch; null when GitHub has none by that number. */
  async pullRequest(number: number): Promise<PullRequestState | null> {
    const response = await this.call("GET", `/pulls/${number}`);
    if (response.status === 404) return null;
    const pr = (await response.json()) as { number: number; state: "open" | "closed"; merged?: boolean; merged_at?: string | null; merge_commit_sha: string | null; head: { ref: string } };
    const merged = pr.merged ?? Boolean(pr.merged_at);
    return { number: pr.number, state: pr.state, merged, mergeSha: merged ? pr.merge_commit_sha : null, head: pr.head.ref };
  }

  /** The newest deployment in `environment` whose latest status is success, if any among the newest 30. */
  async latestDeployment(environment: string): Promise<Deployment | null> {
    const response = await this.call("GET", `/deployments?environment=${encodeURIComponent(environment)}&per_page=30`);
    const deployments = (await response.json()) as { id: number; sha: string }[];
    for (const d of deployments) {
      const statuses = (await (await this.call("GET", `/deployments/${d.id}/statuses?per_page=1`)).json()) as { state: string; environment_url?: string }[];
      if (statuses[0]?.state === "success") return { sha: d.sha, url: statuses[0].environment_url ?? "" };
    }
    return null;
  }

  /** Runs a GraphQL query or mutation, for the project board; GraphQL's own errors are thrown. */
  async graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    const response = await fetch(`${this.baseUrl}/graphql`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    if (!response.ok) throw new Error(`GitHub GraphQL answered ${response.status}`);
    const body = (await response.json()) as { data?: T; errors?: { message: string }[] };
    if (body.errors?.length) throw new Error(`GitHub GraphQL: ${body.errors.map((e) => e.message).join("; ")}`);
    return body.data as T;
  }

  /** An issue's node ID, which the project board needs. */
  async issueNodeId(number: number): Promise<string> {
    return ((await (await this.call("GET", `/issues/${number}`)).json()) as { node_id: string }).node_id;
  }

  /** The open pull request from `branch` on this repository, if any. */
  async openPullRequestFrom(branch: string): Promise<PullRequest | null> {
    const owner = this.repo.split("/")[0];
    const response = await this.call("GET", `/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`);
    const pulls = (await response.json()) as PullRequest[];
    return pulls[0] ? { number: pulls[0].number, html_url: pulls[0].html_url } : null;
  }

  /**
   * Makes one commit on top of `parent` that sets `files` (text, by path from the root) and removes
   * `removed`, and changes nothing else; it moves no branch. Returns the new commit's SHA. Any
   * GitHub answer but success is thrown.
   */
  async commitTree(opts: { parent: string; files: Record<string, string>; removed: string[]; message: string }): Promise<string> {
    const expect = async (response: Response, what: string, ok: number[]) => {
      if (!ok.includes(response.status)) throw new Error(`GitHub ${what} answered ${response.status}`);
      return response;
    };
    const base = (await (await expect(await this.raw("GET", `/git/commits/${opts.parent}`), "parent commit", [200])).json()) as {
      tree: { sha: string };
    };
    const tree = (await (
      await expect(
        await this.raw("POST", "/git/trees", {
          base_tree: base.tree.sha,
          tree: [
            ...Object.entries(opts.files).map(([path, content]) => ({ path, mode: "100644", type: "blob", content })),
            ...opts.removed.map((path) => ({ path, mode: "100644", type: "blob", sha: null })),
          ],
        }),
        "tree",
        [201],
      )
    ).json()) as { sha: string };
    const commit = (await (
      await expect(await this.raw("POST", "/git/commits", { message: opts.message, tree: tree.sha, parents: [opts.parent] }), "commit", [201])
    ).json()) as { sha: string };
    return commit.sha;
  }

  /**
   * Creates the branch `branch` at a new commit on top of `baseSha` that adds `files` (text, by
   * path from the root) and changes nothing else. It only ever creates: "exists" when the branch,
   * or `mustBeAbsent` at the base, is already there. Any other GitHub answer is thrown.
   */
  async createBranchWithFiles(opts: {
    branch: string;
    baseSha: string;
    files: Record<string, string>;
    message: string;
    mustBeAbsent: string;
  }): Promise<"created" | "exists"> {
    const expect = async (response: Response, what: string, ok: number[]) => {
      if (!ok.includes(response.status)) throw new Error(`GitHub ${what} answered ${response.status}`);
      return response;
    };
    const ref = await this.raw("GET", `/git/ref/heads/${encodePath(opts.branch)}`);
    if (ref.status === 200) return "exists";
    await expect(ref, "branch lookup", [404]);
    const folder = await this.raw("GET", `/contents/${encodePath(opts.mustBeAbsent)}?ref=${encodeURIComponent(opts.baseSha)}`);
    if (folder.status === 200) return "exists";
    await expect(folder, "folder lookup", [404]);
    const base = (await (await expect(await this.raw("GET", `/git/commits/${opts.baseSha}`), "base commit", [200])).json()) as {
      tree: { sha: string };
    };
    const tree = (await (
      await expect(
        await this.raw("POST", "/git/trees", {
          base_tree: base.tree.sha,
          tree: Object.entries(opts.files).map(([path, content]) => ({ path, mode: "100644", type: "blob", content })),
        }),
        "tree",
        [201],
      )
    ).json()) as { sha: string };
    const commit = (await (
      await expect(
        await this.raw("POST", "/git/commits", { message: opts.message, tree: tree.sha, parents: [opts.baseSha] }),
        "commit",
        [201],
      )
    ).json()) as { sha: string };
    const created = await this.raw("POST", "/git/refs", { ref: `refs/heads/${opts.branch}`, sha: commit.sha });
    if (created.status === 422) return "exists"; // made in the meantime
    await expect(created, "branch", [201]);
    return "created";
  }
}

async function assigneesIn(response: Response): Promise<string[]> {
  return (((await response.json()) as GitHubIssue).assignees ?? []).map((a) => a.login);
}

function encodePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}
