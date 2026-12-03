import type { Holder, HoldBy } from "./assignment";
import { BuildPublisher, checkBuildResult, PR_SUMMARY } from "./builds";
import { post } from "./comments";
import { commentUrl } from "./approval";
import {
  checkSpecResult,
  DraftPublisher,
  draftLine,
  draftUrls,
  offeredLetters,
  revisionPages,
  roundComment,
  roundUrls,
  servesText,
  type SpecResult,
} from "./drafts";
import { draftWaits, FEEDBACK_REPLIES, feedbackLinks } from "./feedback";
import type { ArtifactEntry, FabroApi, FabroRun } from "./fabro-api";
import type { GitHub } from "./github";
import { ISSUE_LABELS, isState, moveState, type State } from "./labels";
import type { RunRecord, Store, Workflow } from "./store";

export const RESULT_PATH = ".intentable/result.json";

/** How long a draft's comment waits for the Spek job, which usually takes about two minutes. */
export const DRAFT_WAIT_MS = 10 * 60 * 1000;
export const DRAFT_GIVE_UP_MS = 24 * 60 * 60 * 1000;

async function isLive(url: string): Promise<boolean> {
  try {
    return (await fetch(url, { method: "HEAD" })).ok;
  } catch {
    return false;
  }
}

/** A published page's text, or null while it doesn't answer. */
async function pageText(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
}

export type WorkflowResult = { labels: string[]; state: State | null; message: string | null };

const ISSUE_LABEL_NAMES = new Set(ISSUE_LABELS.map((l) => l.name));

/** The group a label replaces within: `type:`, `clarity:`, `risk:`, `blast:`, `size:` or `P`. */
export function labelGroup(name: string): string | null {
  if (/^P\d$/.test(name)) return "P";
  const prefix = name.split(":")[0];
  return name.includes(":") && ["type", "clarity", "risk", "blast", "size"].includes(prefix) ? `${prefix}:` : null;
}

/** A result the bridge will use, or null: only issue labels, a real state, text or nothing. */
export function checkResult(raw: unknown): WorkflowResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const labels = r.labels ?? [];
  if (!Array.isArray(labels) || !labels.every((l) => typeof l === "string" && ISSUE_LABEL_NAMES.has(l))) return null;
  const state = r.state ?? null;
  if (state !== null && (typeof state !== "string" || !isState(state))) return null;
  const message = r.message ?? null;
  if (message !== null && typeof message !== "string") return null;
  return { labels: labels as string[], state: state as State | null, message: message as string | null };
}

/** The workflow result's version from its writing step's highest retry. */
export function latestResult(entries: ArtifactEntry[]): ArtifactEntry | null {
  return entries.filter((e) => e.relative_path === RESULT_PATH).sort((a, b) => b.retry - a.retry)[0] ?? null;
}

const WORKFLOW_WORDS: Record<Workflow, string> = {
  triage: "sorting out this issue",
  clarify: "reading your reply",
  spec: "writing this up as a proposal",
  build: "building the change",
};

/** Reports runs on their issues and moves issues as run results ask. */
export class RunWatcher {
  constructor(
    private readonly deps: {
      store: Store;
      github: GitHub;
      fabro: FabroApi;
      /** Relays the questions of a run that is waiting on a person. */
      relay?: (run: RunRecord) => Promise<void>;
      /** Deletes a succeeded run's sandboxes, once its result is handled. */
      deleteSandboxes?: (runId: string) => Promise<void>;
      /** Starts the spec run for an issue a result just moved to spec-review. */
      onSpecReview?: (issue: number) => Promise<void>;
      /** Gives an issue to its holder when that changes; never rejects. */
      hold?: HoldBy;
      /** Whether a published page answers; tests stand in for the Pages site. */
      pageLive?: (url: string) => Promise<boolean>;
      /** A published page's text, for a revision's pages; tests stand in for the Pages site. */
      pageText?: (url: string) => Promise<string | null>;
      /** Starts the next revision for an issue's pending feedback, once a revision is done or its comment posted. */
      afterRevision?: (issue: number) => Promise<void>;
      now?: () => number;
      log?: (message: string) => void;
    },
  ) {
    this.drafts = new DraftPublisher({ store: deps.store, github: deps.github, fabro: deps.fabro });
    this.builds = new BuildPublisher({ store: deps.store, github: deps.github, log: deps.log });
  }

