import { TARGET_REPO } from "./config";
import { type FabroApi, type RunInputs, RunStartError } from "./fabro-api";
import type { GitHub } from "./github";
import type { Workflow } from "./store";

/** Where a repository keeps its Fabro workflows, one folder each. */
export const WORKFLOWS_DIR = ".fabro/workflows";

/** A workflow version's contents: the graph to start from, and every file keyed from the repository root. */
export type WorkflowPackage = { entrypoint: string; files: Record<string, string> };

/**
 * Packages a workflow folder the way `fabro run` does: the entrypoint is the graph its
 * `workflow.toml` names (`workflow.fabro` by default), beside that file. A graph that names a
 * child workflow is refused, since registering children first is something only the CLI does.
 */
export function packageWorkflow(dir: string, files: Record<string, string>): WorkflowPackage {
  const config = files[`${dir}/workflow.toml`];
  let graph = "workflow.fabro";
  if (config !== undefined) {
    let parsed: { workflow?: { graph?: unknown } };
    try {
      parsed = Bun.TOML.parse(config) as typeof parsed;
    } catch (error) {
      throw new RunStartError(`${dir}/workflow.toml isn't valid TOML: ${error instanceof Error ? error.message : error}`);
    }
    if (typeof parsed.workflow?.graph === "string") graph = parsed.workflow.graph.replace(/^\.\//, "");
  }
  const entrypoint = `${dir}/${graph}`;
  if (files[entrypoint] === undefined) throw new RunStartError(`${dir} has no graph ${graph}`);
  const children = Object.entries(files).filter(([path, text]) => path.endsWith(".fabro") && /child_workflow\s*=/.test(text));
  if (children.length) {
    throw new RunStartError(`${dir} uses child workflows (${children.map(([path]) => path).join(", ")}), which the bridge doesn't start`);
  }
  return { entrypoint, files };
}

/** Starts runs the way `fabro run` does, over Fabro's API: read, register, create, then start. */
export class RunStarter {
  constructor(
    private readonly deps: {
      github: GitHub;
      fabro: FabroApi;
      /** A branch to take workflows from, for testing only; empty means the default branch. */
      workflowRef?: string;
    },
  ) {}

  /**
   * Reads and registers the workflow at the head of the test branch, when one is set, or else of
   * the default branch; returns its version ID and that branch and commit, which runs target.
   */
  async register(workflow: Workflow | string): Promise<{ versionId: string; target: { branch: string; sha: string } }> {
    const { github, fabro, workflowRef } = this.deps;
    const dir = `${WORKFLOWS_DIR}/${workflow}`;
    let target: { branch: string; sha: string };
    let files: Record<string, string> | null;
    try {
      // A test branch is tested whole: its workflows run against its own code.
      target = workflowRef ? await github.branchHead(workflowRef) : await github.defaultBranchHead();
      files = await github.folder(dir, target.sha);
    } catch (error) {
      throw new RunStartError(`couldn't read ${dir} from GitHub: ${error instanceof Error ? error.message : error}`);
    }
    if (!files || !Object.keys(files).length) {
      throw new RunStartError(`${TARGET_REPO} has no ${dir}${workflowRef ? ` at ${workflowRef}` : ""}`);
    }
    const pkg = packageWorkflow(dir, files);
    return { versionId: await fabro.registerWorkflow(pkg.entrypoint, pkg.files), target };
  }

  /**
   * Registers the workflow and creates its run, left submitted; returns the run's ID and the commit
   * it targets. The target is the workflow's own branch unless one is given, as a build run's is:
   * its change's draft branch, whichever branch the workflow was read from.
   */
  async create(
    workflow: Workflow | string,
    inputs: RunInputs | Record<string, string>,
    labels: Record<string, string>,
    targetOverride?: { branch: string; sha: string },
  ): Promise<{ runId: string; target: { branch: string; sha: string } }> {
    const registered = await this.register(workflow);
    const versionId = registered.versionId;
    const target = targetOverride ?? registered.target;
    const runId = await this.deps.fabro.createRun({
      workflow_version_id: versionId,
      target: { kind: "git", repo: TARGET_REPO, branch: target.branch, sha: target.sha },
      environment_id: "daytona",
      args: { inputs: Object.fromEntries(Object.entries(inputs).map(([key, value]) => [key, String(value)])), labels },
    });
    return { runId, target };
  }

  start(runId: string): Promise<void> {
    return this.deps.fabro.startRun(runId);
  }
}
