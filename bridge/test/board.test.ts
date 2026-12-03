import { afterEach, describe, expect, test } from "bun:test";
import { Board, checkBoard } from "../src/board";
import { GitHub } from "../src/github";
import { moveState, setOnMoved, STATES } from "../src/labels";
import { harness } from "./kit/harness";
import { SAM, NATE } from "./kit/payloads";

let h: ReturnType<typeof harness> | undefined;
afterEach(() => {
  setOnMoved(null);
  h?.stop();
});

/**
 * natea's project 6 with its State field, behind a fake GraphQL endpoint that records each
 * issue's State. `failSet` makes setting a value fail, as GitHub refusing would.
 */
function board(opts: { failSet?: boolean; options?: readonly string[] } = {}) {
  h = harness();
  const states = new Map<string, string>(); // item ID -> option name
  const items = new Map<string, string>(); // content (issue node) -> item ID
  const options = (opts.options ?? STATES).map((name, i) => ({ id: `opt-${i}`, name }));
  h.github.route("GET /repos/natea/newenglandmusic/issues/(\\d+)", (_c, m) => {
    const issue = h!.github.issues.get(Number(m[1]));
    return issue ? { ...issue, node_id: `I_${m[1]}` } : new Response("{}", { status: 404 });
  });
  h.github.route("POST /graphql", (c) => {
    const { query, variables } = c.body as { query: string; variables: Record<string, string> };
    if (query.includes("projectV2(number")) {
      return { data: { user: { projectV2: { id: "PVT_6", field: { id: "FIELD_STATE", options } } } } };
    }
    if (query.includes("addProjectV2ItemById")) {
      const id = items.get(variables.content) ?? `ITEM_${variables.content}`;
      items.set(variables.content, id);
      return { data: { addProjectV2ItemById: { item: { id } } } };
    }
    if (query.includes("updateProjectV2ItemFieldValue")) {
      if (opts.failSet) return { errors: [{ message: "Resource not accessible by integration" }] };
      states.set(variables.item, options.find((o) => o.id === variables.option)!.name);
      return { data: { updateProjectV2ItemFieldValue: { projectV2Item: { id: variables.item } } } };
    }
    return new Response("{}", { status: 400 });
  });
  const projects = new GitHub("board-token", h.github.url);
  const b = new Board({ github: h.gh, projects, owner: "natea", project: 6, log: (m) => h!.logs.push(m) });
  setOnMoved((issue, state) => b.sync(issue, state));
  const stateOf = (issue: number) => states.get(`ITEM_I_${issue}`);
  return { b, stateOf };
}

describe("issue-board: The board follows the state labels", () => {
  test("A move shows on the board", async () => {
    const { stateOf } = board();
    h!.github.addIssue(26, NATE, { labels: ["state:spec-review"] });
    expect(await moveState(h!.gh, 26, "needs-design", "g2")).toBe(true);
    expect(stateOf(26)).toBe("needs-design");
  });

  test("The project is reached with the board's own token", async () => {
    board();
    h!.github.addIssue(26, NATE, { labels: ["state:spec-review"] });
    await moveState(h!.gh, 26, "needs-design", "g2");
    const calls = h!.github.calls;
    expect(calls.filter((c) => c.path === "/graphql").map((c) => c.headers.get("authorization"))).toEqual(Array(3).fill("Bearer board-token"));
    expect(calls.filter((c) => c.path !== "/graphql").every((c) => c.headers.get("authorization") !== "Bearer board-token")).toBe(true);
  });

  test("A new issue joins the board", async () => {
    const { stateOf } = board();
    h!.github.addIssue(47, SAM);
    expect(await moveState(h!.gh, 47, "triage")).toBe(true);
    expect(stateOf(47)).toBe("triage");
  });

  test("The project refuses", async () => {
    const { stateOf } = board({ failSet: true });
    h!.github.addIssue(26, NATE, { labels: ["state:spec-review"] });
    expect(await moveState(h!.gh, 26, "needs-design", "g2")).toBe(true);
    expect(h!.github.labelsOf(26)).toContain("state:needs-design");
    expect(stateOf(26)).toBeUndefined();
    expect(h!.logs).toContainEqual(expect.stringContaining("the board's State for issue 26 wasn't set"));
  });
});

