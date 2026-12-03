import { post } from "./comments";
import type { Deployment, GitHub } from "./github";
import { stateOf } from "./issue";
import { moveState } from "./labels";
import type { Store } from "./store";

/** The environment Render reports deploys of `main` in, unless the settings name another. */
export const DEFAULT_DEPLOY_ENVIRONMENT = "main - newenglandmusic";

/** A pull request's preview environment on GitHub, unless the settings name another; `{pr}` is its number. */
export const DEFAULT_PREVIEW_ENVIRONMENT = "preview-pr-{pr}";

export const DELIVERY_REPLIES = {
  live: (url: string) => `This change is live on the site: ${url}`,
  /** The preview's address, and each page the build named, linked into the preview. */
  preview: (url: string, paths: { path: string; check: string }[]) => {
    const base = url.replace(/\/+$/, "");
    const lines = [`The preview of this change is ready to check before it's merged: ${base}/`];
    if (paths.length) {
      lines.push("", "Where to look:", ...paths.map((p) => `- [${p.check}](${base}${p.path})`));
    }
    lines.push("", "Merging the pull request puts the change on the live site.");
    return lines.join("\n");
  },
};

/**
 * What happens to an issue after its build's pull request opens (see change-delivery): it waits
 * for the merge, then for a deploy of the merge commit, then is closed. Every step reads the
 * state from GitHub, so a webhook, catch-up or both may call it, as often as they like.
 */
export class Delivery {
  constructor(
    private readonly deps: {
      store: Store;
      github: GitHub;
      environment?: string;
      /** The preview environments' name, with `{pr}` for the pull request's number. */
      previewEnvironment?: string;
      log?: (message: string) => void;
    },
  ) {}

  private get environment(): string {
    return this.deps.environment || DEFAULT_DEPLOY_ENVIRONMENT;
  }

  /** A pull request's preview environment. */
  private previewEnvironment(pullRequest: number): string {
    return (this.deps.previewEnvironment || DEFAULT_PREVIEW_ENVIRONMENT).replace("{pr}", String(pullRequest));
  }

  /** The pull request whose preview an environment is, or null when it is none. */
  private previewOf(environment: string): number | null {
    const [before, after] = (this.deps.previewEnvironment || DEFAULT_PREVIEW_ENVIRONMENT).split("{pr}");
    if (!environment.startsWith(before) || !environment.endsWith(after)) return null;
    const number = environment.slice(before.length, environment.length - after.length);
    return /^[1-9][0-9]*$/.test(number) ? Number(number) : null;
  }

  /** A pull request opened or reopened: if it is from a confirmed change's draft branch, it is the one followed. */
  async pullRequestOpened(number: number, head: string): Promise<void> {
    if (!head.startsWith("change/")) return;
    const approval = this.deps.store.approvalByChange(head.slice("change/".length));
    if (!approval || approval.pullRequest === number) return;
    this.deps.store.setPullRequest(approval.issue, number);
    this.deps.log?.(`issue ${approval.issue}: following pull request #${number} from ${head}`);
  }

  /** A pull request closed, merged or not: its issue moves on as far as it has got. */
  async pullRequestClosed(number: number): Promise<void> {
    const approval = this.deps.store.approvalByPullRequest(number);
    if (approval) await this.advance(approval.issue);
  }

  /** A deploy GitHub reports as succeeded: each issue waiting in `merged` whose merge it holds is done. */
  async deployed(environment: string, deployment: Deployment): Promise<void> {
    const preview = this.previewOf(environment);
    if (preview !== null) {
      // a pull request's preview is up: its issue, if the bridge follows that pull request, is ready to check
      const approval = this.deps.store.approvalByPullRequest(preview);
      if (approval) await this.advance(approval.issue, undefined, deployment);
      return;
    }
    if (environment !== this.environment) return;
    for (const issue of await this.deps.github.openIssues()) {
      if (issue.pull_request || stateOf(issue.labels) !== "merged") continue;
      await this.advance(issue.number, deployment);
    }
  }

