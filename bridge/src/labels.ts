import { stateOf } from "./issue";
import { post } from "./comments";
import type { GitHub } from "./github";

type LabelSpec = { name: string; description: string; color: string };

const range = (prefix: string, values: (string | number)[], describe: (v: string | number) => string, color: string) =>
  values.map((v) => ({ name: `${prefix}${v}`, description: describe(v), color }));

/** Conor Luddy's issue labels; descriptions name roles, not people. */
export const ISSUE_LABELS: LabelSpec[] = [
  { name: "type:bug", description: "Behaviour that contradicts what the site should do", color: "d73a4a" },
  { name: "type:feature", description: "Something new the site should do", color: "0e8a16" },
  { name: "type:refactor", description: "Restructuring with no change in behaviour", color: "c5def5" },
  { name: "type:chore", description: "Upkeep: dependencies, tooling, housekeeping", color: "ededed" },
  { name: "type:spike", description: "A time-boxed investigation", color: "fbca04" },
  ...range("clarity:", [1, 2, 3, 4, 5], (v) => `How clear the request is: ${v} of 5; agents build at 4 or more`, "bfdadc"),
  ...range("risk:", [1, 2, 3, 4, 5], (v) => `How risky the change is: ${v} of 5`, "f9d0c4"),
  ...range("blast:", [1, 2, 3, 4, 5], (v) => `How much of the site a mistake could affect: ${v} of 5`, "fef2c0"),
  ...range("size:", ["XS", "S", "M", "L", "XL"], (v) => `Expected size of the work: ${v}`, "d4c5f9"),
  ...range("P", [1, 2, 3, 4, 5], (v) => `Priority ${v}, where 1 is most urgent`, "e99695"),
  { name: "needs-design", description: "Needs screens sketched before it is built", color: "5319e7" },
  { name: "ai-shippable", description: "Clear and low-risk enough for an agent to build unattended", color: "1d76db" },
];

export const STATES = ["triage", "needs-info", "spec-review", "needs-design", "building", "awaiting-merge", "preview-ready", "merged", "deployed", "parked"] as const;
export type State = (typeof STATES)[number];

const STATE_DESCRIPTIONS: Record<State, string> = {
  triage: "The agent is sorting out what this issue is",
  "needs-info": "Waiting for an answer from the person who asked",
  "spec-review": "Clear enough to write up; the write-up awaits the owner's review",
  "needs-design": "Screens are being sketched or picked",
  building: "An agent is building the change",
  "awaiting-merge": "The change has a pull request; its preview is on the way",
  "preview-ready": "The pull request's preview is up for checking before the merge",
  merged: "The change is merged and not yet confirmed live",
  deployed: "The change is confirmed live on the site",
  parked: "Set aside for now",
};

export const STATE_LABELS: LabelSpec[] = STATES.map((s) => ({ name: `state:${s}`, description: STATE_DESCRIPTIONS[s], color: "000000" }));

export function isState(name: string): name is State {
  return (STATES as readonly string[]).includes(name);
}

/** Creates the labels the repository lacks, after reading every page of its labels. */
export async function ensureLabels(github: GitHub): Promise<string[]> {
  const existing = new Set((await github.labels()).map((l) => l.name.toLowerCase()));
  const missing = [...ISSUE_LABELS, ...STATE_LABELS].filter((l) => !existing.has(l.name.toLowerCase()));
  for (const label of missing) await github.createLabel(label);
  return missing.map((l) => l.name);
}

/** Who asks for a move: a run's result, or the owner's gate G2. */
export type Mover = "run" | "g2" | "pick" | "delivery";

/**
 * The moves a run's result may make. The step through the owner's gate G4 comes with the
 * change that builds it. Removing a failed start's state:triage isn't a move.
 */
const ALLOWED: Record<string, State[]> = {
  "": ["triage"],
  triage: ["needs-info", "spec-review", "parked"],
  "needs-info": ["needs-info", "spec-review"],
  // a spec run that finds the issue isn't ready to write up sends it back for a question
  "spec-review": ["needs-info"],
};

/** The moves only G2 makes, never a run's result: a confirmed proposal is built, or waits for its design. */
const G2_MOVES: Record<string, State[]> = {
  "spec-review": ["building", "needs-design"],
};

/** The move only a pick makes, never a run's result: a confirmed proposal with its design picked is built. */
const PICK_MOVES: Record<string, State[]> = {
  "needs-design": ["building"],
};

/** The moves only the bridge's own sight of the pull request and the site's deploys makes (see change-delivery). */
const DELIVERY_MOVES: Record<string, State[]> = {
  building: ["awaiting-merge"],
  "awaiting-merge": ["preview-ready", "merged"],
  "preview-ready": ["merged"],
  merged: ["deployed"],
};

const MOVES: Record<Mover, Record<string, State[]>> = { run: ALLOWED, g2: G2_MOVES, pick: PICK_MOVES, delivery: DELIVERY_MOVES };

/** Told of every move the bridge makes, so the board follows the labels (see issue-board); its failures are its own. */
let onMoved: ((issue: number, state: State) => Promise<void>) | null = null;
export function setOnMoved(listener: ((issue: number, state: State) => Promise<void>) | null): void {
  onMoved = listener;
}

export function moveAllowed(from: string | null, to: State, by: Mover = "run"): boolean {
  return (MOVES[by][from ?? ""] ?? []).includes(to);
}

/**
 * Moves an issue to a state, reading its current state from GitHub first. A move that isn't
 * allowed changes nothing; a run's is reported on the issue in plain words, while G2's and a
 * pick's callers reply themselves. Returns whether it moved.
 */
export async function moveState(github: GitHub, issue: number, to: State, by: Mover = "run"): Promise<boolean> {
  const from = stateOf((await github.issue(issue)).labels);
  if (!moveAllowed(from, to, by)) {
    if (by === "run") await post(github, issue, "The agent suggested a next step that needs Nate, so it wasn't taken. Nate will look at it.");
    return false;
  }
  if (from === to) return true;
  await github.addLabels(issue, [`state:${to}`]);
  if (from) await github.removeLabel(issue, `state:${from}`);
  await onMoved?.(issue, to).catch(() => {});
  return true;
}
