import type { Board } from "./board";
import type { Delivery } from "./delivery";
import { createHmac, timingSafeEqual } from "node:crypto";
import { Approvals } from "./approval";
import { DesignFeedback, draftWaits } from "./feedback";
import type { Holder, HoldBy } from "./assignment";
import { TARGET_REPO } from "./config";
import type { RunInputs } from "./fabro-api";
import type { GitHub, GitHubComment, GitHubIssue, GitHubUser } from "./github";
import { hasMarker, stateOf } from "./issue";
import type { FeedbackComment, PublishedDraft, RunRecord, Store, Workflow } from "./store";
import type { RunStarter } from "./workflow";

export { hasMarker, MARKER, stateOf } from "./issue";

/** What other parts of the bridge do when runs start and replies arrive. */
export type Hooks = {
  runStarted(issue: number, workflow: Workflow, runId: string): Promise<void>;
  runStartFailed(issue: number, workflow: Workflow, reason: string): Promise<void>;
  /** A reply from an intake user while a question is waiting on the issue. */
  reply(issue: number, comment: GitHubComment): Promise<void>;
};

const noHooks: Hooks = { async runStarted() {}, async runStartFailed() {}, async reply() {} };

export type BridgeDeps = {
  webhookSecret: string;
  intakeUsers: string[];
  /** The lower-cased login of the owner, whose `/approve` is gate G2. */
  ownerLogin: string;
  store: Store;
  github: GitHub;
  fabro: RunStarter;
  hooks?: Partial<Hooks>;
  /** Keeps confirmed drafts' sub-issues matching their tasks.md. */
  tracker?: { sync(draft: PublishedDraft): Promise<boolean> };
  /** Gives an issue to its holder; catch-up uses it for issues with nobody. */
  hold?: HoldBy;
  log?: (message: string) => void;
  now?: () => number;
  /** Follows an issue past its pull request: merged, deployed, closed (see change-delivery). */
  delivery?: Pick<Delivery, "pullRequestOpened" | "pullRequestClosed" | "deployed" | "catchUp">;
  /** Keeps the project board's State in step with the labels (see issue-board). */
  board?: Pick<Board, "catchUp">;
};

/** How old an issue or comment must be before a catch-up repeat handles it: younger, its webhook may still be at work. */
export const SETTLE_MS = 2 * 60 * 1000;

/** Receives GitHub's webhooks and turns issue events into Fabro runs. */
export class Bridge {
  private readonly hooks: Hooks;
  private readonly log: (message: string) => void;
  /** The retry hints already logged, by issue and kind, so a catch-up repeat doesn't log them again. */
  private readonly hinted = new Set<string>();
  readonly approvals: Approvals;
  readonly feedback: DesignFeedback;

  constructor(private readonly deps: BridgeDeps) {
    this.hooks = { ...noHooks, ...deps.hooks };
    this.log = deps.log ?? ((m) => console.log(m));
    this.approvals = new Approvals({
      store: deps.store,
      github: deps.github,
      ownerLogin: deps.ownerLogin,
      startBuild: (issue) => this.startBuild(issue),
      log: this.log,
    });
    this.feedback = new DesignFeedback({
      store: deps.store,
      github: deps.github,
      startRevision: (issue) => this.startRevision(issue),
      startBuild: (issue) => this.startBuild(issue),
      log: this.log,
    });
  }

  /**
   * Checks the signature and answers at once; the work happens after, in `done`, because
   * GitHub gives up on a delivery that isn't answered within 10 seconds.
   */
  async handle(request: Request): Promise<{ response: Response; done: Promise<void> }> {
    const body = await request.text();
    if (!this.signatureMatches(body, request.headers.get("x-hub-signature-256"))) {
      return { response: new Response("bad signature", { status: 401 }), done: Promise.resolve() };
    }
    const delivery = request.headers.get("x-github-delivery") ?? crypto.randomUUID();
    const event = request.headers.get("x-github-event") ?? "";
    const accepted = new Response("accepted", { status: 202 });
    if (!this.deps.store.claimDelivery(delivery)) return { response: accepted, done: Promise.resolve() };
    const done = this.process(event, JSON.parse(body), delivery).catch((error) =>
      this.log(`delivery ${delivery} (${event}) failed: ${error}`),
    );
    return { response: accepted, done };
  }

