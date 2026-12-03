export type RunStatus =
  | { kind: "succeeded"; reason: "completed" | "partial_success" }
  | { kind: "failed"; reason: string }
  | { kind: "blocked"; blocked_reason: string }
  | { kind: "dead" | "paused" | "removing" | "pending" | "runnable" | "running" | "starting" | "submitted" };

export type FabroRun = { id: string; lifecycle: { status: RunStatus } };

export type QuestionType = "yes_no" | "multiple_choice" | "multi_select" | "freeform" | "confirmation";
export type FabroQuestion = {
  id: string;
  text: string;
  question_type: QuestionType;
  options: { key: string; label: string }[];
  allow_freeform: boolean;
};

export type FabroAnswer =
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "selected"; option_key: string }
  | { kind: "text"; text: string };

/** The issue a run is for, as the workflow's inputs. */
export type RunInputs = {
  issue_number: number;
  issue_title: string;
  issue_body: string;
  issue_author: string;
  /** Every comment so far, oldest first, as JSON: [{author, body}]. */
  issue_thread: string;
  /** A build run's change, the folder under openspec/changes/ it applies; a revision run's, the one it revises. */
  change_name?: string;
  /** A revision run's feedback: the comments it answers, oldest first, as JSON [{author, body}]. */
  feedback?: string;
  /** What a revision run may change: `proposal` before G2, `sketches` after it. */
  revision_scope?: "proposal" | "sketches";
  /** A build run's picked sketch, by letter; empty when none was picked. */
  picked_design?: string;
};

/** A run that could not be started: refused, unreachable, or failing at any step. */
export class RunStartError extends Error {}

/** What the run works on: a branch of a GitHub repository, pinned to a commit. */
export type GitTarget = { kind: "git"; repo: string; branch: string; sha: string };

/** The run intent Fabro creates a run from, as `fabro run` sends it. */
export type RunIntent = {
  workflow_version_id: string;
  target: GitTarget;
  environment_id: string;
  args: { inputs: Record<string, string>; labels: Record<string, string> };
};

export type ArtifactEntry = { stage_id: string; node_slug: string; retry: number; relative_path: string; size: number };

/**
 * One file a run changed, as Fabro records it. Fabro gives `contents` while the sandbox lives; once
 * it is gone, contents are null and regular text files carry `unified_patch` from the stored diff.
 */
export type RunFile = {
  change_kind?: string;
  new_file: { name: string; contents?: string | null };
  old_file?: { name: string; contents?: string | null };
  unified_patch?: string | null;
  binary?: boolean;
  sensitive?: boolean;
  truncated?: boolean;
};
export type RunFiles = { data: RunFile[]; meta: { truncated?: boolean; total_changed?: number } };

/** The REST calls the bridge makes on the Fabro server, with its dev token. */
export class FabroApi {
  constructor(
    readonly baseUrl: string,
    private readonly devToken: string,
    /** Where Nate opens Fabro's web UI; defaults to the server's own address. */
    private readonly linkBase: string = baseUrl,
  ) {}

  private request(path: string, init: RequestInit = {}): Promise<Response> {
    return fetch(`${this.baseUrl}/api/v1${path}`, {
      ...init,
      headers: { authorization: `Bearer ${this.devToken}`, ...(init.headers ?? {}) },
    });
  }

  /** A call on the start path: any failure, including no answer at all, is a RunStartError. */
  private async startStep(step: string, path: string, body?: unknown): Promise<Response> {
    let response: Response;
    try {
      response = await this.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      throw new RunStartError(`Fabro couldn't be reached to ${step}: ${error instanceof Error ? error.message : error}`);
    }
    if (!response.ok && response.status !== 409) {
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      throw new RunStartError(`Fabro answered ${response.status} to ${step}${detail ? `: ${detail}` : ""}`);
    }
    return response;
  }

  /** Registers a workflow's files as a version, and returns the version's ID. */
  async registerWorkflow(entrypoint: string, files: Record<string, string>): Promise<string> {
    const response = await this.startStep("register the workflow", "/workflow-versions", {
      entrypoint,
      files,
      workflow_dependencies: {},
    });
    const id = ((await response.json()) as { workflow_version_id?: unknown }).workflow_version_id;
    if (typeof id !== "string" || !id) throw new RunStartError("Fabro registered the workflow but gave no version ID");
    return id;
  }

  /** Creates a run, left submitted until it is started, and returns its ID. */
  async createRun(intent: RunIntent): Promise<string> {
    const response = await this.startStep("create the run", "/runs", intent);
    if (response.status === 409) throw new RunStartError("Fabro answered 409 to create the run");
    const id = ((await response.json()) as { id?: unknown }).id;
    if (typeof id !== "string" || !id) throw new RunStartError("Fabro created the run but gave no run ID");
    return id;
  }

  /** Starts a submitted run. A 409 means it had already left `submitted`, which counts as started. */
  async startRun(id: string): Promise<void> {
    // Fabro reads a JSON body here ({"resume": false} by default) and refuses an empty one.
    await this.startStep("start the run", `/runs/${encodeURIComponent(id)}/start`, {});
  }

  /** Whether this server has the run: true, false on a 404, null when it can't say. */
  async knowsRun(id: string): Promise<boolean | null> {
    try {
      const response = await this.request(`/runs/${encodeURIComponent(id)}`);
      if (response.status === 404) return false;
      return response.ok ? true : null;
    } catch {
      return null;
    }
  }

  /** The run, or null if Fabro no longer has it. */
  async run(id: string): Promise<FabroRun | null> {
    const response = await this.request(`/runs/${encodeURIComponent(id)}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Fabro GET run answered ${response.status}`);
    return (await response.json()) as FabroRun;
  }

  async questions(id: string): Promise<FabroQuestion[]> {
    const response = await this.request(`/runs/${encodeURIComponent(id)}/questions?page[limit]=100`);
    if (!response.ok) throw new Error(`Fabro GET questions answered ${response.status}`);
    return ((await response.json()) as { data: FabroQuestion[] }).data;
  }

  /** Sends an answer; returns Fabro's status (204 accepted, 400 bad answer, 409 already answered). */
  async answer(id: string, questionId: string, answer: FabroAnswer): Promise<number> {
    const response = await this.request(`/runs/${encodeURIComponent(id)}/questions/${encodeURIComponent(questionId)}/answer`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(answer),
    });
    return response.status;
  }

  /** What the run changed, from Fabro's record; it outlasts the run's sandbox. */
  async runFiles(id: string): Promise<RunFiles> {
    const response = await this.request(`/runs/${encodeURIComponent(id)}/files`);
    if (!response.ok) throw new Error(`Fabro GET files answered ${response.status}`);
    return (await response.json()) as RunFiles;
  }

  async artifacts(id: string): Promise<ArtifactEntry[]> {
    const response = await this.request(`/runs/${encodeURIComponent(id)}/artifacts`);
    if (!response.ok) throw new Error(`Fabro GET artifacts answered ${response.status}`);
    return ((await response.json()) as { data: ArtifactEntry[] }).data;
  }

  async artifact(id: string, entry: ArtifactEntry): Promise<string> {
    const query = new URLSearchParams({ filename: entry.relative_path, retry: String(entry.retry) });
    const response = await this.request(`/runs/${encodeURIComponent(id)}/stages/${encodeURIComponent(entry.stage_id)}/artifacts/download?${query}`);
    if (!response.ok) throw new Error(`Fabro artifact download answered ${response.status}`);
    return response.text();
  }

  /** The run's page in Fabro's web UI, which only Nate can open. */
  runLink(id: string): string {
    return `${this.linkBase}/runs/${id}`;
  }
}