describe("issue-board: Catch-up corrects the board", () => {
  test("A label changed by hand", async () => {
    const { b, stateOf } = board();
    h!.github.addIssue(30, NATE, { labels: ["state:parked"] });
    await b.catchUp();
    expect(stateOf(30)).toBe("parked");
  });

  test("A card moved by hand", async () => {
    const { b, stateOf } = board();
    h!.github.addIssue(30, NATE, { labels: ["state:parked"] });
    await b.catchUp();
    // someone drags the card; the label is unchanged, so the next catch-up puts it back
    await b.sync(30, "merged");
    expect(stateOf(30)).toBe("merged");
    await b.catchUp();
    expect(stateOf(30)).toBe("parked");
  });
});

describe("issue-board: No project, no board", () => {
  test("Not set up", async () => {
    h = harness();
    h.github.addIssue(26, NATE, { labels: ["state:spec-review"] });
    expect(await moveState(h.gh, 26, "needs-design", "g2")).toBe(true);
    expect(h.github.calls.filter((c) => c.path === "/graphql")).toEqual([]);
  });
});

describe("issue-board: The board is checked before it is used", () => {
  function project(opts: { options?: readonly string[]; linked?: boolean; byState?: boolean }) {
    h = harness();
    const mutations: string[] = [];
    h.github.route("POST /graphql", (c) => {
      const { query } = c.body as { query: string };
      if (query.includes("mutation")) {
        mutations.push(query);
        return { data: { linkProjectV2ToRepository: { repository: { id: "R_1" } } } };
      }
      return {
        data: {
          user: {
            projectV2: {
              id: "PVT_6",
              repositories: { nodes: opts.linked === false ? [] : [{ nameWithOwner: "natea/newenglandmusic" }] },
              field: { options: (opts.options ?? STATES).map((name) => ({ name })) },
              views: { nodes: [{ name: "View 1", layout: "BOARD_LAYOUT", verticalGroupByFields: { nodes: [{ name: opts.byState === false ? "Status" : "State" }] } }] },
            },
          },
          repository: { id: "R_1" },
        },
      };
    });
    return { mutations };
  }

  test("Nate's project", async () => {
    const { mutations } = project({});
    expect(await checkBoard(h!.gh, "natea", 6, "natea/newenglandmusic", STATES)).toEqual(["project 6 is ready"]);
    expect(mutations).toEqual([]);
  });

  test("A missing option", async () => {
    const { mutations } = project({ options: STATES.filter((s) => s !== "deployed") });
    const findings = await checkBoard(h!.gh, "natea", 6, "natea/newenglandmusic", STATES);
    expect(findings).toEqual(['the "State" field has no option "deployed"; add it after "merged" in the project\'s settings']);
    expect(mutations).toEqual([]);
  });

  test("Columns out of order", async () => {
    const swapped = [...STATES];
    const a = swapped.indexOf("awaiting-merge");
    [swapped[a], swapped[a + 1]] = [swapped[a + 1], swapped[a]];
    const { mutations } = project({ options: swapped });
    const findings = await checkBoard(h!.gh, "natea", 6, "natea/newenglandmusic", STATES);
    expect(findings).toEqual([expect.stringContaining("out of the loop's order")]);
    expect(findings[0]).toContain("building, awaiting-merge, preview-ready, merged");
    expect(mutations).toEqual([]);
  });

  test("Not linked, and columns by Status", async () => {
    const { mutations } = project({ linked: false, byState: false });
    const findings = await checkBoard(h!.gh, "natea", 6, "natea/newenglandmusic", STATES);
    expect(findings[0]).toBe("linked project 6 to natea/newenglandmusic");
    expect(findings[1]).toContain('Column by: State');
    expect(mutations).toHaveLength(1);
  });
});