  private readonly drafts: DraftPublisher;
  private readonly builds: BuildPublisher;

  private link(runId: string): string {
    return `Nate can follow [the run in Fabro](${this.deps.fabro.runLink(runId)}).`;
  }

  /** Gives the issue to its holder; a build's issue isn't assigned, so it stays as it is. */
  private async hold(issue: number, workflow: Workflow, holder: Holder): Promise<void> {
    if (workflow !== "build") await this.deps.hold?.(issue, holder);
  }

  async runStarted(issue: number, workflow: Workflow, runId: string): Promise<void> {
    // a spec run starts on an issue its move to spec-review already gave the issue owner
    if (workflow === "triage" || workflow === "clarify") await this.deps.hold?.(issue, "issue owner");
    const words = this.deps.store.run(runId)?.revision ? "revising the proposal from the feedback" : WORKFLOW_WORDS[workflow];
    await post(this.deps.github, issue, `The agent is ${words} (${workflow}).\n\n${this.link(runId)}`);
  }

  async runStartFailed(issue: number, workflow: Workflow, reason: string): Promise<void> {
    this.deps.log?.(`run for issue ${issue} could not start: ${reason}`);
    await this.hold(issue, workflow, "issue owner");
    await post(this.deps.github, issue, "The agent couldn't start on this. Nate will look at it.");
  }

  /** Checks every run the bridge is watching once. */
  async poll(): Promise<void> {
    for (const record of this.deps.store.unfinishedRuns()) {
      try {
        await this.check(record);
      } catch (error) {
        this.deps.log?.(`checking run ${record.runId} failed: ${error}`);
      }
    }
    await this.postReadyDrafts();
    await this.editRounds();
  }

  /**
   * Posts each waiting draft's comment once its page and thumbnails are live, so the notification
   * carries them, or without the thumbnails after DRAFT_WAIT_MS. The wait is in the store, so it
   * survives a restart, and a comment GitHub refuses is tried again on the next poll.
   */
  async postReadyDrafts(): Promise<void> {
    const pageLive = this.deps.pageLive ?? isLive;
    const readPage = this.deps.pageText ?? pageText;
    const now = this.deps.now?.() ?? Date.now();
    for (const draft of this.deps.store.waitingDrafts()) {
      try {
        // a revision's pages are already live with the old text, so each sketch must serve the new one
        const expected = Object.entries(draft.expect ?? {});
        const served = await Promise.all(expected.map(async ([url, text]) => {
          const page = await readPage(url);
          return page !== null && servesText(page, text);
        }));
        const live = (await Promise.all(draft.urls.map(pageLive))).every(Boolean) && served.every(Boolean);
        const expired = now - Date.parse(draft.publishedAt) >= DRAFT_WAIT_MS;
        if (!live && !expired) continue;
        if (!live) this.deps.log?.(`draft of run ${draft.runId}: pages not live after the wait; posting without thumbnails`);
        const commentId = await post(this.deps.github, draft.issue, live ? draft.body : draft.plainBody);
        if (draft.change && draft.round && draft.roundComment) {
          this.deps.store.addRoundEdit({
            commentId: draft.roundComment,
            issue: draft.issue,
            change: draft.change,
            round: draft.round,
            revisionUrl: commentUrl(draft.issue, commentId),
          });
        }
        this.deps.store.removeWaitingDraft(draft.runId);
        if (draft.change) this.deps.store.setDraftState({ change: draft.change, issue: draft.issue, commentId, offered: draft.offered });
        await this.afterRevision(draft.issue);
      } catch (error) {
        this.deps.log?.(`posting the draft comment of run ${draft.runId} failed: ${error}`);
        // a refusal that lasts this long won't clear; stop trying every poll
        if (now - Date.parse(draft.publishedAt) >= DRAFT_GIVE_UP_MS) {
          this.deps.log?.(`giving up on the draft comment of run ${draft.runId}`);
          this.deps.store.removeWaitingDraft(draft.runId);
        }
      }
    }
  }

