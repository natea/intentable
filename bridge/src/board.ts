import type { GitHub } from "./github";
import { stateOf } from "./issue";

/** The single-select field whose options are the states, one board column each (see issue-board). */
export const STATE_FIELD = "State";

type Field = { projectId: string; fieldId: string; options: Map<string, string> };

/**
 * Keeps each issue's State on the owner's GitHub Project equal to its state label. The labels
 * are the truth; the board only shows them, so every failure here is logged and swallowed.
 */
export class Board {
  private field: Field | null = null;

  constructor(
    private readonly deps: {
      github: GitHub;
      /** The client for the project itself, made from the board's own token. */
      projects: GitHub;
      owner: string;
      project: number;
      log?: (message: string) => void;
    },
  ) {}

  /** The project's ID and its State field's options, read once. */
  private async load(): Promise<Field> {
    if (this.field) return this.field;
    const data = await this.deps.projects.graphql<{
      user: { projectV2: { id: string; field: { id: string; options: { id: string; name: string }[] } | null } | null };
    }>(
      `query($owner: String!, $number: Int!, $field: String!) {
        user(login: $owner) { projectV2(number: $number) { id
          field(name: $field) { ... on ProjectV2SingleSelectField { id options { id name } } } } }
      }`,
      { owner: this.deps.owner, number: this.deps.project, field: STATE_FIELD },
    );
    const project = data.user?.projectV2;
    if (!project) throw new Error(`${this.deps.owner} has no project ${this.deps.project}`);
    if (!project.field?.id) throw new Error(`project ${this.deps.project} has no single-select field "${STATE_FIELD}"`);
    this.field = { projectId: project.id, fieldId: project.field.id, options: new Map(project.field.options.map((o) => [o.name, o.id])) };
    return this.field;
  }

  /** Puts the issue on the board if it isn't there, and sets its State. Never throws. */
  async sync(issue: number, state: string): Promise<void> {
    try {
      const field = await this.load();
      const option = field.options.get(state);
      if (!option) throw new Error(`the State field has no option "${state}"`);
      const contentId = await this.deps.github.issueNodeId(issue);
      const added = await this.deps.projects.graphql<{ addProjectV2ItemById: { item: { id: string } } }>(
        `mutation($project: ID!, $content: ID!) { addProjectV2ItemById(input: { projectId: $project, contentId: $content }) { item { id } } }`,
        { project: field.projectId, content: contentId },
      );
      await this.deps.projects.graphql(
        `mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
          updateProjectV2ItemFieldValue(input: { projectId: $project, itemId: $item, fieldId: $field, value: { singleSelectOptionId: $option } }) { projectV2Item { id } }
        }`,
        { project: field.projectId, item: added.addProjectV2ItemById.item.id, field: field.fieldId, option },
      );
    } catch (error) {
      this.deps.log?.(`the board's State for issue ${issue} wasn't set: ${error}`);
    }
  }

  /** Catch-up: every open issue with a state label, so hand-changed labels and moved cards are put right. */
  async catchUp(): Promise<void> {
    for (const issue of await this.deps.github.openIssues()) {
      const state = stateOf(issue.labels);
      if (!issue.pull_request && state) await this.sync(issue.number, state);
    }
  }
}

/**
 * What `deploy/spark/check-board.ts` finds on the owner's project (see issue-board): it links the
 * project to the repository if it isn't, and names any missing State option and a board view not
 * laid out by State. It never creates a project or changes the field. Returns its findings, one a
 * line, ending "project <n> is ready" when nothing else is missing.
 */
export async function checkBoard(github: GitHub, owner: string, number: number, repo: string, states: readonly string[]): Promise<string[]> {
  const data = await github.graphql<{
    user: {
      projectV2: {
        id: string;
        repositories: { nodes: { nameWithOwner: string }[] };
        field: { options: { name: string }[] } | null;
        views: { nodes: { name: string; layout: string; verticalGroupByFields: { nodes: { name?: string }[] } }[] };
      } | null;
    };
    repository: { id: string };
  }>(
    `query($owner: String!, $number: Int!, $field: String!, $repoOwner: String!, $repoName: String!) {
      user(login: $owner) { projectV2(number: $number) { id
        repositories(first: 50) { nodes { nameWithOwner } }
        field(name: $field) { ... on ProjectV2SingleSelectField { options { name } } }
        views(first: 20) { nodes { name layout verticalGroupByFields(first: 1) { nodes { ... on ProjectV2FieldCommon { name } } } } } } }
      repository(owner: $repoOwner, name: $repoName) { id }
    }`,
    { owner, number, field: STATE_FIELD, repoOwner: repo.split("/")[0], repoName: repo.split("/")[1] },
  );
  const project = data.user?.projectV2;
  if (!project) return [`${owner} has no project ${number}; make it on GitHub first, this command doesn't create one`];
  const findings: string[] = [];
  if (!project.repositories.nodes.some((r) => r.nameWithOwner.toLowerCase() === repo.toLowerCase())) {
    await github.graphql(`mutation($project: ID!, $repo: ID!) { linkProjectV2ToRepository(input: { projectId: $project, repositoryId: $repo }) { repository { id } } }`, {
      project: project.id,
      repo: data.repository.id,
    });
    findings.push(`linked project ${number} to ${repo}`);
  }
  if (!project.field) {
    findings.push(`project ${number} has no single-select field "${STATE_FIELD}"; add one with the options ${states.join(", ")}`);
  } else {
    const have = new Set(project.field.options.map((o) => o.name));
    states.forEach((state, i) => {
      if (have.has(state)) return;
      const after = i ? ` after "${states[i - 1]}"` : " first";
      findings.push(`the "${STATE_FIELD}" field has no option "${state}"; add it${after} in the project's settings`);
    });
    // the columns follow the options' order, which must be the loop's
    const order = project.field.options.map((o) => o.name).filter((name) => states.includes(name));
    const expected = states.filter((state) => have.has(state));
    if (order.join() !== expected.join()) {
      findings.push(`the "${STATE_FIELD}" field's options are out of the loop's order; drag them into this order in the project's settings: ${expected.join(", ")}`);
    }
  }
  if (!project.views.nodes.some((v) => v.layout === "BOARD_LAYOUT" && v.verticalGroupByFields.nodes[0]?.name === STATE_FIELD)) {
    findings.push(`no board view of project ${number} has its columns by "${STATE_FIELD}"; set "Column by: ${STATE_FIELD}" on a board view`);
  }
  return findings.filter((f) => !f.startsWith("linked")).length ? findings : [...findings, `project ${number} is ready`];
}
