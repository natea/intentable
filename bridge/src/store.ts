import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export type Workflow = "triage" | "clarify" | "spec" | "build";

export type RunRecord = {
  runId: string;
  issue: number;
  workflow: Workflow;
  finished: boolean;
  /** The commit the run targeted; null for runs from before it was recorded. */
  targetSha?: string | null;
  /** The change a spec run's draft was published as, once it is; a revision run never sets it. */
  change?: string | null;
  /** A spec run started to revise a published draft from feedback (see design-feedback). */
  revision?: boolean;
  /** A revision started again because the draft moved under the one before it; it isn't retried again. */
  retry?: boolean;
};

/** A comment taken as feedback on a waiting draft, and the revision run that answered it. */
export type FeedbackComment = { commentId: number; issue: number; author: string; body: string; runId: string | null };

/** The sketch picked on an issue: its letter, the comment, the draft head then, and whether G2 came first. */
export type Pick = { issue: number; letter: string; commentId: number; head: string; afterG2: boolean };

/** A published draft as it stands: its latest head, its labels, and the letters its latest comment offered. */
export type DraftState = { change: string; issue: number; head: string | null; labels: string[]; offered: string[]; commentId: number | null };

/** Gate G2 for an issue: Nate's approving comment, the commit recording it, and what the build made of it. */
export type Approval = {
  issue: number;
  change: string;
  commentId: number;
  /** The commit "Confirm proposal <name> (G2)" on the draft branch. */
  g2Sha: string;
  /** The run branch head the draft branch was fast-forwarded to, once a build is published. */
  buildHead: string | null;
  /** The pull request opened for the build, once it is. */
  pullRequest: number | null;
  /** The pull request's merge commit, once it is merged (see change-delivery). */
  mergeSha: string | null;
  /** The pages the build named for checking its preview (see change-delivery). */
  previewPaths: { path: string; check: string }[];
  approvedAt: string;
};

/** A kept round's comment, to be pointed at its kept sketches (see design-feedback). */
export type RoundEdit = { commentId: number; issue: number; change: string; round: number; revisionUrl: string; createdAt: string };

/** A draft's comment, held until the Spek job has published what it links to. */
export type WaitingDraft = {
  runId: string;
  issue: number;
  /** The comment with its thumbnails. */
  body: string;
  /** The comment without them, for when they never appear. */
  plainBody: string;
  /** What must be live before the comment goes out. */
  urls: string[];
  /** Pages that must serve a revision's own text before the comment goes out, by URL. */
  expect?: Record<string, string>;
  /** The change and letters the comment offers, recorded once it is posted. */
  change?: string | null;
  offered?: string[];
  /** For a revision that kept a round: its number, and the comment that offered it, to edit once this one is posted. */
  round?: number | null;
  roundComment?: number | null;
  publishedAt: string;
};

/** A draft the bridge published: its change, its issue and the commit its branch started from. */
export type PublishedDraft = { change: string; issue: number; targetSha: string | null };
/** The sub-issue recorded for a task group; the group's number is text, because `4b` is one. */
export type TaskIssue = { group: string; issue: number; issueId: number };

/**
 * What GitHub doesn't hold: deliveries handled, runs started, questions posted, comments
 * handled, the GitHub account first seen under each intake login, and each issue's G2 and
 * build attempt. Issue state lives in GitHub labels, not here.
 */
