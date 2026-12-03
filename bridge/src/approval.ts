import { post } from "./comments";
import { REPO_URL } from "./config";
import type { GitHub, GitHubComment, GitHubUser } from "./github";
import { hasMarker, stateOf } from "./issue";
import { moveState, type State } from "./labels";
import type { Store } from "./store";

/** A comment is the `/approve` command when its first line, trimmed, is `/approve`, in any case, and it isn't the bridge's own. */
export function isApproveCommand(body: string | null | undefined): boolean {
  if (hasMarker(body)) return false;
  return (body ?? "").split("\n")[0].trim().toLowerCase() === "/approve";
}

/** The first line of the commit that records G2 for a change, as nycnoise's AGENTS.md names it. */
export function g2Subject(change: string): string {
  return `Confirm proposal ${change} (G2)`;
}

/** Where a comment is shown on GitHub. */
export function commentUrl(issue: number, commentId: number): string {
  return `${REPO_URL}/issues/${issue}#issuecomment-${commentId}`;
}

export const REPLIES = {
  notWaiting: "There's no proposal waiting for confirmation on this issue, so nothing was confirmed.",
  runGoing: "A run is still going on this issue, so the proposal wasn't confirmed. Approve again once it has finished.",
  noDraft: "No proposal has been published on this issue, so there's nothing to confirm.",
  branchGone: (branch: string) => `The proposal's draft branch \`${branch}\` is missing, so nothing was confirmed.`,
  changed: "The proposal changed while it was being confirmed, so nothing was recorded. Read it again, then approve again.",
  failed: "Recording the confirmation failed, so nothing was recorded. Approve again to retry.",
  building: "Nate confirmed the proposal. The agent will now build it.",
  buildingPicked: (letter: string) => `Nate confirmed the proposal, and design ${letter.toUpperCase()} is picked. The agent will now build it.`,
  needsDesign: "Nate confirmed the proposal. A design is picked from the sketches before anything is built, so building waits for that.",
};

/** Gate G2 from the issue: checks Nate's `/approve`, records it on the draft branch and moves the issue on. */
export class Approvals {
  constructor(
    private readonly deps: {
      store: Store;
      github: GitHub;
      /** The lower-cased owner login. */
      ownerLogin: string;
      /** Starts the build for an issue G2 moved to building. */
      startBuild?: (issue: number) => Promise<void>;
      log?: (message: string) => void;
    },
  ) {}

  private log(message: string): void {
    this.deps.log?.(message);
  }

  /** The owner's login, and the same GitHub account the bridge first saw under it. */
  isOwner(user: GitHubUser): boolean {
    const login = user.login.toLowerCase();
    if (login !== this.deps.ownerLogin) return false;
    return this.deps.store.pinIntakeAccount(login, user.id) === user.id;
  }

  /** Whether a comment is the owner's `/approve`, which G2 handles instead of the reply path. */
  isApproval(comment: Pick<GitHubComment, "body" | "user">): boolean {
    return isApproveCommand(comment.body) && this.isOwner(comment.user);
  }

  /**
   * Handles the owner's `/approve`, already claimed by the caller: checks the issue, records G2 on
   * the draft branch, stores it, then moves the issue on. A refusal changes nothing and replies.
   */
  async approve(issue: number, comment: Pick<GitHubComment, "id">): Promise<void> {
    const { store, github } = this.deps;
    const reply = (text: string) => post(github, issue, text);
    const current = await github.issue(issue);
    if (stateOf(current.labels) !== "spec-review") return void (await reply(REPLIES.notWaiting));
    if (store.hasUnfinishedRun(issue)) return void (await reply(REPLIES.runGoing));
    const draft = store.draftRun(issue);
    if (!draft?.change) return void (await reply(REPLIES.noDraft));
    const change = draft.change;
    const branch = `change/${change}`;
    let g2Sha: string | "refused";
    try {
      const head = await github.branchCommit(branch);
      if (!head) return void (await reply(REPLIES.branchGone(branch)));
      g2Sha = await this.recordOnBranch(issue, comment.id, change, draft.targetSha ?? null, head);
    } catch (error) {
      this.log(`recording G2 for issue ${issue} failed: ${error}`);
      return void (await reply(REPLIES.failed));
    }
    if (g2Sha === "refused") return void (await reply(REPLIES.changed));
    store.recordApproval({ issue, change, commentId: comment.id, g2Sha });
    this.log(`G2 for issue ${issue}: ${change} at ${g2Sha}`);
    await this.proceed(issue);
  }

  /**
   * Finds the G2 commit among the draft branch's own commits, or adds it on top by fast-forward
   * only. Returns its SHA, or "refused" when the branch moved in between.
   */
  private async recordOnBranch(
    issue: number,
    commentId: number,
    change: string,
    draftBase: string | null,
    head: { sha: string; tree: string },
  ): Promise<string | "refused"> {
    const { github } = this.deps;
    const branch = `change/${change}`;
    const base = draftBase ?? (await github.defaultBranch());
    const own = (await github.compare(base, branch))?.commits ?? [];
    const existing = own.find((c) => c.message.split("\n")[0] === g2Subject(change));
    if (existing) return existing.sha;
    const sha = await github.createEmptyCommit({
      parent: head.sha,
      tree: head.tree,
      message: `${g2Subject(change)}\n\nNate confirmed the proposal with /approve on issue ${issue}: ${commentUrl(issue, commentId)}\n`,
    });
    return (await github.fastForward(branch, sha)) === "moved" ? sha : "refused";
  }

  /**
   * After G2 is recorded: moves the issue to building when a design is already picked; otherwise to
   * needs-design when it has the label or its draft has sketches, and otherwise to building; then
   * says so and starts the build. Catch-up calls this for a G2 left in spec-review.
   */
  async proceed(issue: number): Promise<void> {
    const { store, github } = this.deps;
    const approval = store.approval(issue);
    if (!approval) return;
    const current = await github.issue(issue);
    const pick = store.pick(issue);
    const labelled = current.labels.some((l) => l.name === "needs-design");
    const sketched = !pick && (labelled || (await github.pathExists(`openspec/changes/${approval.change}/sketches`, `change/${approval.change}`)));
    const to: State = sketched ? "needs-design" : "building";
    if (!(await moveState(github, issue, to, "g2"))) {
      this.log(`G2 for issue ${issue} is recorded, but it couldn't move from ${stateOf(current.labels) ?? "no state"} to ${to}`);
      return;
    }
    await post(github, issue, to === "needs-design" ? REPLIES.needsDesign : pick ? REPLIES.buildingPicked(pick.letter) : REPLIES.building);
    if (to === "building") await this.deps.startBuild?.(issue);
  }
}
