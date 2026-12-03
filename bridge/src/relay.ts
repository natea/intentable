import type { Holder, HoldBy } from "./assignment";
import { post } from "./comments";
import type { FabroAnswer, FabroApi, FabroQuestion } from "./fabro-api";
import type { GitHub, GitHubComment } from "./github";
import type { RunRecord, Store } from "./store";

const letter = (i: number) => String.fromCharCode(65 + i);

/** A choice's label without Fabro's keyboard shortcut prefix, such as "[A] ". */
export function choiceLabel(label: string): string {
  return label.replace(/^\[[^\]]{1,3}\]\s*/, "");
}

/** Lower-cases a reply and strips surrounding spaces and punctuation. */
function normalize(reply: string): string {
  return reply.trim().toLowerCase().replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "");
}

/** The answer a reply gives to a question, in Fabro's shape, or null if it doesn't fit. */
export function answerFor(question: FabroQuestion, reply: string): FabroAnswer | null {
  const text = reply.trim();
  const plain = normalize(reply);
  switch (question.question_type) {
    case "multiple_choice": {
      const byLetter = plain.length === 1 ? question.options[plain.charCodeAt(0) - 97] : undefined;
      const choice = byLetter ?? question.options.find((o) => normalize(choiceLabel(o.label)) === plain);
      if (choice) return { kind: "selected", option_key: choice.key };
      return question.allow_freeform && text ? { kind: "text", text } : null;
    }
    case "yes_no":
    case "confirmation":
      if (plain === "yes") return { kind: "yes" };
      if (plain === "no") return { kind: "no" };
      if (/^not quite:/i.test(text)) return question.allow_freeform ? { kind: "text", text } : { kind: "no" };
      return null;
    case "freeform":
      return text ? { kind: "text", text } : null;
    default:
      return null; // multi-select isn't relayed
  }
}

/** How an answer reads in the issue. */
function describe(question: FabroQuestion, answer: FabroAnswer): string {
  if (answer.kind === "selected") {
    const option = question.options.find((o) => o.key === answer.option_key);
    return option ? choiceLabel(option.label) : answer.option_key;
  }
  if (answer.kind === "text") return answer.text;
  return answer.kind;
}

function questionComment(q: FabroQuestion): string {
  const lines = [`**The agent has a question:**`, "", q.text, ""];
  if (q.question_type === "multiple_choice") {
    q.options.forEach((o, i) => lines.push(`${letter(i)}. ${choiceLabel(o.label)}`));
    lines.push("", q.allow_freeform ? "Reply with a letter, or in your own words." : "Reply with a letter.");
  } else if (q.question_type === "freeform") {
    lines.push("Reply with your answer.");
  } else {
    lines.push('Reply "yes" or "no", or "not quite:" and what should change.');
  }
  return lines.join("\n");
}

const FIT_HINTS: Record<string, string> = {
  multiple_choice: "Your reply should be one of the letters shown, so the agent didn't get an answer yet.",
  yes_no: 'Your reply should be "yes", "no", or start with "not quite:", so the agent didn\'t get an answer yet.',
  confirmation: 'Your reply should be "yes", "no", or start with "not quite:", so the agent didn\'t get an answer yet.',
  freeform: "The reply was empty, so the agent didn't get an answer yet.",
};

/** Posts the questions runs wait on to their issues, and turns replies into answers. */
export class QuestionRelay {
  constructor(
    private readonly deps: {
      store: Store;
      github: GitHub;
      fabro: FabroApi;
      /** Gives an issue to its holder when that changes; never rejects. */
      hold?: HoldBy;
    },
  ) {}

  /** Gives the issue to its holder, unless the question is a build run's, whose issue isn't assigned. */
  private hold(issue: number, runId: string, holder: Holder): Promise<void> {
    if (this.deps.store.run(runId)?.workflow === "build") return Promise.resolve();
    return this.deps.hold?.(issue, holder) ?? Promise.resolve();
  }

  /** Posts the run's oldest unposted question, unless one is already waiting on the issue. */
  async relay(run: RunRecord): Promise<void> {
    const { store, github, fabro } = this.deps;
    if (store.openQuestion(run.issue)) return;
    for (const q of await fabro.questions(run.runId)) {
      if (q.question_type === "multi_select") {
        if (store.addQuestion({ runId: run.runId, questionId: q.id, issue: run.issue, commentId: 0 })) {
          store.markAnswered(run.runId, q.id); // not answerable through the issue
          await this.hold(run.issue, run.runId, "issue owner");
          await post(github, run.issue, "The agent has a question Nate will answer in Fabro.");
        }
        continue;
      }
      if (store.hasQuestion(run.runId, q.id)) continue;
      await this.hold(run.issue, run.runId, "submitter");
      const commentId = await post(github, run.issue, questionComment(q));
      store.addQuestion({ runId: run.runId, questionId: q.id, issue: run.issue, commentId });
      return; // one at a time, oldest first
    }
  }

  /** A reply from an intake user while a question waits on the issue. */
  async answer(issue: number, comment: GitHubComment): Promise<void> {
    const { store, github, fabro } = this.deps;
    const open = store.openQuestion(issue);
    if (!open) return;
    const question = (await fabro.questions(open.runId)).find((q) => q.id === open.questionId);
    if (!question) {
      store.markAnswered(open.runId, open.questionId);
      await this.hold(issue, open.runId, "issue owner");
      await post(github, issue, "That question no longer needs an answer.");
      return;
    }
    const answer = answerFor(question, comment.body);
    if (!answer) {
      await post(github, issue, FIT_HINTS[question.question_type] ?? "The agent couldn't use that reply.");
      return;
    }
    const status = await fabro.answer(open.runId, open.questionId, answer);
    // queued straight after markAnswered, so a poll can't give the next question's submitter the issue first
    if (status >= 200 && status < 300) {
      store.markAnswered(open.runId, open.questionId);
      await this.hold(issue, open.runId, "issue owner");
      await post(github, issue, `The agent received the answer: “${describe(question, answer)}”.`);
    } else if (status === 409) {
      store.markAnswered(open.runId, open.questionId);
      await this.hold(issue, open.runId, "issue owner");
      await post(github, issue, "That question no longer needs an answer.");
    } else {
      await this.hold(issue, open.runId, "issue owner");
      await post(github, issue, "The agent couldn't take that answer. Nate will look at it.");
    }
  }
}
