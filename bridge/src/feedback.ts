import { commentUrl, isApproveCommand } from "./approval";
import { post } from "./comments";
import type { GitHub, GitHubComment } from "./github";
import { hasMarker, stateOf } from "./issue";
import { moveState } from "./labels";
import type { Store } from "./store";

/** What the issue is told about feedback, picks and revisions. */
export const FEEDBACK_REPLIES = {
  pickHeld: "A revision is in progress, so that pick wasn't recorded. Pick again once the revised draft is posted.",
  pickedBeforeG2: (letter: string) => `Design ${letter.toUpperCase()} is picked. Building waits for Nate's \`/approve\`.`,
  pickedAfterG2: (letter: string) => `Design ${letter.toUpperCase()} is picked. The agent will now build it.`,
  unusable: "The agent's revision couldn't be used. Nate will look at it.",
  movedFile: "The agent's revision couldn't be used because it moved a file. Comment again with what to change.",
  branchMoved: "The draft changed while the agent worked, so its revision wasn't used. Comment again to have it revise the new draft.",
  branchMovedRetrying: "The draft changed while the agent worked, so the agent is revising the new draft.",
  confirmed: "The agent's revision would change the proposal Nate already confirmed, so it wasn't used. Only the sketches can change now.",
  tooLate: "The agent's revision came too late to use: the issue has moved on.",
};

/**
 * A pick: a comment that is only a letter the latest draft comment offered, in either case, with
 * any trailing full stop, exclamation mark or space. Returns the letter, or null for anything else.
 */
export function isPick(body: string, offered: string[]): string | null {
  const letter = body.trim().replace(/[.!\s]+$/, "").toLowerCase();
  return /^[a-z]$/.test(letter) && offered.includes(letter) ? letter : null;
}

/**
 * Whether the issue's draft waits on people: in spec-review with no G2, or in needs-design with G2
 * and no pick, with a published draft. Revisions start and are committed, and picks are recorded,
 * only then.
 */
export async function draftWaits(store: Store, github: GitHub, issue: number): Promise<{ change: string; confirmed: boolean } | null> {
  const change = store.draftRun(issue)?.change;
  if (!change) return null;
  const state = stateOf((await github.issue(issue)).labels);
  const approved = store.approval(issue) !== null;
  if (state === "spec-review" && !approved) return { change, confirmed: false };
  if (state === "needs-design" && approved && !store.pick(issue)) return { change, confirmed: true };
  return null;
}

/** Comments on a waiting draft: a bare letter is a pick, anything else from an intake user is feedback. */
export class DesignFeedback {
  constructor(
    private readonly deps: {
      store: Store;
      github: GitHub;
      /** Starts a revision run for the issue's pending feedback. */
      startRevision: (issue: number) => Promise<void>;
      /** Starts the build of an issue a pick moved to building. */
      startBuild: (issue: number) => Promise<void>;
      log?: (message: string) => void;
    },
  ) {}

  /** A run going, or a revision's comment waiting for its pages: picks wait, and feedback stays pending. */
  busy(issue: number): boolean {
    return this.deps.store.hasUnfinishedRun(issue) || this.deps.store.hasWaitingDraft(issue);
  }

  /**
   * The letters the latest draft comment offered. A draft published before the bridge recorded them
   * offers the one-letter sketches on its branch.
   */
  async offered(change: string): Promise<string[]> {
    const state = this.deps.store.draftState(change);
    if (state) return state.offered;
    const names = await this.deps.github.folderNames(`openspec/changes/${change}/sketches`, `change/${change}`);
    return (names ?? []).filter((n) => /^[a-z]\.html$/.test(n)).map((n) => n[0]).sort();
  }

  /**
   * Handles an intake user's comment on an issue whose draft waits: claims it, then records a pick
   * or keeps the feedback. Returns false, claiming nothing, when the draft doesn't wait.
   */
  async handle(issue: number, comment: GitHubComment): Promise<boolean> {
    const { store, github } = this.deps;
    // an /approve is G2's, whoever writes it: never a pick or feedback
    if (isApproveCommand(comment.body)) return false;
    const waits = await draftWaits(store, github, issue);
    if (!waits) return false;
    if (!store.claimComment(comment.id)) return true;
    const letter = isPick(comment.body, await this.offered(waits.change));
    if (letter) {
      await this.pick(issue, comment, letter, waits);
      return true;
    }
    store.addFeedback(issue, { id: comment.id, author: comment.user.login, body: comment.body });
    await this.startPending(issue);
    return true;
  }

  private async pick(issue: number, comment: GitHubComment, letter: string, waits: { change: string; confirmed: boolean }): Promise<void> {
    const { store, github } = this.deps;
    if (this.busy(issue)) return void (await post(github, issue, FEEDBACK_REPLIES.pickHeld));
    const head = await github.branchCommit(`change/${waits.change}`);
    if (!head) return void this.deps.log?.(`issue ${issue}'s draft branch change/${waits.change} is missing; the pick isn't recorded`);
    store.setPick({ issue, letter, commentId: comment.id, head: head.sha, afterG2: waits.confirmed });
    this.deps.log?.(`issue ${issue}: design ${letter} picked at ${head.sha}`);
    if (!waits.confirmed) return void (await post(github, issue, FEEDBACK_REPLIES.pickedBeforeG2(letter)));
    if (!(await moveState(github, issue, "building", "pick"))) {
      this.deps.log?.(`issue ${issue}'s pick is recorded, but it couldn't move to building`);
      return;
    }
    await post(github, issue, FEEDBACK_REPLIES.pickedAfterG2(letter));
    await this.deps.startBuild(issue);
  }

  /** Starts one revision for the issue's pending feedback, if its draft still waits and nothing is in progress. */
  async startPending(issue: number): Promise<void> {
    const { store, github } = this.deps;
    if (!store.pendingFeedback(issue).length || this.busy(issue)) return;
    if (!(await draftWaits(store, github, issue))) return;
    await this.deps.startRevision(issue);
  }

  /**
   * Catch-up for an issue whose draft waits: comments after the latest draft comment that the
   * bridge never handled are handled now, then any pending feedback starts a revision.
   */
  async catchUp(
    issue: number,
    comments: GitHubComment[],
    isIntake: (c: GitHubComment) => boolean,
    isApproval: (c: GitHubComment) => boolean,
    settled: (c: GitHubComment) => boolean = () => true,
  ): Promise<void> {
    const { store } = this.deps;
    const change = store.draftRun(issue)?.change;
    if (!change) return;
    const recorded = store.draftState(change)?.commentId ?? null;
    // a draft from before the bridge recorded its comment: its latest own comment linking the proposal
    const anchor =
      recorded ?? comments.filter((c) => hasMarker(c.body) && c.body.includes(`/changes/${change}/`)).at(-1)?.id ?? null;
    if (anchor === null) return;
    const after = comments.slice(comments.findIndex((c) => c.id === anchor) + 1);
    for (const comment of after) {
      // comments are handled in order, so one still left to its webhook holds back those after it
      if (!settled(comment)) break;
      if (hasMarker(comment.body) || isApproval(comment) || isApproveCommand(comment.body) || !isIntake(comment) || store.commentHandled(comment.id)) continue;
      if (!(await this.handle(issue, comment))) return;
    }
    await this.startPending(issue);
  }
}

/** Links to the comments a revision answers, for its commit message. */
export function feedbackLinks(issue: number, commentIds: number[]): string[] {
  return commentIds.map((id) => commentUrl(issue, id));
}