  private signatureMatches(body: string, header: string | null): boolean {
    if (!header?.startsWith("sha256=")) return false;
    const expected = Buffer.from(`sha256=${createHmac("sha256", this.deps.webhookSecret).update(body).digest("hex")}`);
    const given = Buffer.from(header);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  // biome-ignore lint: webhook payloads are loosely typed
  private async process(event: string, payload: any, delivery: string): Promise<void> {
    if (String(payload?.repository?.full_name ?? "").toLowerCase() !== TARGET_REPO) return;
    if (event === "issues" && payload.action === "opened") {
      const issue = payload.issue as GitHubIssue;
      if (issue.pull_request || this.isOurs(issue) || !this.isIntake(issue.user)) return;
      await this.startTriage(issue.number, delivery);
    } else if (event === "pull_request" && ["opened", "reopened"].includes(payload.action)) {
      await this.deps.delivery?.pullRequestOpened(payload.pull_request.number, String(payload.pull_request.head?.ref ?? ""));
    } else if (event === "pull_request" && payload.action === "closed") {
      await this.deps.delivery?.pullRequestClosed(payload.pull_request.number);
    } else if (event === "deployment_status" && payload.deployment_status?.state === "success") {
      await this.deps.delivery?.deployed(String(payload.deployment?.environment ?? ""), {
        sha: String(payload.deployment?.sha ?? ""),
        url: String(payload.deployment_status?.environment_url ?? ""),
      });
    } else if (event === "issue_comment" && payload.action === "created") {
      const issue = payload.issue as GitHubIssue;
      const comment = payload.comment as GitHubComment;
      if (this.isOurs(issue) || issue.pull_request || issue.state === "closed" || hasMarker(comment.body)) return;
      // the owner's /approve is gate G2, never a reply, whether or not the owner is on the intake list
      if (this.approvals.isApproval(comment)) {
        if (this.deps.store.claimComment(comment.id)) await this.approvals.approve(issue.number, comment);
        return;
      }
      if (!this.isIntake(comment.user)) return;
      // on a draft waiting for review, a comment is a pick or feedback, before any question relay
      if (await this.feedback.handle(issue.number, comment)) return;
      await this.onReply(issue.number, comment, delivery);
    } else if (event === "push") {
      await this.onPush(String(payload.ref ?? ""), delivery);
    }
  }

  /** An issue the bridge created: never triaged, and replies on it start nothing. */
  private isOurs(issue: GitHubIssue): boolean {
    return hasMarker(issue.body) || this.deps.store.isTaskIssue(issue.number);
  }

  /** A push to a published draft's branch syncs its sub-issues; any other push changes nothing. */
  private async onPush(ref: string, delivery: string): Promise<void> {
    const prefix = "refs/heads/change/";
    const draft = ref.startsWith(prefix) ? this.deps.store.publishedDraft(ref.slice(prefix.length)) : null;
    if (!draft || !this.deps.tracker) return;
    if (!(await this.deps.tracker.sync(draft))) this.deps.store.forgetDelivery(delivery);
  }

  /** On the intake list, and the same GitHub account the bridge first saw under that login. */
  isIntake(user: GitHubUser): boolean {
    const login = user.login.toLowerCase();
    if (!this.deps.intakeUsers.includes(login)) return false;
    return this.deps.store.pinIntakeAccount(login, user.id) === user.id;
  }

  private async onReply(issue: number, comment: GitHubComment, delivery?: string): Promise<void> {
    const { store, github } = this.deps;
    if (store.openQuestion(issue)) {
      if (store.claimComment(comment.id)) await this.hooks.reply(issue, comment);
      return;
    }
    const current = await github.issue(issue);
    if (current.state === "closed" || stateOf(current.labels) !== "needs-info" || store.hasUnfinishedRun(issue)) return;
    if (!store.claimComment(comment.id)) return;
    await this.startRun("clarify", issue, delivery);
  }

  /**
   * Starts the spec run for an issue that has just reached spec-review, once per visit: the
   * attempt is claimed first, so a start that fails still uses it (Nate retries by hand).
   */
  async startSpec(issue: number): Promise<void> {
    if (!this.deps.store.claimSpec(issue)) {
      this.log(`issue ${issue} already had its spec attempt; to try again: bun deploy/spark/retry-spec.ts ${issue}`);
      return;
    }
    await this.startRun("spec", issue);
  }

  /**
   * Nate's retry after a failed spec run: clears the attempt and starts a new run. Returns why it
   * wouldn't, or null when it tried; a start that fails is reported on the issue as usual.
   */
  async retrySpec(issue: number): Promise<string | null> {
    const { store, github } = this.deps;
    const state = stateOf((await github.issue(issue)).labels);
    if (state !== "spec-review") return `issue ${issue} is in ${state ?? "no state"}, not spec-review`;
    if (store.hasUnfinishedRun(issue)) return `issue ${issue} already has an unfinished run`;
    const published = store.publishedChange(issue);
    if (published) return `issue ${issue} already has a published draft, change/${published}`;
    store.clearSpec(issue);
    await this.startSpec(issue);
    return null;
  }

  /**
   * Starts a revision run for the issue's pending feedback: the spec workflow on the draft branch at
   * its head, with the feedback, the change and what it may change. The feedback is answered by the
   * run once Fabro creates it, whether or not it then starts.
   */
  async startRevision(issue: number): Promise<void> {
    const { store, github } = this.deps;
    const pending = store.pendingFeedback(issue);
    const change = store.draftRun(issue)?.change;
    if (!pending.length || !change) return;
    const head = await github.branchCommit(`change/${change}`);
    if (!head) return void this.log(`issue ${issue}'s draft branch change/${change} is missing; its feedback waits`);
    await this.startRun("spec", issue, undefined, undefined, {
      change,
      sha: head.sha,
      feedback: pending,
      scope: store.approval(issue) ? "sketches" : "proposal",
      retry: store.pendingAfterMove(issue),
    });
  }

  /**
   * Nate's retry after a revision run failed or wasn't used: puts that run's feedback back in the
   * queue and starts a new revision for it. Returns why it wouldn't, or null when it tried.
   */
  async retryRevision(issue: number): Promise<string | null> {
    const { store, github } = this.deps;
    if (!(await draftWaits(store, github, issue))) return `issue ${issue}'s draft isn't waiting for review`;
    if (this.feedback.busy(issue)) return `issue ${issue} has a run going, or a revision's comment waiting`;
    const run = store.latestRevisionRun(issue);
    if (!run) return `issue ${issue} has had no revision run`;
    store.reopenFeedback(run.runId);
    if (!store.pendingFeedback(issue).length) return `revision run ${run.runId} answered no feedback`;
    await this.startRevision(issue);
    return null;
  }

  /**
   * Starts the build run for an issue G2 or a pick moved to building, once per G2: the attempt is
   * claimed first, so a start that fails still uses it, and no delivery is forgotten, so only Nate's
   * retry starts it again. It targets the draft branch at the G2 commit, or at the head when a
   * design was picked after G2, or at `sha` for a retry.
   */
  async startBuild(issue: number, sha?: string): Promise<void> {
    const approval = this.deps.store.approval(issue);
    if (!approval) {
      this.log(`issue ${issue} has no G2 recorded, so no build starts`);
      return;
    }
    if (!this.deps.store.claimBuild(issue)) {
      this.log(`issue ${issue} already had its build attempt; to try again: bun deploy/spark/retry-build.ts ${issue}`);
      return;
    }
    const pick = this.deps.store.pick(issue);
    const target = sha ?? (pick?.afterG2 ? pick.head : approval.g2Sha);
    await this.startRun("build", issue, undefined, { change: approval.change, sha: target, pickedDesign: pick?.letter });
  }

  private async startTriage(issue: number, delivery?: string): Promise<void> {
    await this.deps.github.addLabels(issue, ["state:triage"]);
    const started = await this.startRun("triage", issue, delivery);
    if (!started) await this.deps.github.removeLabel(issue, "state:triage");
  }

  /**
   * Starts a run for the issue: reads and registers the workflow, creates the run, records it,
   * then starts it. Any failure on the way is a start failure: the run, if Fabro created one,
   * is marked finished so nothing starts it later, and the delivery is forgotten so a
   * redelivery retries it. Only a crash between creating and starting leaves a run for catch-up.
   */
  private async startRun(
    workflow: Workflow,
    issue: number,
    delivery?: string,
    build?: { change: string; sha: string; pickedDesign?: string },
    revision?: { change: string; sha: string; feedback: FeedbackComment[]; scope: "proposal" | "sketches"; retry?: boolean },
  ): Promise<boolean> {
    const { store, fabro } = this.deps;
    let runId: string | undefined;
    try {
      const inputs = await this.inputs(issue);
      const labels = { issue: String(issue) };
      let created: { runId: string; target: { sha: string } };
      if (build) {
        const picked = build.pickedDesign ? { picked_design: build.pickedDesign } : {};
        created = await fabro.create(workflow, { ...inputs, change_name: build.change, ...picked }, labels, { branch: `change/${build.change}`, sha: build.sha });
      } else if (revision) {
        const feedback = JSON.stringify(revision.feedback.map((f) => ({ author: f.author, body: f.body })));
        created = await fabro.create(
          workflow,
          { ...inputs, change_name: revision.change, feedback, revision_scope: revision.scope },
          labels,
          { branch: `change/${revision.change}`, sha: revision.sha },
        );
      } else {
        created = await fabro.create(workflow, inputs, labels);
      }
      runId = created.runId;
      store.addRun({ runId, issue, workflow, started: false, targetSha: created.target.sha, revision: revision !== undefined, retry: revision?.retry });
      if (revision) store.answerFeedback(revision.feedback.map((f) => f.commentId), runId);
      await fabro.start(runId);
      store.markStarted(runId);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (runId) store.finishRun(runId);
      if (delivery) store.forgetDelivery(delivery);
      this.log(`could not start ${workflow} for issue ${issue}: ${reason}`);
      await this.hooks.runStartFailed(issue, workflow, reason);
      return false;
    }
    await this.reportStarted(issue, workflow, runId);
    return true;
  }

  /** Once a run has started, a failure to say so on the issue is only logged; the run stays watched. */
  private async reportStarted(issue: number, workflow: Workflow, runId: string): Promise<void> {
    this.log(`started ${workflow} run ${runId} for issue ${issue}`);
    try {
      await this.hooks.runStarted(issue, workflow, runId);
    } catch (error) {
      this.log(`run ${runId} started, but saying so on issue ${issue} failed: ${error}`);
    }
  }

  /** Starts a run the bridge created but never saw started, because it stopped in between. */
  private async resumeStart(run: RunRecord): Promise<void> {
    const { store, fabro, github } = this.deps;
    try {
      await fabro.start(run.runId);
      store.markStarted(run.runId);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      store.finishRun(run.runId);
      this.log(`could not start ${run.workflow} run ${run.runId} for issue ${run.issue}: ${reason}`);
      if (run.workflow === "triage") await github.removeLabel(run.issue, "state:triage");
      await this.hooks.runStartFailed(run.issue, run.workflow, reason);
      return;
    }
    await this.reportStarted(run.issue, run.workflow, run.runId);
  }

  private async inputs(number: number): Promise<RunInputs> {
    const [issue, comments] = await Promise.all([this.deps.github.issue(number), this.deps.github.comments(number)]);
    return {
      issue_number: number,
      issue_title: issue.title,
      issue_body: issue.body ?? "",
      issue_author: issue.user.login,
      issue_thread: JSON.stringify(comments.map((c) => ({ author: c.user.login, body: c.body }))),
    };
  }

  /**
   * Nate's retry after a failed or refused build: clears the attempt and starts a new run on the
   * draft branch's head, which may hold a fix he pushed after G2. Returns why it wouldn't, or null
   * when it tried; a start that fails is reported on the issue as usual.
   */
  async retryBuild(issue: number): Promise<string | null> {
    const { store, github } = this.deps;
    const state = stateOf((await github.issue(issue)).labels);
    if (state !== "building") return `issue ${issue} is in ${state ?? "no state"}, not building`;
    const approval = store.approval(issue);
    if (!approval) return `issue ${issue} has no G2 recorded`;
    if (store.hasUnfinishedRun(issue)) return `issue ${issue} already has an unfinished run`;
    if (approval.pullRequest !== null) return `issue ${issue}'s build already opened pull request #${approval.pullRequest}`;
    if (approval.buildHead !== null) {
      const run = store.latestBuildRun(issue);
      return `issue ${issue}'s build is already on change/${approval.change}, with no pull request; publish it instead: bun deploy/spark/republish-build.ts ${run?.runId ?? "<run-id>"}`;
    }
    const branch = `change/${approval.change}`;
    const head = await github.branchCommit(branch);
    if (!head) return `${branch} is missing`;
    const comparison = await github.compare(approval.g2Sha, head.sha);
    if (!comparison || !["ahead", "identical"].includes(comparison.status)) {
      return `${branch}'s head ${head.sha} doesn't hold the G2 commit ${approval.g2Sha}`;
    }
    store.clearBuild(issue);
    await this.startBuild(issue, head.sha);
    return null;
  }

  /**
   * Handles issues and replies whose webhooks were missed: on start, those written while the bridge
   * was down; `periodic`, every few minutes after, those whose delivery GitHub gave up on. A repeat
   * leaves anything younger than SETTLE_MS to its webhook, and skips the task sync and the holders.
   */
  async catchUp(opts: { periodic?: boolean } = {}): Promise<void> {
    const { store, github } = this.deps;
    const now = this.deps.now?.() ?? Date.now();
    const settled = (created: string | undefined) => !opts.periodic || !created || now - Date.parse(created) >= SETTLE_MS;
    for (const run of store.unstartedRuns()) await this.resumeStart(run);
    for (const issue of store.specAttemptsWithoutRun()) {
      this.hint(`spec-attempt:${issue}`, `issue ${issue} has a spec attempt but no spec run; to try again: bun deploy/spark/retry-spec.ts ${issue}`);
    }
    for (const issue of store.buildAttemptsWithoutRun()) {
      this.hint(`build-attempt:${issue}`, `issue ${issue} has a build attempt but no build run; to try again: bun deploy/spark/retry-build.ts ${issue}`);
    }
    for (const issue of await github.openIssues()) {
      if (issue.pull_request || this.isOurs(issue) || !settled(issue.created_at)) continue;
      const state = stateOf(issue.labels);
      if (state === null) {
        if (this.isIntake(issue.user) && !store.hasUnfinishedRun(issue.number)) await this.startTriage(issue.number);
        continue;
      }
      const comments = await github.comments(issue.number);
      const last = comments.at(-1);
      // the latest comment is only acted on once settled; the feedback path stops at the first that isn't
      const lastSettled = !last || settled(last.created_at);
      // the owner's /approve is never a reply: it is G2, or gets G2's refusal, in any state
      if (last && lastSettled && this.approvals.isApproval(last)) {
        if (store.claimComment(last.id)) {
          await this.approvals.approve(issue.number, last);
          continue;
        }
        if (state === "spec-review" && !store.approval(issue.number)) {
          this.hint(`approval:${issue.number}`, `issue ${issue.number}'s /approve was handled but no G2 was recorded; Nate should approve issue ${issue.number} again`);
          continue;
        }
      }
      if (state === "spec-review" || state === "needs-design") {
        await this.catchUpFeedback(issue.number, comments, (c) => settled(c.created_at));
        if (state === "needs-design") continue;
        if (store.approval(issue.number)) await this.approvals.proceed(issue.number);
        else if (!store.hasSpecAttempt(issue.number) && !store.hasUnfinishedRun(issue.number)) await this.startSpec(issue.number);
        continue;
      }
      if (state === "building") {
        await this.catchUpBuild(issue.number);
        continue;
      }
      if (state !== "needs-info" || store.hasUnfinishedRun(issue.number) || store.openQuestion(issue.number)) continue;
      if (last && lastSettled && !hasMarker(last.body) && this.isIntake(last.user) && store.claimComment(last.id)) {
        await this.startRun("clarify", issue.number);
      }
    }
    // past the pull request, and the board: on start and on every repeat, since their webhooks can be missed too
    await this.deps.delivery?.catchUp().catch((error) => this.log(`catching up deliveries failed: ${error}`));
    await this.deps.board?.catchUp().catch((error) => this.log(`catching up the board failed: ${error}`));
    if (opts.periodic) return;
    if (this.deps.tracker) {
      const open = new Set((await github.openIssues()).map((i) => i.number));
      for (const draft of store.publishedDrafts()) {
        if (open.has(draft.issue)) await this.deps.tracker.sync(draft);
      }
    }
    await this.catchUpHolders();
  }

  /**
   * Gives each open issue with nobody assigned its holder, last and on a fresh list, so an issue
   * that catch-up's other work just assigned keeps that holder. Parked and later states are left alone.
   */
  private async catchUpHolders(): Promise<void> {
    const { github, hold } = this.deps;
    if (!hold) return;
    for (const issue of await github.openIssues()) {
      if (issue.pull_request || this.isOurs(issue) || issue.assignees?.length) continue;
      const state = stateOf(issue.labels);
      if (state !== "triage" && state !== "needs-info" && state !== "spec-review") continue;
      await hold(issue.number, this.holderOnStart(issue.number, state));
    }
  }

  /** The submitter when a question from an unfinished run waits on them, or the issue waits on their reply. */
  private holderOnStart(issue: number, state: string): Holder {
    const { store } = this.deps;
    const question = store.openQuestion(issue);
    if (question && store.run(question.runId)?.finished === false) return "submitter";
    if (state === "needs-info" && !store.hasUnfinishedRun(issue)) return "submitter";
    return "issue owner";
  }

  /** Picks and feedback written on a waiting draft whose webhooks were missed, and feedback left pending. */
  private async catchUpFeedback(issue: number, comments: GitHubComment[], settled: (c: GitHubComment) => boolean): Promise<void> {
    try {
      await this.feedback.catchUp(
        issue,
        comments,
        (c) => this.isIntake(c.user),
        (c) => this.approvals.isApproval(c),
        settled,
      );
    } catch (error) {
      this.log(`catching up feedback on issue ${issue} failed: ${error}`);
    }
  }

  /** An issue in building: starts a missing build, or logs what Nate can do about one that stalled. */
  private async catchUpBuild(issue: number): Promise<void> {
    const { store } = this.deps;
    const approval = store.approval(issue);
    if (!approval || store.hasUnfinishedRun(issue)) return; // building by hand, or a run going
    if (approval.buildHead !== null) {
      if (approval.pullRequest === null) {
        const run = store.latestBuildRun(issue);
        this.hint(`unpublished-build:${issue}`, `issue ${issue}'s build is on change/${approval.change} with no pull request; to publish it: bun deploy/spark/republish-build.ts ${run?.runId ?? "<run-id>"}`);
      }
      return;
    }
    if (!store.hasBuildAttempt(issue)) {
      await this.startBuild(issue);
      return;
    }
    if (store.latestBuildRun(issue)) {
      this.hint(`used-build:${issue}`, `issue ${issue}'s build attempt is used and nothing was published; to try again: bun deploy/spark/retry-build.ts ${issue}`);
    }
  }

  /** A line asking Nate to act on an issue, logged once while the bridge runs, however often catch-up repeats. */
  private hint(key: string, line: string): void {
    if (this.hinted.has(key)) return;
    this.hinted.add(key);
    this.log(line);
  }
}