  /**
   * Points each kept round's comment at its kept sketches, once the revision's comment is out (see
   * design-feedback). An edit GitHub refuses is tried on the next poll, for up to a day.
   */
  async editRounds(): Promise<void> {
    const { store, github } = this.deps;
    const now = this.deps.now?.() ?? Date.now();
    for (const edit of store.roundEdits()) {
      try {
        const found = await github.getComment(edit.commentId);
        if (found) {
          const body = roundComment(found.body, edit.change, edit.round, edit.revisionUrl);
          if (body !== found.body) await github.editComment(edit.commentId, body);
        } else {
          this.deps.log?.(`round ${edit.round} of ${edit.change}: comment ${edit.commentId} is gone; nothing to edit`);
        }
        store.removeRoundEdit(edit.commentId);
      } catch (error) {
        this.deps.log?.(`editing round ${edit.round} of ${edit.change}'s comment failed: ${error}`);
        if (now - Date.parse(edit.createdAt) >= DRAFT_GIVE_UP_MS) {
          this.deps.log?.(`giving up on editing round ${edit.round} of ${edit.change}'s comment ${edit.commentId}`);
          store.removeRoundEdit(edit.commentId);
        }
      }
    }
  }

  private async check(record: RunRecord): Promise<void> {
    const run = await this.deps.fabro.run(record.runId);
    if (run === null) return this.stopped(record);
    const status = run.lifecycle.status;
    switch (status.kind) {
      case "succeeded":
        await this.finished(record, run);
        await this.deps.deleteSandboxes?.(record.runId);
        return;
      case "failed":
      case "dead":
        return this.stopped(record);
      case "blocked":
        if (status.blocked_reason === "human_input_required") await this.deps.relay?.(record);
        return;
      default:
        return; // starting, running, paused or removing: Nate handles those in Fabro
    }
  }

  /** A failed, dead or vanished run: report it, change no labels, stop watching. */
  private async stopped(record: RunRecord): Promise<void> {
    this.deps.store.finishRun(record.runId);
    await this.hold(record.issue, record.workflow, "issue owner");
    await post(
      this.deps.github,
      record.issue,
      `The agent stopped before finishing. Nate will look at it.\n\n${this.link(record.runId)}`,
    );
    if (record.revision) await this.afterRevision(record.issue);
  }

  /** Lets feedback that waited on a revision start the next one; a failure is only logged. */
  private async afterRevision(issue: number): Promise<void> {
    try {
      await this.deps.afterRevision?.(issue);
    } catch (error) {
      this.deps.log?.(`starting the next revision for issue ${issue} failed: ${error}`);
    }
  }

  private async finished(record: RunRecord, run: FabroRun): Promise<void> {
    this.deps.store.finishRun(record.runId);
    if (record.workflow === "spec") return this.finishedSpec(record, run);
    if (record.workflow === "build") return this.finishedBuild(record, run);
    let result: { value: WorkflowResult; entry: ArtifactEntry } | null;
    try {
      result = await this.readResult(run.id, checkResult);
    } catch (error) {
      // the run is already marked finished: say so now, or nothing ever will
      this.deps.log?.(`reading the result of run ${record.runId} failed: ${error}`);
      result = null;
    }
    if (!result) return this.noResult(record);
    const moved = await this.apply(record.issue, result.value);
    if (moved && result.value.state === "spec-review") {
      try {
        await this.deps.onSpecReview?.(record.issue);
      } catch (error) {
        this.deps.log?.(`starting the spec run for issue ${record.issue} failed: ${error}`);
      }
    }
  }

  private async noResult(record: RunRecord): Promise<void> {
    await this.hold(record.issue, record.workflow, "issue owner");
    await post(
      this.deps.github,
      record.issue,
      `The agent finished but gave no result it could use. Nate will look at it.\n\n${this.link(record.runId)}`,
    );
  }