export class Store {
  readonly db: Database;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path, { create: true, strict: true });
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY, received_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (
        run_id TEXT PRIMARY KEY, issue INTEGER NOT NULL, workflow TEXT NOT NULL,
        finished INTEGER NOT NULL DEFAULT 0, started_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS questions (
        run_id TEXT NOT NULL, question_id TEXT NOT NULL, issue INTEGER NOT NULL,
        comment_id INTEGER NOT NULL, answered INTEGER NOT NULL DEFAULT 0, posted_at TEXT NOT NULL,
        PRIMARY KEY (run_id, question_id));
      CREATE TABLE IF NOT EXISTS handled_comments (comment_id INTEGER PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS intake_accounts (login TEXT PRIMARY KEY, user_id INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS spec_attempts (issue INTEGER PRIMARY KEY, claimed_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS approvals (
        issue INTEGER PRIMARY KEY, change TEXT NOT NULL, comment_id INTEGER NOT NULL, g2_sha TEXT NOT NULL,
        build_head TEXT, pull_request INTEGER, approved_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS build_attempts (issue INTEGER PRIMARY KEY, claimed_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS waiting_drafts (
        run_id TEXT PRIMARY KEY, issue INTEGER NOT NULL, body TEXT NOT NULL, plain_body TEXT NOT NULL,
        urls TEXT NOT NULL, published_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback (
        comment_id INTEGER PRIMARY KEY, issue INTEGER NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL,
        run_id TEXT, received_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS picks (
        issue INTEGER PRIMARY KEY, letter TEXT NOT NULL, comment_id INTEGER NOT NULL, head TEXT NOT NULL,
        after_g2 INTEGER NOT NULL, picked_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS draft_states (
        change TEXT PRIMARY KEY, issue INTEGER NOT NULL, head TEXT, labels TEXT NOT NULL, offered TEXT NOT NULL,
        comment_id INTEGER);
      CREATE TABLE IF NOT EXISTS round_edits (
        comment_id INTEGER PRIMARY KEY, issue INTEGER NOT NULL, change TEXT NOT NULL, round INTEGER NOT NULL,
        revision_url TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS task_issues (
        change TEXT NOT NULL, task_group TEXT NOT NULL, issue INTEGER NOT NULL, issue_id INTEGER NOT NULL,
        PRIMARY KEY (change, task_group));
    `);
    // Runs from before runs were started over the API were started when recorded.
    // a build's merge commit, for the deploy check (change-delivery)
    const approvalColumns = this.db.query("PRAGMA table_info(approvals)").all() as { name: string }[];
    if (!approvalColumns.some((c) => c.name === "merge_sha")) this.db.exec("ALTER TABLE approvals ADD COLUMN merge_sha TEXT");
    if (!approvalColumns.some((c) => c.name === "preview_paths")) this.db.exec("ALTER TABLE approvals ADD COLUMN preview_paths TEXT");
    const columns = this.db.query("PRAGMA table_info(runs)").all() as { name: string }[];
    if (!columns.some((c) => c.name === "started")) {
      this.db.exec("ALTER TABLE runs ADD COLUMN started INTEGER NOT NULL DEFAULT 1");
    }
    // Runs from before spec runs have no target commit or change recorded.
    if (!columns.some((c) => c.name === "target_sha")) this.db.exec("ALTER TABLE runs ADD COLUMN target_sha TEXT");
    if (!columns.some((c) => c.name === "change")) this.db.exec("ALTER TABLE runs ADD COLUMN change TEXT");
    if (!columns.some((c) => c.name === "revision")) this.db.exec("ALTER TABLE runs ADD COLUMN revision INTEGER NOT NULL DEFAULT 0");
    if (!columns.some((c) => c.name === "retry")) this.db.exec("ALTER TABLE runs ADD COLUMN retry INTEGER NOT NULL DEFAULT 0");
    // feedback put back because the draft moved under its revision: the next revision is a retry
    const feedback = this.db.query("PRAGMA table_info(feedback)").all() as { name: string }[];
    if (!feedback.some((c) => c.name === "moved")) this.db.exec("ALTER TABLE feedback ADD COLUMN moved INTEGER NOT NULL DEFAULT 0");
    const waiting = this.db.query("PRAGMA table_info(waiting_drafts)").all() as { name: string }[];
    if (!waiting.some((c) => c.name === "expect")) {
      this.db.exec("ALTER TABLE waiting_drafts ADD COLUMN expect TEXT");
      this.db.exec("ALTER TABLE waiting_drafts ADD COLUMN change TEXT");
      this.db.exec("ALTER TABLE waiting_drafts ADD COLUMN offered TEXT");
    }
    // a revision's waiting comment from before kept rounds has none
    if (!waiting.some((c) => c.name === "round")) {
      this.db.exec("ALTER TABLE waiting_drafts ADD COLUMN round INTEGER");
      this.db.exec("ALTER TABLE waiting_drafts ADD COLUMN round_comment INTEGER");
    }
  }

  /** Records a delivery; false if it was already handled. */
  claimDelivery(id: string): boolean {
    return this.db.run("INSERT OR IGNORE INTO deliveries VALUES (?, ?)", [id, now()]).changes === 1;
  }

  /** Forgets a delivery whose run couldn't start, so a manual redelivery retries it. */
  forgetDelivery(id: string): void {
    this.db.run("DELETE FROM deliveries WHERE id = ?", [id]);
  }

  /** Records a run; one created but not yet started is recorded with `started: false`. */
  addRun(run: Omit<RunRecord, "finished" | "change"> & { started?: boolean }): void {
    this.db.run("INSERT INTO runs (run_id, issue, workflow, started_at, started, target_sha, revision, retry) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
      run.runId,
      run.issue,
      run.workflow,
      now(),
      run.started === false ? 0 : 1,
      run.targetSha ?? null,
      run.revision ? 1 : 0,
      run.retry ? 1 : 0,
    ]);
  }

  /** One run by its ID, or null. */
  run(runId: string): RunRecord | null {
    const row = this.db.query(`SELECT ${RUN_COLUMNS} FROM runs WHERE run_id = ?`).get(runId);
    return row ? toRun(row) : null;
  }

  /** A published draft whose comment waits for its pages to be live. */
  addWaitingDraft(draft: Omit<WaitingDraft, "publishedAt">): void {
    this.db.run(
      "INSERT OR REPLACE INTO waiting_drafts (run_id, issue, body, plain_body, urls, published_at, expect, change, offered, round, round_comment) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [
        draft.runId,
        draft.issue,
        draft.body,
        draft.plainBody,
        JSON.stringify(draft.urls),
        now(),
        draft.expect ? JSON.stringify(draft.expect) : null,
        draft.change ?? null,
        draft.offered ? JSON.stringify(draft.offered) : null,
        draft.round ?? null,
        draft.roundComment ?? null,
      ],
    );
  }

  /** Whether a draft comment for the issue still waits for its pages. */
  hasWaitingDraft(issue: number): boolean {
    return this.db.query("SELECT 1 FROM waiting_drafts WHERE issue = ?").get(issue) !== null;
  }

  waitingDrafts(): WaitingDraft[] {
    const rows = this.db.query("SELECT * FROM waiting_drafts ORDER BY published_at").all() as {
      run_id: string;
      issue: number;
      body: string;
      plain_body: string;
      urls: string;
      published_at: string;
      expect: string | null;
      change: string | null;
      offered: string | null;
      round: number | null;
      round_comment: number | null;
    }[];
    return rows.map((r) => ({
      runId: r.run_id,
      issue: r.issue,
      body: r.body,
      plainBody: r.plain_body,
      urls: JSON.parse(r.urls) as string[],
      expect: r.expect ? (JSON.parse(r.expect) as Record<string, string>) : undefined,
      change: r.change,
      offered: r.offered ? (JSON.parse(r.offered) as string[]) : undefined,
      round: r.round,
      roundComment: r.round_comment,
      publishedAt: r.published_at,
    }));
  }

  removeWaitingDraft(runId: string): void {
    this.db.run("DELETE FROM waiting_drafts WHERE run_id = ?", [runId]);
  }

  /** A kept round's comment to edit; the same comment again replaces it. */
  addRoundEdit(edit: Omit<RoundEdit, "createdAt">): void {
    this.db.run("INSERT OR REPLACE INTO round_edits VALUES (?, ?, ?, ?, ?, ?)", [edit.commentId, edit.issue, edit.change, edit.round, edit.revisionUrl, now()]);
  }

  roundEdits(): RoundEdit[] {
    const rows = this.db.query("SELECT * FROM round_edits ORDER BY created_at").all() as {
      comment_id: number;
      issue: number;
      change: string;
      round: number;
      revision_url: string;
      created_at: string;
    }[];
    return rows.map((r) => ({ commentId: r.comment_id, issue: r.issue, change: r.change, round: r.round, revisionUrl: r.revision_url, createdAt: r.created_at }));
  }

  removeRoundEdit(commentId: number): void {
    this.db.run("DELETE FROM round_edits WHERE comment_id = ?", [commentId]);
  }

  /** Records the change a spec run's draft was published as. */
  setChange(runId: string, change: string): void {
    this.db.run("UPDATE runs SET change = ? WHERE run_id = ?", [change, runId]);
  }

  /** The change an issue's spec run published as its draft, if any; build runs never count. */
  publishedChange(issue: number): string | null {
    const row = this.db
      .query("SELECT change FROM runs WHERE issue = ? AND workflow = 'spec' AND change IS NOT NULL ORDER BY started_at DESC LIMIT 1")
      .get(issue) as {
      change: string;
    } | null;
    return row?.change ?? null;
  }

  /** The published draft of a change, or null. */
  publishedDraft(change: string): PublishedDraft | null {
    return this.publishedDrafts().find((d) => d.change === change) ?? null;
  }

  /** Every draft the bridge published, the newest run for each change. */
  publishedDrafts(): PublishedDraft[] {
    const rows = this.db.query("SELECT change, issue, target_sha FROM runs WHERE change IS NOT NULL ORDER BY started_at DESC").all() as {
      change: string;
      issue: number;
      target_sha: string | null;
    }[];
    const drafts = new Map<string, PublishedDraft>();
    for (const r of rows) if (!drafts.has(r.change)) drafts.set(r.change, { change: r.change, issue: r.issue, targetSha: r.target_sha });
    return [...drafts.values()];
  }

  taskIssues(change: string): TaskIssue[] {
    const rows = this.db.query("SELECT task_group, issue, issue_id FROM task_issues WHERE change = ?").all(change) as {
      task_group: string;
      issue: number;
      issue_id: number;
    }[];
    return rows.map((r) => ({ group: r.task_group, issue: r.issue, issueId: r.issue_id }));
  }

  addTaskIssue(change: string, group: string, issue: number, issueId: number): void {
    this.db.run("INSERT INTO task_issues VALUES (?, ?, ?, ?)", [change, group, issue, issueId]);
  }

  /** Whether an issue is a sub-issue the bridge recorded. */
  isTaskIssue(issue: number): boolean {
    return this.db.query("SELECT 1 FROM task_issues WHERE issue = ?").get(issue) !== null;
  }

  /** The spec run whose draft is the issue's published proposal, with its change and target commit. */
  draftRun(issue: number): RunRecord | null {
    const row = this.db
      .query(`SELECT ${RUN_COLUMNS} FROM runs WHERE issue = ? AND workflow = 'spec' AND change IS NOT NULL ORDER BY started_at DESC, rowid DESC LIMIT 1`)
      .get(issue);
    return row ? toRun(row) : null;
  }

  /** Records feedback on a waiting draft, pending until a revision run answers it; false if already recorded. */
  addFeedback(issue: number, comment: { id: number; author: string; body: string }): boolean {
    return (
      this.db.run("INSERT OR IGNORE INTO feedback (comment_id, issue, author, body, received_at) VALUES (?, ?, ?, ?, ?)", [
        comment.id,
        issue,
        comment.author,
        comment.body,
        now(),
      ]).changes === 1
    );
  }

  /** The issue's feedback no revision run has answered yet, oldest first. */
  pendingFeedback(issue: number): FeedbackComment[] {
    return (
      this.db.query("SELECT * FROM feedback WHERE issue = ? AND run_id IS NULL ORDER BY comment_id").all(issue) as {
        comment_id: number;
        issue: number;
        author: string;
        body: string;
        run_id: string | null;
      }[]
    ).map((r) => ({ commentId: r.comment_id, issue: r.issue, author: r.author, body: r.body, runId: r.run_id }));
  }

  /** Issues with feedback no revision run has answered. */
  issuesWithPendingFeedback(): number[] {
    return (this.db.query("SELECT DISTINCT issue FROM feedback WHERE run_id IS NULL ORDER BY issue").all() as { issue: number }[]).map((r) => r.issue);
  }

  /** Marks feedback as answered by a revision run. */
  answerFeedback(commentIds: number[], runId: string): void {
    for (const id of commentIds) this.db.run("UPDATE feedback SET run_id = ?, moved = 0 WHERE comment_id = ?", [runId, id]);
  }

  /**
   * Puts a revision run's feedback back in the queue: for Nate's retry after the run failed, or,
   * with `moved`, for the bridge's own retry after the draft moved under the run.
   */
  reopenFeedback(runId: string, moved = false): number {
    return this.db.run("UPDATE feedback SET run_id = NULL, moved = ? WHERE run_id = ?", [moved ? 1 : 0, runId]).changes;
  }

  /** Whether the issue's pending feedback was put back because the draft moved, so its revision is a retry. */
  pendingAfterMove(issue: number): boolean {
    return this.db.query("SELECT 1 FROM feedback WHERE issue = ? AND run_id IS NULL AND moved = 1").get(issue) !== null;
  }

  /** The issue's latest revision run, if any. */
  latestRevisionRun(issue: number): RunRecord | null {
    const row = this.db
      .query(`SELECT ${RUN_COLUMNS} FROM runs WHERE issue = ? AND revision = 1 ORDER BY started_at DESC, rowid DESC LIMIT 1`)
      .get(issue);
    return row ? toRun(row) : null;
  }

  /** The feedback a revision run answers. */
  feedbackOf(runId: string): FeedbackComment[] {
    return (
      this.db.query("SELECT * FROM feedback WHERE run_id = ? ORDER BY comment_id").all(runId) as {
        comment_id: number;
        issue: number;
        author: string;
        body: string;
        run_id: string | null;
      }[]
    ).map((r) => ({ commentId: r.comment_id, issue: r.issue, author: r.author, body: r.body, runId: r.run_id }));
  }

  /** Records the issue's pick, replacing an earlier one. */
  setPick(p: Pick): void {
    this.db.run("INSERT OR REPLACE INTO picks VALUES (?, ?, ?, ?, ?, ?)", [p.issue, p.letter, p.commentId, p.head, p.afterG2 ? 1 : 0, now()]);
  }

  pick(issue: number): Pick | null {
    const r = this.db.query("SELECT * FROM picks WHERE issue = ?").get(issue) as {
      issue: number;
      letter: string;
      comment_id: number;
      head: string;
      after_g2: number;
    } | null;
    return r && { issue: r.issue, letter: r.letter, commentId: r.comment_id, head: r.head, afterG2: r.after_g2 === 1 };
  }

  /** Clears the issue's pick, as a committed revision does. */
  clearPick(issue: number): void {
    this.db.run("DELETE FROM picks WHERE issue = ?", [issue]);
  }

  /** Records a published draft's current state; fields left out keep their value. */
  setDraftState(s: Partial<DraftState> & { change: string; issue: number }): void {
    const old = this.draftState(s.change);
    const next: DraftState = {
      change: s.change,
      issue: s.issue,
      head: s.head !== undefined ? s.head : (old?.head ?? null),
      labels: s.labels ?? old?.labels ?? [],
      offered: s.offered ?? old?.offered ?? [],
      commentId: s.commentId !== undefined ? s.commentId : (old?.commentId ?? null),
    };
    this.db.run("INSERT OR REPLACE INTO draft_states VALUES (?, ?, ?, ?, ?, ?)", [
      next.change,
      next.issue,
      next.head,
      JSON.stringify(next.labels),
      JSON.stringify(next.offered),
      next.commentId,
    ]);
  }

  /** A published draft's state, or null for drafts published before the bridge recorded it. */
  draftState(change: string): DraftState | null {
    const r = this.db.query("SELECT * FROM draft_states WHERE change = ?").get(change) as {
      change: string;
      issue: number;
      head: string | null;
      labels: string;
      offered: string;
      comment_id: number | null;
    } | null;
    return (
      r && {
        change: r.change,
        issue: r.issue,
        head: r.head,
        labels: JSON.parse(r.labels) as string[],
        offered: JSON.parse(r.offered) as string[],
        commentId: r.comment_id,
      }
    );
  }

  /** Claims an issue's spec attempt; false if one is already recorded. */
  claimSpec(issue: number): boolean {
    return this.db.run("INSERT OR IGNORE INTO spec_attempts VALUES (?, ?)", [issue, now()]).changes === 1;
  }

  /** Frees an issue for a new spec attempt: after a send-back, or by Nate's retry. */
  clearSpec(issue: number): void {
    this.db.run("DELETE FROM spec_attempts WHERE issue = ?", [issue]);
  }

  hasSpecAttempt(issue: number): boolean {
    return this.db.query("SELECT 1 FROM spec_attempts WHERE issue = ?").get(issue) !== null;
  }

  /** Issues with a spec attempt but no spec run recorded: a start that failed, or a crash before it. */
  specAttemptsWithoutRun(): number[] {
    return (
      this.db
        .query(
          "SELECT issue FROM spec_attempts a WHERE NOT EXISTS (SELECT 1 FROM runs r WHERE r.issue = a.issue AND r.workflow = 'spec') ORDER BY issue",
        )
        .all() as { issue: number }[]
    ).map((r) => r.issue);
  }

  /** Records an issue's G2, replacing any earlier one, with no build published yet. */
  recordApproval(a: { issue: number; change: string; commentId: number; g2Sha: string }): void {
    this.db.run("INSERT OR REPLACE INTO approvals (issue, change, comment_id, g2_sha, approved_at) VALUES (?, ?, ?, ?, ?)", [
      a.issue,
      a.change,
      a.commentId,
      a.g2Sha,
      now(),
    ]);
  }

  /** The issue's G2, or null when none is recorded. */
  approval(issue: number): Approval | null {
    return toApproval(this.db.query("SELECT * FROM approvals WHERE issue = ?").get(issue));
  }

  /** The G2 whose build opened, or was given, this pull request. */
  approvalByPullRequest(number: number): Approval | null {
    return toApproval(this.db.query("SELECT * FROM approvals WHERE pull_request = ?").get(number));
  }

  /** The G2 of a change, by its name, for a pull request opened from its draft branch. */
  approvalByChange(change: string): Approval | null {
    return toApproval(this.db.query("SELECT * FROM approvals WHERE change = ? ORDER BY approved_at DESC LIMIT 1").get(change));
  }

  /** Records the merge commit of an issue's pull request. */
  setMergeSha(issue: number, sha: string): void {
    this.db.run("UPDATE approvals SET merge_sha = ? WHERE issue = ?", [sha, issue]);
  }

  /** Records the pages the build named for checking its preview. */
  setPreviewPaths(issue: number, paths: { path: string; check: string }[]): void {
    this.db.run("UPDATE approvals SET preview_paths = ? WHERE issue = ?", [JSON.stringify(paths), issue]);
  }

  /** Records the run branch head a build's work was fast-forwarded to on the draft branch. */
  setBuildHead(issue: number, sha: string): void {
    this.db.run("UPDATE approvals SET build_head = ? WHERE issue = ?", [sha, issue]);
  }

  /** Records the pull request opened for an issue's build. */
  setPullRequest(issue: number, number: number): void {
    this.db.run("UPDATE approvals SET pull_request = ? WHERE issue = ?", [number, issue]);
  }

  /** Claims an issue's build attempt; false if one is already recorded. */
  claimBuild(issue: number): boolean {
    return this.db.run("INSERT OR IGNORE INTO build_attempts VALUES (?, ?)", [issue, now()]).changes === 1;
  }

  /** Frees an issue for a new build attempt, by Nate's retry. */
  clearBuild(issue: number): void {
    this.db.run("DELETE FROM build_attempts WHERE issue = ?", [issue]);
  }

  hasBuildAttempt(issue: number): boolean {
    return this.db.query("SELECT 1 FROM build_attempts WHERE issue = ?").get(issue) !== null;
  }

  /** Issues with a build attempt but no build run recorded: a start that failed, or a crash before it. */
  buildAttemptsWithoutRun(): number[] {
    return (
      this.db
        .query(
          "SELECT issue FROM build_attempts a WHERE NOT EXISTS (SELECT 1 FROM runs r WHERE r.issue = a.issue AND r.workflow = 'build') ORDER BY issue",
        )
        .all() as { issue: number }[]
    ).map((r) => r.issue);
  }

  /** The issue's latest build run, if any. */
  latestBuildRun(issue: number): RunRecord | null {
    const row = this.db
      .query(`SELECT ${RUN_COLUMNS} FROM runs WHERE issue = ? AND workflow = 'build' ORDER BY started_at DESC, rowid DESC LIMIT 1`)
      .get(issue);
    return row ? toRun(row) : null;
  }

  markStarted(runId: string): void {
    this.db.run("UPDATE runs SET started = 1 WHERE run_id = ?", [runId]);
  }

  /** Runs created in Fabro whose start the bridge never saw answered, because it stopped first. */
  unstartedRuns(): RunRecord[] {
    return this.db
      .query(`SELECT ${RUN_COLUMNS} FROM runs WHERE finished = 0 AND started = 0 ORDER BY started_at`)
      .all()
      .map(toRun);
  }

  finishRun(runId: string): void {
    this.db.run("UPDATE runs SET finished = 1 WHERE run_id = ?", [runId]);
  }

  unfinishedRuns(): RunRecord[] {
    return this.db
      .query(`SELECT ${RUN_COLUMNS} FROM runs WHERE finished = 0 ORDER BY started_at`)
      .all()
      .map(toRun);
  }

  hasUnfinishedRun(issue: number): boolean {
    return this.db.query("SELECT 1 FROM runs WHERE issue = ? AND finished = 0").get(issue) !== null;
  }

  /** Records a posted question; false if it was already posted. */
  addQuestion(q: { runId: string; questionId: string; issue: number; commentId: number }): boolean {
    return (
      this.db.run(
        "INSERT OR IGNORE INTO questions (run_id, question_id, issue, comment_id, posted_at) VALUES (?, ?, ?, ?, ?)",
        [q.runId, q.questionId, q.issue, q.commentId, now()],
      ).changes === 1
    );
  }

  hasQuestion(runId: string, questionId: string): boolean {
    return this.db.query("SELECT 1 FROM questions WHERE run_id = ? AND question_id = ?").get(runId, questionId) !== null;
  }

  /** The oldest posted question on an issue that hasn't been answered. */
  openQuestion(issue: number): { runId: string; questionId: string } | null {
    const row = this.db
      .query(
        "SELECT run_id, question_id FROM questions WHERE issue = ? AND answered = 0 ORDER BY posted_at, rowid LIMIT 1",
      )
      .get(issue) as { run_id: string; question_id: string } | null;
    return row && { runId: row.run_id, questionId: row.question_id };
  }

  markAnswered(runId: string, questionId: string): void {
    this.db.run("UPDATE questions SET answered = 1 WHERE run_id = ? AND question_id = ?", [runId, questionId]);
  }

  /** Whether a comment was already handled, without claiming it. */
  commentHandled(commentId: number): boolean {
    return this.db.query("SELECT 1 FROM handled_comments WHERE comment_id = ?").get(commentId) !== null;
  }

  /** Records a comment as handled; false if it was already handled. */
  claimComment(commentId: number): boolean {
    return this.db.run("INSERT OR IGNORE INTO handled_comments VALUES (?)", [commentId]).changes === 1;
  }

  /** The GitHub account ID first seen under an intake login, recording it on first sight. */
  pinIntakeAccount(login: string, userId: number): number {
    const key = login.toLowerCase();
    this.db.run("INSERT OR IGNORE INTO intake_accounts VALUES (?, ?)", [key, userId]);
    return (this.db.query("SELECT user_id FROM intake_accounts WHERE login = ?").get(key) as { user_id: number })
      .user_id;
  }

  close(): void {
    this.db.close();
  }
}

function now(): string {
  return new Date().toISOString();
}

const RUN_COLUMNS = "run_id, issue, workflow, finished, target_sha, change, revision, retry";

function toRun(row: unknown): RunRecord {
  const r = row as {
    run_id: string;
    issue: number;
    workflow: Workflow;
    finished: number;
    target_sha: string | null;
    change: string | null;
    revision: number;
    retry: number;
  };
  return {
    runId: r.run_id,
    issue: r.issue,
    workflow: r.workflow,
    finished: r.finished === 1,
    targetSha: r.target_sha,
    change: r.change,
    // only a revision run carries the flag, so other records read as before
    ...(r.revision === 1 ? { revision: true } : {}),
    ...(r.retry === 1 ? { retry: true } : {}),
  };
}

function toApproval(row: unknown): Approval | null {
  const r = row as {
    issue: number;
    change: string;
    comment_id: number;
    g2_sha: string;
    build_head: string | null;
    pull_request: number | null;
    merge_sha?: string | null;
    preview_paths?: string | null;
    approved_at: string;
  } | null;
  return r && {
    issue: r.issue,
    change: r.change,
    commentId: r.comment_id,
    g2Sha: r.g2_sha,
    buildHead: r.build_head,
    pullRequest: r.pull_request,
    mergeSha: r.merge_sha ?? null,
    previewPaths: r.preview_paths ? (JSON.parse(r.preview_paths) as { path: string; check: string }[]) : [],
    approvedAt: r.approved_at,
  };
}
