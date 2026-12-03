import { moveState } from "./labels";
import { post } from "./comments";
import { PAGES_BASE } from "./config";
import { safeText } from "./drafts";
import type { GitHub } from "./github";
import type { Approval, RunRecord, Store } from "./store";

/** A change name, the same set the spec result accepts. */
const CHANGE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_NAME = 60;
/** The build's summary for the pull request's body, collected beside its result. */
export const PR_SUMMARY = ".intentable/pull-request.md";
/** GitHub accepts a far longer body; this keeps the pull request readable. */
const MAX_SUMMARY = 20_000;

/** A page of the site where a reviewer can see the change, as the build named it. */
export type PreviewPath = { path: string; check: string };

export type BuildResult = { change: string; message: string; outcome: "complete" | "stopped"; preview?: PreviewPath[] };

/** At most this many pages are linked from the preview's comment. */
const MAX_PREVIEW_PATHS = 8;
const MAX_CHECK = 120;
/** A path on the site: from its root, with no scheme, host or spaces. */
const SITE_PATH = /^\/(?!\/)[A-Za-z0-9\-._~!$&'()*+,;=:@%\/?#]{0,199}$/;

/**
 * The pages a build named for checking its preview, each a site path and what to look at there.
 * Entries that aren't a plain path with a short description are dropped; none is never a fault.
 */
export function previewPaths(raw: unknown): PreviewPath[] {
  if (!Array.isArray(raw)) return [];
  const paths: PreviewPath[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { path, check } = entry as Record<string, unknown>;
    if (typeof path !== "string" || !SITE_PATH.test(path)) continue;
    const text = safeText(check, MAX_CHECK);
    if (!text) continue;
    paths.push({ path, check: text });
    if (paths.length === MAX_PREVIEW_PATHS) break;
  }
  return paths;
}

/** A build run's result the bridge will use, or null: a message, an outcome and a change, with no labels and no state. */
export function checkBuildResult(raw: unknown): BuildResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const labels = r.labels ?? [];
  if (!Array.isArray(labels) || labels.length) return null;
  if (r.state !== undefined && r.state !== null) return null;
  if (typeof r.message !== "string" || !r.message.trim()) return null;
  if (r.outcome !== "complete" && r.outcome !== "stopped") return null;
  if (typeof r.change !== "string" || r.change.length > MAX_NAME || !CHANGE_NAME.test(r.change)) return null;
  const preview = previewPaths(r.preview);
  return { change: r.change, message: r.message, outcome: r.outcome, ...(preview.length ? { preview } : {}) };
}

/** Files a build may never touch: GitHub's workflows, Fabro's workflows, and the script the fork's Spek job runs. */
export function isProtected(path: string): boolean {
  return path.startsWith(".github/") || path.startsWith(".fabro/") || path === "bin/publish-spek-page";
}

const KEYWORD = String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b`;
const REFERENCE = String.raw`(?:https?:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:issues|pull)\/\d+|[\w.-]+\/[\w.-]+#\d+|#\d+)`;
/** A closing keyword, an optional colon, and one or more issue references, as GitHub reads them. */
const CLOSING = new RegExp(String.raw`(${KEYWORD})(\s*:?\s*)(${REFERENCE}(?:\s*(?:,|and)\s*${REFERENCE})*)`, "gi");

/** Whether text would close an issue when merged into the default branch: a closing keyword followed by a reference. */
export function closesIssue(text: string): boolean {
  CLOSING.lastIndex = 0;
  return CLOSING.test(text);
}