  /** A spec run's result: a send-back for a question, or a draft to publish before anything else. */
  private async finishedSpec(record: RunRecord, run: FabroRun): Promise<void> {
    if (record.revision) return this.finishedRevision(record, run);
    let result: { value: SpecResult; entry: ArtifactEntry } | null;
    try {
      result = await this.readResult(run.id, checkSpecResult);
    } catch (error) {
      // the run is already marked finished: say so now, or nothing ever will
      return this.draftNotPublished(record, `reading its result failed: ${error}`);
    }
    // a revision result only counts from a run started as one
    if (!result || result.value.kind === "revision") return this.noResult(record);
    const spec = result.value;
    if (spec.kind === "back") {
      try {
        // once the move is made the issue may come back, so the attempt goes first
        await this.apply(record.issue, { labels: spec.labels, state: "needs-info", message: spec.message }, () =>
          this.deps.store.clearSpec(record.issue),
        );
      } catch (error) {
        this.deps.log?.(`sending issue ${record.issue} back after run ${record.runId} failed partway: ${error}`);
      }
      return;
    }
    const reason = await this.publishDraft(record, result.entry, spec);
    if (reason !== null) await this.draftNotPublished(record, reason);
  }

  /**
   * A revision run's result, used only while the draft still waits: a revision of the published
   * change with the draft's own labels, committed on top of the draft branch, with its comment held
   * for the revised pages. Anything else changes nothing on the branch, and the issue is told.
   */
  private async finishedRevision(record: RunRecord, run: FabroRun): Promise<void> {
    const { store, github } = this.deps;
    const refuse = async (text: string, why: string) => {
      this.deps.log?.(`revision run ${record.runId} for issue ${record.issue} not used: ${why}`);
      await post(github, record.issue, `${text}\n\n${this.link(record.runId)}`);
      await this.afterRevision(record.issue);
    };
    let result: { value: SpecResult; entry: ArtifactEntry } | null;
    try {
      result = await this.readResult(run.id, checkSpecResult);
    } catch (error) {
      return refuse(FEEDBACK_REPLIES.unusable, `reading its result failed: ${error}`);
    }
    const draft = store.draftRun(record.issue);
    if (!result || result.value.kind !== "revision" || !draft?.change || result.value.change !== draft.change) {
      return refuse(FEEDBACK_REPLIES.unusable, "no usable revision of the published change");
    }
    const spec = result.value;
    const labels = await this.draftLabels(record.issue, draft);
    if ([...spec.labels].sort().join() !== [...labels].sort().join()) return refuse(FEEDBACK_REPLIES.unusable, "its labels differ from the draft's");
    const waits = await draftWaits(store, github, record.issue);
    if (!waits) return refuse(FEEDBACK_REPLIES.tooLate, "the issue moved on");
    const feedback = store.feedbackOf(record.runId);
    // the comment that offered the round the revision may replace, read before the commit
    const roundCommentId = store.draftState(spec.change)?.commentId ?? null;
    const outcome = await this.drafts.publishRevision(record, spec, {
      confirmed: waits.confirmed,
      feedbackLinks: feedbackLinks(record.issue, feedback.map((f) => f.commentId)),
      answered: feedback.map((f) => ({ author: f.author, link: commentUrl(record.issue, f.commentId), body: f.body })),
    });
    if (!outcome.ok && outcome.refusal === "branch-moved" && !record.retry) {
      // once: the same feedback again on the draft as it now stands, with anything that came in meanwhile
      this.deps.log?.(`revision run ${record.runId} for issue ${record.issue} not used: ${outcome.reason}; revising the new draft`);
      store.reopenFeedback(record.runId, true);
      await post(github, record.issue, `${FEEDBACK_REPLIES.branchMovedRetrying}\n\n${this.link(record.runId)}`);
      await this.afterRevision(record.issue);
      return;
    }
    if (!outcome.ok) {
      const text = {
        unusable: FEEDBACK_REPLIES.unusable,
        "moved-file": FEEDBACK_REPLIES.movedFile,
        "branch-moved": FEEDBACK_REPLIES.branchMoved,
        confirmed: FEEDBACK_REPLIES.confirmed,
      }[outcome.refusal];
      return refuse(text, outcome.reason);
    }
    // the revision may have redone or removed the picked sketch
    store.clearPick(record.issue);
    try {
      const comment = (thumbnails: boolean) =>
        `${spec.message}\n\n${draftLine(spec, this.link(record.runId), outcome.options, thumbnails, outcome.head)}`;
      store.addWaitingDraft({
        runId: record.runId,
        issue: record.issue,
        body: comment(true),
        plainBody: comment(false),
        // the kept round's thumbnails too, so the edited comment shows them
        urls: [...draftUrls(spec, outcome.head), ...(outcome.round ? roundUrls(spec.change, outcome.round) : [])],
        expect: revisionPages(spec.change, outcome.sketchTexts),
        change: spec.change,
        offered: offeredLetters(spec.files),
        round: outcome.round?.n ?? null,
        roundComment: outcome.round ? roundCommentId : null,
      });
    } catch (error) {
      this.deps.log?.(`revision of ${spec.change} for issue ${record.issue} is committed, but holding its comment failed: ${error}`);
    }
  }

