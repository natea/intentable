import { PAGES_BASE } from "./config";
import { safeText } from "./drafts";
import type { GitHub, TrackedIssue } from "./github";
import { MARKER } from "./issue";
import type { PublishedDraft, Store } from "./store";
import { parseTasks, type TaskGroup } from "./tasks";

/** A title for GitHub: long enough for any real one, short enough to read in a list. */
export const MAX_TITLE = 120;

/** One line of a task's text, without what GitHub would link or notify, or a comment that could hide text. */
export function cleanTaskLine(line: string): string {
  return line
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S*/gi, "")
    .replace(/\bwww\.\S+/gi, "")
    .replace(/@[\w-]+/g, "")
    .replace(/#\d+/g, "")
    .replaceAll("<!--", "")
    .trimEnd();
}

export function subIssueTitle(change: string, group: TaskGroup): string {
  return `${safeText(group.title, MAX_TITLE) ?? `Group ${group.number}`} (${change})`;
}

export function subIssueBody(change: string, issue: number, group: TaskGroup): string {
  const page = `${PAGES_BASE}/changes/${change}/#/changes/${change}`;
  const tasks = group.tasks.flatMap((task) => task.lines.map(cleanTaskLine));
  return [
    `Part of #${issue}. [Read the proposal](${page}).`,
    "",
    ...(tasks.length ? [...tasks, ""] : []),
    `This list follows the proposal's \`tasks.md\`, so a box ticked here is overwritten. Questions go on #${issue}.`,
    "",
    `<sub>Posted by intentable's bridge.</sub>`,
    MARKER,
  ].join("\n");
}

function wantedState(group: TaskGroup): { state: "open" | "closed"; reason: string | null } {
  return group.tasks.length && group.tasks.every((t) => t.done) ? { state: "closed", reason: "completed" } : { state: "open", reason: null };
}

type TrackerDeps = { github: GitHub; store: Store; log?: (message: string) => void };

/** Keeps each confirmed draft's sub-issues matching its tasks.md, which is the source of truth. */
export class TaskTracker {
  private readonly log: (message: string) => void;
  /** The sync running for each change, and the one queued to run after it. */
  private readonly queues = new Map<string, { running: Promise<boolean>; next?: Promise<boolean> }>();

  constructor(private readonly deps: TrackerDeps) {
    this.log = deps.log ?? ((m) => console.log(m));
  }

  /**
   * Syncs a draft, one sync per change at a time: one asked for during another runs once after it,
   * and reads fresh. True when everything synced. Never rejects, so a failure can't block the queue.
   */
  sync(draft: PublishedDraft): Promise<boolean> {
    const queue = this.queues.get(draft.change);
    if (queue) {
      queue.next ??= queue.running.then(() => {
        queue.next = undefined;
        return this.begin(draft);
      });
      return queue.next;
    }
    return this.begin(draft);
  }

  private begin(draft: PublishedDraft): Promise<boolean> {
    const running = this.syncDraft(draft)
      .catch((error) => {
        this.log(`sync of ${draft.change} failed: ${error}`);
        return false;
      })
      .finally(() => {
        const queue = this.queues.get(draft.change);
        if (queue?.running === running && !queue.next) this.queues.delete(draft.change);
      });
    const queue = this.queues.get(draft.change);
    if (queue) queue.running = running;
    else this.queues.set(draft.change, { running });
    return running;
  }

  private async syncDraft(draft: PublishedDraft): Promise<boolean> {
    const { store } = this.deps;
    const recorded = store.taskIssues(draft.change);
    if (!recorded.length && !(await this.confirmed(draft))) return true;
    const text = await this.tasksText(draft.change);
    const groups = text === null ? [] : parseTasks(text, this.log);
    if (!groups.length) {
      this.log(`no task groups to sync for ${draft.change}; changing nothing`);
      return true;
    }
    let ok = true;
    const attempt = async (what: string, work: () => Promise<void>) => {
      try {
        await work();
      } catch (error) {
        ok = false;
        this.log(`sync of ${draft.change}, ${what}: ${error}`);
      }
    };
    for (const group of groups) await attempt(`group ${group.number}`, () => this.syncGroup(draft, group));
    const numbers = new Set(groups.map((g) => g.number));
    for (const row of recorded.filter((r) => !numbers.has(r.group))) {
      await attempt(`removed group ${row.group}`, async () => {
        const current = await this.deps.github.trackedIssue(row.issue);
        if (current.state !== "closed" || current.state_reason !== "not_planned") {
          await this.deps.github.editIssue(row.issue, { state: "closed", state_reason: "not_planned" });
        }
      });
    }
    return ok;
  }

  /** Only the draft's own commits count: the history behind it holds other changes' G2 commits. */
  private async confirmed(draft: PublishedDraft): Promise<boolean> {
    if (!draft.targetSha) return false;
    const messages = await this.deps.github.commitMessages(draft.targetSha, `change/${draft.change}`);
    return (messages ?? []).some((m) => m.split("\n")[0] === `Confirm proposal ${draft.change} (G2)`);
  }

  /** tasks.md on the draft's branch, or in the archive when the last push also archived the change. */
  private async tasksText(change: string): Promise<string | null> {
    const { github } = this.deps;
    const branch = `change/${change}`;
    const live = await github.fileText(`openspec/changes/${change}/tasks.md`, branch);
    if (live !== null) return live;
    const archived = ((await github.folderNames("openspec/changes/archive", branch)) ?? []).find(
      (name) => /^\d{4}-\d{2}-\d{2}-/.test(name) && name.slice(11) === change,
    );
    return archived ? github.fileText(`openspec/changes/archive/${archived}/tasks.md`, branch) : null;
  }

  private async syncGroup(draft: PublishedDraft, group: TaskGroup): Promise<void> {
    const { github, store } = this.deps;
    const title = subIssueTitle(draft.change, group);
    const body = subIssueBody(draft.change, draft.issue, group);
    const row = store.taskIssues(draft.change).find((r) => r.group === group.number);
    let current: TrackedIssue;
    let number: number;
    if (row) {
      number = row.issue;
      current = await github.trackedIssue(number);
    } else {
      current = await github.createIssue(title, body);
      number = current.number;
      // recorded before attaching, so a failed attach can't create a second one
      store.addTaskIssue(draft.change, group.number, number, current.id);
    }
    if (!current.parent_issue_url) await github.addSubIssue(draft.issue, current.id);
    const want = wantedState(group);
    const edits: Parameters<GitHub["editIssue"]>[1] = {};
    if (current.title !== title) edits.title = title;
    if (current.body !== body) edits.body = body;
    const stateMatches = current.state === want.state && (want.state === "open" || current.state_reason === want.reason);
    if (!stateMatches) {
      edits.state = want.state;
      edits.state_reason = want.state === "closed" ? "completed" : "reopened";
    }
    if (Object.keys(edits).length) await github.editIssue(number, edits);
  }
}