/** An issue reference written as plain words, which GitHub neither links nor closes. */
function plainReference(ref: string): string {
  const url = ref.match(/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/(\d+)/i);
  if (url) return `${url[1]} issue ${url[2]}`;
  const cross = ref.match(/^([\w.-]+\/[\w.-]+)#(\d+)$/);
  if (cross) return `${cross[1]} issue ${cross[2]}`;
  return `issue ${ref.slice(1)}`;
}

/**
 * The agent's summary made inert for the pull request's body: references after a closing keyword
 * become plain words, `@` mentions become code, and `<!--` is escaped. It stays readable Markdown.
 */
export function inertSummary(text: string): string {
  const cut = text.length > MAX_SUMMARY ? `${text.slice(0, MAX_SUMMARY).replace(/\s+\S*$/, "")}…` : text;
  return cut
    .replace(CLOSING, (_all, keyword: string, sep: string, refs: string) =>
      `${keyword}${sep}${refs.replace(new RegExp(REFERENCE, "gi"), plainReference)}`,
    )
    .replace(/(^|[^\w`])@([A-Za-z0-9][\w-]*)/g, (_all, before: string, name: string) => `${before}\`@${name}\``)
    .replace(/<!--/g, "&lt;!--");
}

/** The pull request's body: what it builds, the cleaned summary, and the links, naming the issue without closing it. */
export function pullRequestBody(opts: { issue: number; change: string; runLink: string; summary: string | null }): string {
  const page = `${PAGES_BASE}/changes/${opts.change}/#/changes/${opts.change}`;
  const parts = [`Builds the change \`${opts.change}\` for issue #${opts.issue}, as its [proposal](${page}) describes.`];
  if (opts.summary?.trim()) parts.push(inertSummary(opts.summary.trim()));
  parts.push(`Issue #${opts.issue} · [proposal](${page}) · ${opts.runLink}`);
  return `${parts.join("\n\n")}\n`;
}

export const BUILD_REPLIES = {
  notPublished: "The agent's work couldn't be published. Nate will look at it.",
  stopped: "The agent stopped before finishing the build, so nothing was published. Nate will look at it.",
  noPullRequest: (branch: string) => `The agent's work is on \`${branch}\`, but the pull request couldn't be opened. Nate will look at it.`,
  pullRequest: (pr: { number: number; html_url: string }) => `Nate can review it in [pull request #${pr.number}](${pr.html_url}).`,
};

export type PublishOutcome =
  | { kind: "published"; pullRequest: { number: number; html_url: string } }
  | { kind: "stopped" }
  | { kind: "refused"; reason: string }
  | { kind: "no-pull-request"; reason: string };

/** Puts a succeeded build run's work on its draft branch, opens the pull request and tells the issue. */
export class BuildPublisher {
  constructor(private readonly deps: { github: GitHub; store: Store; log?: (message: string) => void }) {}

  private log(message: string): void {
    this.deps.log?.(message);
  }

  /**
   * Checks the run branch, fast-forwards the draft branch to it (unless it already holds the run's
   * head) and opens the pull request, commenting on the issue at each end. `runLink` is the line
   * linking the run. Never force-updates, rewrites or deletes a branch.
   */
  async publish(record: RunRecord, approval: Approval, result: BuildResult, summary: string | null, runLink: string): Promise<PublishOutcome> {
    const { github, store } = this.deps;
    const issue = record.issue;
    const branch = `change/${approval.change}`;
    if (result.outcome === "stopped") {
      await post(github, issue, `${result.message}\n\n${BUILD_REPLIES.stopped}\n\n${runLink}`);
      return { kind: "stopped" };
    }
    const refuse = async (reason: string, named?: string) => {
      this.log(`build run ${record.runId} for issue ${issue}: not published: ${reason}`);
      await post(github, issue, `${BUILD_REPLIES.notPublished}${named ? ` (${named})` : ""}\n\n${runLink}`);
      return { kind: "refused", reason } as const;
    };
    let head: string;
    try {
      const checked = await this.check(record, approval);
      if (typeof checked !== "string") return refuse(checked.reason, checked.named);
      head = checked;
      const onBranch = await github.compare(head, branch);
      const alreadyThere = onBranch && (onBranch.status === "identical" || onBranch.status === "ahead");
      if (!alreadyThere && (await github.fastForward(branch, head)) === "refused") {
        return refuse(`${branch} moved since the run started, so it can't be fast-forwarded`);
      }
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error));
    }
    store.setBuildHead(issue, head);
    // the work is on the draft branch: from here nothing is reported as unpublished
    let pullRequest: { number: number; html_url: string };
    try {
      const title = (await github.issue(issue)).title;
      const body = pullRequestBody({ issue, change: approval.change, runLink, summary });
      const base = await github.defaultBranch();
      const opened = await github.createPullRequest({ head: branch, base, title, body });
      const found = opened === "exists" ? await github.openPullRequestFrom(branch) : opened;
      if (!found) throw new Error(`GitHub said a pull request from ${branch} exists, but listed none`);
      pullRequest = found;
      store.setPullRequest(issue, found.number);
      store.setPreviewPaths(issue, result.preview ?? []);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.log(`build run ${record.runId} for issue ${issue}: work is on ${branch}, but the pull request failed: ${reason}`);
      try {
        await post(github, issue, `${BUILD_REPLIES.noPullRequest(branch)}\n\n${runLink}`);
      } catch (postError) {
        this.log(`saying so on issue ${issue} failed too: ${postError}`);
      }
      return { kind: "no-pull-request", reason };
    }
    try {
      await post(github, issue, `${result.message}\n\n${BUILD_REPLIES.pullRequest(pullRequest)} ${runLink}`);
    } catch (error) {
      this.log(`build of issue ${issue} is published as pull request #${pullRequest.number}, but the comment failed: ${error}`);
    }
    try {
      await moveState(github, issue, "awaiting-merge", "delivery");
    } catch (error) {
      // catch-up makes the move later
      this.log(`build of issue ${issue} is published as pull request #${pullRequest.number}, but moving it to awaiting-merge failed: ${error}`);
    }
    return { kind: "published", pullRequest };
  }

  /**
   * The run branch's head when it may be published, or why not: it must exist, add at least one
   * commit to the commit the run targeted and nothing else, and every commit after the G2 commit
   * must be fully listed, touch no protected file and close no issue.
   */
  private async check(record: RunRecord, approval: Approval): Promise<string | { reason: string; named?: string }> {
    const { github } = this.deps;
    const runBranch = `fabro/run/${record.runId}`;
    const run = await github.branchCommit(runBranch);
    if (!run) return { reason: `${runBranch} doesn't exist` };
    const target = record.targetSha ?? approval.g2Sha;
    const built = await github.compare(target, run.sha);
    if (!built || built.status !== "ahead" || built.behindBy !== 0 || built.aheadBy < 1) {
      return { reason: `${runBranch} doesn't only add commits to ${target} (${built?.status ?? "missing"})` };
    }
    const afterG2 = target === approval.g2Sha ? built : await github.compare(approval.g2Sha, run.sha);
    if (!afterG2 || afterG2.status !== "ahead") return { reason: `${runBranch} doesn't hold the G2 commit ${approval.g2Sha}` };
    for (const commit of afterG2.commits) {
      const short = commit.sha.slice(0, 7);
      if (closesIssue(commit.message)) return { reason: `commit ${commit.sha} would close an issue`, named: `commit ${short} would close an issue when merged` };
      const { files, complete } = await github.commitFiles(commit.sha);
      if (!complete) return { reason: `GitHub couldn't list every file of commit ${commit.sha}`, named: `commit ${short} has too many files to check` };
      const touched = files.find((f) => isProtected(f.filename) || (f.previous_filename !== undefined && isProtected(f.previous_filename)));
      if (touched) {
        const path = isProtected(touched.filename) ? touched.filename : touched.previous_filename;
        return { reason: `commit ${commit.sha} touches ${path}`, named: `commit ${short} touches \`${path}\`, which a build may not change` };
      }
    }
    return run.sha;
  }
}