  /**
   * The labels a revision must keep: the draft's, as recorded when it was published; for a draft
   * from before that, its spec run's result read again from Fabro, or failing that, the issue's own
   * needs-design label.
   */
  private async draftLabels(issue: number, draft: RunRecord): Promise<string[]> {
    const state = this.deps.store.draftState(draft.change ?? "");
    if (state) return state.labels;
    try {
      const old = await this.readResult(draft.runId, checkSpecResult);
      if (old && old.value.kind === "draft") return old.value.labels;
    } catch {
      // Fabro no longer has the run; the issue's label stands in
    }
    return (await this.deps.github.issue(issue)).labels.some((l) => l.name === "needs-design") ? ["needs-design"] : [];
  }

  /** A build run's result: its work published on the draft branch and a pull request, or a report of why not. */
  private async finishedBuild(record: RunRecord, run: FabroRun): Promise<void> {
    const reason = await this.publishBuild(record, run.id);
    if (reason === "no-result") await this.noResult(record);
  }

  /**
   * Reads a build run's result and summary and publishes it. Returns "no-result" when the result
   * is unusable or names another change than the issue's G2, else what the publisher did.
   */
  private async publishBuild(record: RunRecord, runId: string): Promise<"no-result" | string | null> {
    const { store, fabro } = this.deps;
    let read: Awaited<ReturnType<RunWatcher["readBuild"]>>;
    try {
      read = await this.readBuild(runId);
    } catch (error) {
      this.deps.log?.(`reading the result of build run ${record.runId} failed: ${error}`);
      return "no-result";
    }
    const approval = store.approval(record.issue);
    if (!read || !approval || read.result.change !== approval.change) return "no-result";
    const outcome = await this.builds.publish(record, approval, read.result, read.summary, this.link(record.runId));
    return outcome.kind === "published" || outcome.kind === "stopped" ? null : outcome.reason;
  }

  private async readBuild(runId: string) {
    const result = await this.readResult(runId, checkBuildResult);
    if (!result) return null;
    const entries = (await this.deps.fabro.artifacts(runId)).filter(
      (e) => e.stage_id === result.entry.stage_id && e.relative_path === PR_SUMMARY,
    );
    const summaryEntry = entries.sort((a, b) => b.retry - a.retry)[0];
    const summary = summaryEntry ? await this.deps.fabro.artifact(runId, summaryEntry) : null;
    return { result: result.value, summary };
  }

  /**
   * Publishes a succeeded build run's work again, without a new run: Nate's command for when only
   * the publishing failed. Returns null when published, else the reason.
   */
  async republishBuild(runId: string): Promise<string | null> {
    const record = this.deps.store.run(runId);
    if (!record || record.workflow !== "build") return `${runId} isn't a recorded build run`;
    const approval = this.deps.store.approval(record.issue);
    if (approval?.pullRequest != null) return `issue ${record.issue} already has pull request #${approval.pullRequest}`;
    try {
      const run = await this.deps.fabro.run(runId);
      if (run?.lifecycle.status.kind !== "succeeded") return `${runId} isn't a succeeded build run`;
    } catch (error) {
      return `Fabro failed: ${error instanceof Error ? error.message : error}`;
    }
    const reason = await this.publishBuild(record, runId);
    return reason === "no-result" ? `${runId} left no usable build result` : reason;
  }