  /** Catch-up: every open issue past its pull request, taken as far as it has got. */
  async catchUp(): Promise<void> {
    let deployment: Deployment | null | undefined;
    for (const issue of await this.deps.github.openIssues()) {
      const state = stateOf(issue.labels);
      if (issue.pull_request || !["building", "awaiting-merge", "preview-ready", "merged", "deployed"].includes(state ?? "")) continue;
      if (!this.deps.store.approval(issue.number)?.pullRequest) continue;
      try {
        // the environment's latest deploy is read once, and only if some issue needs it
        if (state === "merged" || state === "awaiting-merge" || state === "preview-ready" || state === "building") {
          deployment ??= await this.deps.github.latestDeployment(this.environment);
        }
        await this.advance(issue.number, deployment ?? undefined);
      } catch (error) {
        this.deps.log?.(`catching up the delivery of issue ${issue.number} failed: ${error}`);
      }
    }
  }

  /**
   * Takes one issue from where its labels say it is, one checked step at a time: an open or
   * merged pull request moves it from building to awaiting-merge, its preview's successful deploy
   * to preview-ready with the preview's comment, a merge to merged, and a deploy holding the merge
   * commit to deployed, with the live comment and the close. `preview` is a preview deploy just
   * reported; without it, the pull request's preview environment is read.
   */
  async advance(issue: number, deployment?: Deployment, preview?: Deployment): Promise<void> {
    const { store, github, log } = this.deps;
    for (let step = 0; step < 5; step++) {
      const approval = store.approval(issue);
      if (!approval?.pullRequest) return;
      const found = await github.issue(issue);
      const state = stateOf(found.labels);
      if (state === "deployed") {
        if (found.state !== "closed") await github.editIssue(issue, { state: "closed", state_reason: "completed" });
        return;
      }
      if (found.state === "closed") return;
      if (state === "building" || state === "awaiting-merge" || state === "preview-ready") {
        const pr = await github.pullRequest(approval.pullRequest);
        if (!pr) return;
        if (state === "building") {
          if (!(await moveState(github, issue, "awaiting-merge", "delivery"))) return;
          continue;
        }
        if (pr.merged && pr.mergeSha) {
          store.setMergeSha(issue, pr.mergeSha);
          if (!(await moveState(github, issue, "merged", "delivery"))) return;
          log?.(`issue ${issue}: pull request #${pr.number} merged as ${pr.mergeSha}`);
          continue;
        }
        if (pr.state === "closed") {
          // closed unmerged isn't a fault: the change may wait on a preview; follow a newer pull request
          const open = await github.openPullRequestFrom(`change/${approval.change}`);
          if (open && open.number !== pr.number) {
            store.setPullRequest(issue, open.number);
            log?.(`issue ${issue}: following pull request #${open.number}`);
          }
          return;
        }
        if (state === "awaiting-merge") {
          // the pull request is open: once its preview is up, the issue is ready to check
          const up = preview ?? (await github.latestDeployment(this.previewEnvironment(pr.number)));
          if (!up?.url) return;
          if (!(await moveState(github, issue, "preview-ready", "delivery"))) return;
          log?.(`issue ${issue}: the preview of pull request #${pr.number} is up at ${up.url}`);
          try {
            await post(github, issue, DELIVERY_REPLIES.preview(up.url, approval.previewPaths ?? []));
          } catch (error) {
            log?.(`issue ${issue} is preview-ready, but the preview's comment failed: ${error}`);
          }
        }
        return;
      }
      if (state === "merged") {
        if (!approval.mergeSha) return;
        const deploy = deployment ?? (await github.latestDeployment(this.environment));
        if (!deploy) return;
        const comparison = await github.compare(approval.mergeSha, deploy.sha);
        if (!comparison || !["ahead", "identical"].includes(comparison.status)) return;
        if (!(await moveState(github, issue, "deployed", "delivery"))) return;
        log?.(`issue ${issue}: merge ${approval.mergeSha} is live in deploy ${deploy.sha}`);
        try {
          await post(github, issue, DELIVERY_REPLIES.live(deploy.url));
        } catch (error) {
          log?.(`issue ${issue} is deployed, but the live comment failed: ${error}`);
        }
        continue; // closes it
      }
      return;
    }
  }
}
