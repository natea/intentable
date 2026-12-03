import type { GitHub } from "./github";

/** Whose turn an issue is: the issue owner's, or its submitter's, the person who opened it. */
export type Holder = "issue owner" | "submitter";

/** Gives an issue to its holder; never rejects. */
export type HoldBy = (issue: number, holder: Holder) => Promise<void>;

type AssignerDeps = {
  github: GitHub;
  /** The lower-cased login of the issue owner. */
  issueOwner: string;
  log?: (message: string) => void;
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Keeps an issue assigned to its holder, adding the new holder and removing only the old one. */
export class Assigner {
  private readonly log: (message: string) => void;
  /** The last change queued for each issue. */
  private readonly queues = new Map<number, Promise<void>>();

  constructor(private readonly deps: AssignerDeps) {
    this.log = deps.log ?? ((m) => console.log(m));
  }

  /**
   * Gives the issue to its holder, one change at a time for each issue, in the order asked. The
   * change is queued before this returns, so a caller that asks before anything else awaits is
   * first in line. A failure is logged and the issue stays with whoever GitHub has assigned.
   */
  holdBy(issue: number, holder: Holder): Promise<void> {
    const queued = (this.queues.get(issue) ?? Promise.resolve()).then(() => this.change(issue, holder));
    this.queues.set(issue, queued);
    void queued.then(() => {
      if (this.queues.get(issue) === queued) this.queues.delete(issue);
    });
    return queued;
  }

  private async change(issue: number, holder: Holder): Promise<void> {
    const { github, issueOwner } = this.deps;
    try {
      const submitter = (await github.issue(issue)).user.login;
      const to = holder === "submitter" ? submitter : issueOwner;
      const from = holder === "submitter" ? issueOwner : submitter;
      const assigned = await github.addAssignee(issue, to);
      if (!assigned.some((login) => same(login, to))) {
        this.log(`GitHub didn't assign ${to} to issue ${issue}, so it stays with ${assigned.join(", ") || "nobody"}`);
        return;
      }
      if (same(from, to) || !assigned.some((login) => same(login, from))) return;
      try {
        await github.removeAssignee(issue, from);
      } catch (error) {
        this.log(`issue ${issue} is assigned to ${to}, but removing ${from} failed: ${error}`);
      }
    } catch (error) {
      this.log(`assigning issue ${issue} to its ${holder} failed: ${error}`);
    }
  }
}