  private async draftNotPublished(record: RunRecord, reason: string): Promise<void> {
    this.deps.log?.(`spec run ${record.runId} for issue ${record.issue}: draft not published: ${reason}`);
    await this.hold(record.issue, record.workflow, "issue owner");
    await post(
      this.deps.github,
      record.issue,
      `The agent's draft couldn't be published. Nate will look at it.\n\n${this.link(record.runId)}`,
    );
  }

  /**
   * Publishes a succeeded spec run's draft again from Fabro's record of it, without a new run: Nate's
   * command for when only the publishing failed. Returns null when published, else the reason,
   * and posts nothing on the issue when it can't publish.
   */
  async republish(runId: string): Promise<string | null> {
    const record = this.deps.store.run(runId);
    if (!record || record.workflow !== "spec") return `${runId} isn't a recorded spec run`;
    try {
      const run = await this.deps.fabro.run(runId);
      if (run?.lifecycle.status.kind !== "succeeded") return `${runId} isn't a succeeded spec run`;
      const result = await this.readResult(runId, checkSpecResult);
      if (!result || result.value.kind !== "draft") return `${runId} left no draft to publish`;
      return await this.publishDraft(record, result.entry, result.value);
    } catch (error) {
      return `Fabro failed: ${error instanceof Error ? error.message : error}`;
    }
  }

  /** Commits the draft, holds its comment and labels the issue; null when published, else why it wasn't. */
  private async publishDraft(record: RunRecord, entry: ArtifactEntry, spec: Extract<SpecResult, { kind: "draft" }>): Promise<string | null> {
    const outcome = await this.drafts.publish(record, entry, spec);
    if (!outcome.ok) return outcome.reason;
    // a question answered in Fabro during the run can leave it with the submitter while it waits for G2
    await this.hold(record.issue, record.workflow, "issue owner");
    // published: from here a failure is only logged, never reported as unpublished
    try {
      const comment = (thumbnails: boolean) => `${spec.message}\n\n${draftLine(spec, this.link(record.runId), outcome.options, thumbnails)}`;
      this.deps.store.addWaitingDraft({
        runId: record.runId,
        issue: record.issue,
        body: comment(true),
        plainBody: comment(false),
        urls: draftUrls(spec),
        change: spec.change,
        offered: offeredLetters(spec.files),
      });
      if (spec.labels.length) await this.deps.github.addLabels(record.issue, spec.labels);
    } catch (error) {
      this.deps.log?.(`draft ${outcome.branch} for issue ${record.issue} is published, but updating the issue failed: ${error}`);
    }
    return null;
  }

  private async readResult<T>(runId: string, check: (raw: unknown) => T | null): Promise<{ value: T; entry: ArtifactEntry } | null> {
    const entry = latestResult(await this.deps.fabro.artifacts(runId));
    if (!entry) return null;
    const text = await this.deps.fabro.artifact(runId, entry);
    try {
      const value = check(JSON.parse(text));
      return value === null ? null : { value, entry };
    } catch {
      return null; // not JSON: Fabro answered, and the result is unusable
    }
  }

  /**
   * Moves the state first; if the move is refused, nothing from the result is applied and the
   * issue owner holds it. Then gives the issue to its holder, before the labels and the message.
   * Returns whether it applied.
   */
  private async apply(issue: number, result: WorkflowResult, afterMove?: () => void): Promise<boolean> {
    const { github } = this.deps;
    if (result.state && !(await moveState(github, issue, result.state))) {
      await this.deps.hold?.(issue, "issue owner");
      return false;
    }
    afterMove?.();
    if (result.state === "needs-info") await this.deps.hold?.(issue, "submitter");
    else if (result.state === "spec-review") await this.deps.hold?.(issue, "issue owner");
    if (result.labels.length) {
      const current = (await github.issue(issue)).labels.map((l) => l.name);
      for (const label of result.labels) {
        const group = labelGroup(label);
        for (const old of current) if (group && old !== label && labelGroup(old) === group) await github.removeLabel(issue, old);
      }
      await github.addLabels(issue, result.labels);
    }
    if (result.message) await post(github, issue, result.message);
    return true;
  }
}
