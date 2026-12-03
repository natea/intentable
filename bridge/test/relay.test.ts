import { afterEach, describe, expect, test } from "bun:test";
import type { FabroQuestion } from "../src/fabro-api";
import { hasMarker } from "../src/issue";
import { answerFor } from "../src/relay";
import { harness } from "./kit/harness";
import { SAM, payloads, ALEX, STRANGER, type User } from "./kit/payloads";

let h: ReturnType<typeof harness>;
afterEach(() => h?.stop());

// IDs and labels shaped like Fabro's: "<node>#<visit>", and "[A] " shortcut prefixes on labels.
const choice = (allowFreeform = false): FabroQuestion => ({
  id: "ask#2",
  text: "Where should the list appear?",
  question_type: "multiple_choice",
  options: [
    { key: "weekly", label: "[A] Weekly list" },
    { key: "map", label: "[B] Map view" },
  ],
  allow_freeform: allowFreeform,
});
const yesNo = (allowFreeform: boolean): FabroQuestion => ({ id: "q-2", text: "Does this look right?", question_type: "yes_no", options: [], allow_freeform: allowFreeform });
const freeText: FabroQuestion = { id: "q-3", text: "Which venue?", question_type: "freeform", options: [], allow_freeform: true };

const bodies = (n: number) => h.github.commentsOf(n).map((c) => c.body);

/** Issue 42 in needs-info, with a blocked run waiting on the given questions, already relayed. */
async function waitingOn(...questions: FabroQuestion[]) {
  h = harness();
  h.github.addIssue(42, ALEX, { labels: ["state:needs-info"] });
  h.store.addRun({ runId: "R1", issue: 42, workflow: "clarify" });
  h.fabro.setRun("R1", { kind: "blocked", blocked_reason: "human_input_required" }, { questions });
  await h.watcher.poll();
}

let nextComment = 7000;
const reply = (user: User, body: string) =>
  h.send("issue_comment", payloads.commentCreated(42, user, body, { commentId: nextComment++, labels: ["state:needs-info"] }));

describe("question-relay: Waiting questions are posted to the issue", () => {
  test("Multiple-choice question", async () => {
    await waitingOn(choice());
    expect(bodies(42)).toHaveLength(1);
    const [comment] = bodies(42);
    expect(comment).toContain("Where should the list appear?");
    expect(comment).toContain("A. Weekly list");
    expect(comment).toContain("B. Map view");
    expect(comment).not.toContain("[A]");
    expect(comment).toContain("Reply with a letter.");
    expect(hasMarker(comment)).toBe(true);
  });

  test("Question already posted", async () => {
    await waitingOn(choice());
    await h.watcher.poll();
    await h.watcher.poll();
    expect(bodies(42)).toHaveLength(1);
  });

  test("posts several questions one at a time, oldest first", async () => {
    await waitingOn(choice(), freeText);
    expect(bodies(42)).toHaveLength(1);
    await reply(ALEX, "a");
    await h.watcher.poll();
    expect(bodies(42).at(-1)).toContain("Which venue?");
  });
});

describe("question-relay: Multiple-choice answers", () => {
  test("Choice by letter", async () => {
    await waitingOn(choice());
    await reply(ALEX, "b");
    expect(h.fabro.answers).toEqual([{ runId: "R1", questionId: "ask#2", answer: { kind: "selected", option_key: "map" } }]);
  });

  test("Free text allowed", async () => {
    await waitingOn(choice(true));
    await reply(ALEX, "both, as tabs");
    expect(h.fabro.answers[0].answer).toEqual({ kind: "text", text: "both, as tabs" });
  });

  test("matches labels and letters ignoring case and punctuation", () => {
    expect(answerFor(choice(), "  B. ")).toEqual({ kind: "selected", option_key: "map" });
    expect(answerFor(choice(), "map view!")).toEqual({ kind: "selected", option_key: "map" });
    expect(answerFor(choice(), "(A)")).toEqual({ kind: "selected", option_key: "weekly" });
  });
});

describe("question-relay: Yes-or-no answers", () => {
  test("Not quite, with free text allowed", async () => {
    await waitingOn(yesNo(true));
    await reply(SAM, "not quite: the dates should be in local time");
    expect(h.fabro.answers[0].answer).toEqual({ kind: "text", text: "not quite: the dates should be in local time" });
  });

  test("Not quite, without free text", async () => {
    await waitingOn(yesNo(false));
    await reply(SAM, "not quite: wrong venue");
    expect(h.fabro.answers[0].answer).toEqual({ kind: "no" });
  });

  test("yes and no, and confirmation questions too", () => {
    expect(answerFor(yesNo(false), "Yes.")).toEqual({ kind: "yes" });
    expect(answerFor(yesNo(false), "no")).toEqual({ kind: "no" });
    expect(answerFor({ ...yesNo(false), question_type: "confirmation" }, "yes")).toEqual({ kind: "yes" });
  });
});

describe("question-relay: Free-text answers", () => {
  test("Free-text reply", async () => {
    await waitingOn(freeText);
    await reply(ALEX, "The Jazz Spot in Somerville");
    expect(h.fabro.answers[0].answer).toEqual({ kind: "text", text: "The Jazz Spot in Somerville" });
  });
});

describe("question-relay: Replies that can't be sent are reported", () => {
  test("Reply that doesn't fit", async () => {
    await waitingOn(choice());
    await reply(ALEX, "maybe");
    expect(h.fabro.answers).toEqual([]);
    expect(bodies(42).at(-1)).toContain("one of the letters shown");
    expect(h.store.openQuestion(42)).toEqual({ runId: "R1", questionId: "ask#2" });
  });

  test("Multi-select question", async () => {
    await waitingOn({ id: "q-9", text: "Pick any", question_type: "multi_select", options: [{ key: "a", label: "A" }], allow_freeform: false });
    expect(bodies(42)).toEqual([expect.stringContaining("Nate will answer in Fabro")]);
    expect(h.fabro.answers).toEqual([]);
  });

  test("Fabro rejects the answer", async () => {
    await waitingOn(choice());
    h.fabro.setAnswerStatus(409);
    await reply(ALEX, "a");
    expect(bodies(42).at(-1)).toContain("no longer needs an answer");
  });

  test("a 400 keeps the question waiting", async () => {
    await waitingOn(choice());
    h.fabro.setAnswerStatus(400);
    await reply(ALEX, "a");
    expect(bodies(42).at(-1)).toContain("couldn't take that answer");
    expect(h.store.openQuestion(42)).not.toBeNull();
  });
});

describe("question-relay: Who may answer", () => {
  test("Another intake user answers", async () => {
    await waitingOn(choice());
    await reply(SAM, "A");
    expect(h.fabro.answers[0].answer).toEqual({ kind: "selected", option_key: "weekly" });
  });

  test("Someone not on the list replies", async () => {
    await waitingOn(choice());
    await reply(STRANGER, "A");
    expect(h.fabro.answers).toEqual([]);
    expect(h.store.openQuestion(42)).not.toBeNull();
    expect(h.starts()).toEqual([]); // and no clarify run either
  });
});

describe("question-relay: The answer is recorded in the issue", () => {
  test("Answer confirmed", async () => {
    await waitingOn(choice());
    await reply(ALEX, "b");
    expect(bodies(42).at(-1)).toContain("“Map view”");
    expect(h.store.openQuestion(42)).toBeNull();
    expect(h.starts()).toEqual([]); // answering never also starts a clarify run
  });
});
