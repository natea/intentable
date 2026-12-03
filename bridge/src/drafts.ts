import { PAGES_BASE, REPO_URL } from "./config";
import type { ArtifactEntry, FabroApi, RunFile } from "./fabro-api";
import type { GitHub } from "./github";
import type { RunRecord, Store } from "./store";

/** A change name, the same set nycnoise's checker accepts. */
const CHANGE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_NAME = 60;
/** Fabro collects at most 100 files a stage. */
const MAX_FILES = 100;
const REVIEW = ".intentable/review.md";
/** GitHub's limit on a commit message is far larger; this keeps the draft's readable. */
const MAX_BODY = 60_000;

export type SpecResult =
  | { kind: "draft"; change: string; labels: string[]; message: string; reviewed: "passed" | "not-passed"; files: string[] }
  | { kind: "revision"; change: string; labels: string[]; message: string; reviewed: "passed" | "not-passed"; files: string[] }
  | { kind: "back"; labels: string[]; message: string };

/** A draft or a revision: a change, its files and its review. */
export type ProposalResult = Extract<SpecResult, { kind: "draft" | "revision" }>;

/** A spec run's result the bridge will use, or null: a draft, a revision of one, or a send-back with one question. */
export function checkSpecResult(raw: unknown): SpecResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const labels = r.labels ?? [];
  if (!Array.isArray(labels) || !labels.every((l) => typeof l === "string")) return null;
  if (typeof r.message !== "string" || !r.message.trim()) return null;
  if (r.revision !== undefined && r.revision !== true) return null;
  if (r.revision === true && r.state !== undefined && r.state !== null) return null; // a revision never sends the issue back
  if (r.state === "needs-info") {
    if (r.change !== undefined && r.change !== null) return null;
    if (labels.length !== 1 || !/^clarity:[123]$/.test(labels[0])) return null;
    return { kind: "back", labels, message: r.message };
  }
  if (r.state !== undefined && r.state !== null) return null;
  if (!labels.every((l) => l === "needs-design")) return null;
  if (typeof r.change !== "string" || r.change.length > MAX_NAME || !CHANGE_NAME.test(r.change)) return null;
  if (r.reviewed !== "passed" && r.reviewed !== "not-passed") return null;
  if (!Array.isArray(r.files) || !r.files.every((f) => typeof f === "string")) return null;
  return { kind: r.revision === true ? "revision" : "draft", change: r.change, labels, message: r.message, reviewed: r.reviewed, files: r.files };
}

/** A path inside the change folder, relative to it, or null when it isn't safe to commit. */
export function proposalPath(path: string): string | null {
  if (!path || path.startsWith("/") || path.includes("\\") || path.startsWith(".git")) return null;
  if (path.split("/").some((part) => part === ".." || part === "" || part === ".")) return null;
  return path;
}

/** An added file's text from its unified patch, or null unless the patch is exactly one whole new file. */
export function addedFileText(patch: string): string | null {
  const lines = patch.split("\n");
  const hunks = lines.flatMap((line, i) => (line.startsWith("@@") ? [i] : []));
  if (hunks.length === 0) return patch.includes("new file mode") ? "" : null;
  if (hunks.length !== 1) return null;
  const header = lines[hunks[0]].match(/^@@ -0,0 \+1(?:,(\d+))? @@/);
  if (!header) return null;
  const count = header[1] === undefined ? 1 : Number(header[1]);
  const body: string[] = [];
  let newlineAtEnd = true;
  for (const line of lines.slice(hunks[0] + 1)) {
    if (line.startsWith("+")) body.push(line.slice(1));
    else if (line.startsWith("\\")) newlineAtEnd = false;
    else if (line !== "") return null;
  }
  if (body.length !== count) return null;
  return body.join("\n") + (newlineAtEnd && body.length ? "\n" : "");
}

/** A changed file's new text, while the sandbox lives or from the stored diff after it; null if neither. */
function fileText(file: RunFile): string | null {
  if (typeof file.new_file.contents === "string") return file.new_file.contents;
  return file.unified_patch ? addedFileText(file.unified_patch) : null;
}

/** The entries one stage collected, keeping each path's highest retry. */
function stageEntries(entries: ArtifactEntry[], stageId: string): Map<string, ArtifactEntry> {
  const latest = new Map<string, ArtifactEntry>();
  for (const entry of entries) {
    if (entry.stage_id !== stageId) continue;
    const seen = latest.get(entry.relative_path);
    if (!seen || entry.retry > seen.retry) latest.set(entry.relative_path, entry);
  }
  return latest;
}

/** The options to pick from: sketches named by one letter. The name goes in the comment, so nothing else counts. */
export function sketches(files: string[]): string[] {
  return files.filter((f) => /^sketches\/[a-z]\.html$/.test(f)).sort();
}

/**
 * Agent-written text made safe for a table cell: nothing that could link, mention or break the row.
 * Whole words only, so a long sentence ends cleanly.
 */
export function safeText(text: unknown, max: number): string | null {
  if (typeof text !== "string") return null;
  const clean = text
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S*/gi, " ") // GitHub would link a bare address
    .replace(/\bwww\.\S+/gi, " ")
    .replace(/#(?=\d)/g, " ") // and an issue number
    .replace(/[\[\]()|<>@`*_"\\\r\n]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= max) return clean || null;
  return `${clean.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

export type SketchOption = { label?: string; thesis?: string; risk?: string };

/** Longest issue title in a link line; a full one still links. */
const MAX_LINK_TITLE = 120;
/** The files a person reads first, which link back to the issue. */
const LINKED_FILES = new Set(["proposal.md", "design.md", "tasks.md"]);

/** The line linking a draft's file back to its issue, with the title made safe for a Markdown link. */
export function linkLine(issue: number, title: string | null | undefined): string {
  const clean = safeText(title, MAX_LINK_TITLE);
  return `Issue: [#${issue}${clean ? ` ${clean}` : ""}](${REPO_URL}/issues/${issue})`;
}

/** The text with the line above its first heading, or at its top when it has none. */
export function withLinkLine(text: string, line: string): string {
  const lines = text.split("\n");
  const heading = lines.findIndex((l) => /^#{1,6}\s/.test(l));
  lines.splice(heading < 0 ? 0 : heading, 0, line, "");
  return lines.join("\n");
}

const MAX_LABEL = 60;
const MAX_REASON = 300;

/** Each sketch's label, thesis and risk from the run's options.json, by file; empty when it can't be read. */
export function sketchOptions(optionsJson: string | undefined): Record<string, SketchOption> {
  try {
    const options = JSON.parse(optionsJson ?? "[]") as { file?: unknown; label?: unknown; thesis?: unknown; risk?: unknown }[];
    const byFile: Record<string, SketchOption> = {};
    for (const option of options) {
      if (typeof option.file !== "string") continue;
      byFile[option.file] = {
        label: safeText(option.label, MAX_LABEL) ?? undefined,
        thesis: safeText(option.thesis, MAX_REASON) ?? undefined,
        risk: safeText(option.risk, MAX_REASON) ?? undefined,
      };
    }
    return byFile;
  } catch {
    return {};
  }
}

/** How a comment links its thumbnails: `?v=<commit>` after a revision, so no cached image is shown. */
function thumbnailUrl(sketchUrl: string, version?: string): string {
  return `${sketchUrl.replace(/\.html$/, ".png")}${version ? `?v=${version}` : ""}`;
}

/** How the question offering a choice begins. */
export const CHOICE_QUESTION = "**Which design should we use?** Reply here with ";
/** How the question confirming one sketch ends, after "Reply with <letter>". */
export const CONFIRM_QUESTION = " to use this design, or say what else to change.";

/** The question under the sketches: a choice, or after a revision that left one, a confirmation. */
export function sketchQuestion(letters: string[], revision = false): string {
  if (revision && letters.length === 1) return `Reply with ${letters[0]}${CONFIRM_QUESTION}`;
  const choices = letters.length > 1 ? `${letters.slice(0, -1).join(", ")} or ${letters.at(-1)}` : letters[0];
  return `${CHOICE_QUESTION}${choices}.`;
}

/** The sketches as a table: a link and thumbnail each, why it might suit and what could go wrong, and the question. */
function sketchTable(
  change: string,
  files: string[],
  options: Record<string, SketchOption>,
  thumbnails: boolean,
  revision?: { version: string },
): string {
  const shown = sketches(files);
  if (!shown.length) return "";
  const cells = shown.map((file) => {
    const url = `${PAGES_BASE}/changes/${change}/${file}`;
    const name = file.replace(/^sketches\//, "");
    const letter = name.replace(/\.html$/, "");
    const option = options[name] ?? {};
    const title = `${letter.toUpperCase()}: ${option.label ?? "sketch"}`;
    return {
      head: `[${title}](${url})`,
      thumb: `[<img src="${thumbnailUrl(url, revision?.version)}" width="260" alt="${title}">](${url})`,
      thesis: option.thesis ? `**Why:** ${option.thesis}` : " ",
      risk: option.risk ? `**Risk:** ${option.risk}` : " ",
      letter,
    };
  });
  const letters = cells.map((c) => c.letter);
  const row = (values: string[]) => `| ${values.join(" | ")} |`;
  return [
    sketchQuestion(letters, revision !== undefined),
    "",
    row(cells.map((c) => c.head)),
    row(cells.map(() => "---")),
    ...(thumbnails ? [row(cells.map((c) => c.thumb))] : []),
    ...(cells.some((c) => c.thesis.trim()) ? [row(cells.map((c) => c.thesis))] : []),
    ...(cells.some((c) => c.risk.trim()) ? [row(cells.map((c) => c.risk))] : []),
    "",
    "",
  ].join("\n");
}

/** What follows the run's message: any sketches to pick from, then the line with its links. */
export function draftLine(
  result: ProposalResult,
  runLink: string,
  options: Record<string, SketchOption> = {},
  thumbnails = true,
  /** For a revision: the commit, which versions its thumbnails. */
  version?: string,
): string {
  // the page opens on its overview; the fragment goes straight to this change
  const page = `${PAGES_BASE}/changes/${result.change}/#/changes/${result.change}`;
  const branch = `change/${result.change}`;
  const lines = [`Anyone can [read the proposal](${page}) on the branch [\`${branch}\`](${REPO_URL}/tree/${branch}).`];
  if (result.reviewed === "not-passed") lines.push("The reviewers didn't pass it; their open findings are in the commit.");
  lines.push(runLink);
  const revision = result.kind === "revision" && version ? { version } : undefined;
  return sketchTable(result.change, result.files, options, thumbnails, revision) + lines.join("\n");
}

/** The letters a comment offers: each one-letter sketch, in order. */
export function offeredLetters(files: string[]): string[] {
  return sketches(files).map((f) => f.slice("sketches/".length, -".html".length));
}

/** What the Spek job must have published before the comment goes out: the page and each thumbnail. */
export function draftUrls(result: ProposalResult, version?: string): string[] {
  const base = `${PAGES_BASE}/changes/${result.change}/`;
  return [base, ...sketches(result.files).map((f) => thumbnailUrl(`${base}${f}`, version))];
}

/** The tag the Spek job puts after each published sketch's doctype; a revision's page is compared without it. */
export const SPEK_POLICY =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">`;

/** Whether a published sketch serves `text`: the same, once the Spek job's policy tag is taken out. */
export function servesText(served: string, text: string): boolean {
  return served.replace(SPEK_POLICY, "") === text;
}

/** The pages a revision's comment waits for: each remaining sketch, with the text it must serve. */
export function revisionPages(change: string, texts: Record<string, string>): Record<string, string> {
  const base = `${PAGES_BASE}/changes/${change}/`;
  return Object.fromEntries(Object.entries(texts).map(([file, text]) => [`${base}${file}`, text]));
}

/** design.md with its "Sketches" section cut out, up to the next heading at its level or above. */
export function withoutSketchesSection(text: string): string {
  const found = /^(#+)\s+Sketches\s*$/m.exec(text);
  if (!found) return text;
  const level = found[1].length;
  const rest = text.slice(found.index + found[0].length);
  const after = new RegExp(`^#{1,${level}}\\s`, "m").exec(rest);
  return text.slice(0, found.index) + (after ? rest.slice(after.index) : "");
}

/** A kept round's files start with this inside the change folder (see design-feedback). */
const KEPT = /^sketches\/round-(\d+)-/;

/** Whether a path in the change folder belongs to a kept round, which a revision leaves as it is. */
export function isKept(path: string): boolean {
  return KEPT.test(path);
}

/** The files a comment offers: each one-letter sketch and the options. */
function isOffered(path: string): boolean {
  return /^sketches\/[a-z]\.html$/.test(path) || path === "sketches/options.json";
}

/** A comment a revision answers, as the round's feedback file names it. */
export type AnsweredComment = { author: string; link: string; body: string };

/** The round's feedback file: the comments that ended it, each quoted. */
export function roundFeedback(round: number, targetSha: string, answered: AnsweredComment[]): string {
  const sections = answered.map((c) => {
    const quoted = c.body.replace(/\r\n/g, "\n").trimEnd().split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
    return `## [${c.author}'s comment](${c.link})\n\n${quoted}\n`;
  });
  return [
    `# Round ${round}`,
    "",
    `The sketches the draft offered at ${targetSha}, as they were. A revision replaced them in answer to:`,
    "",
    ...sections,
  ].join("\n");
}

/** The thumbnails of a kept round, which its edited comment shows. */
export function roundUrls(change: string, round: { n: number; letters: string[] }): string[] {
  return round.letters.map((l) => `${PAGES_BASE}/changes/${change}/sketches/round-${round.n}-${l}.png`);
}

/** The line that replaces a kept round's question. */
export function roundLine(round: number, revisionUrl: string): string {
  return `**Round ${round}, no longer open:** a revision replaced these sketches. They are kept as they were, and the revision is in [a later comment](${revisionUrl}).`;
}

/**
 * The comment that offered a round, pointed at its kept sketches: each link and thumbnail of a
 * one-letter sketch goes to `round-<n>-`, without `?v=`, and the question becomes the round line,
 * which goes above the table when the comment has no question this bridge writes.
 */
export function roundComment(body: string, change: string, round: number, revisionUrl: string): string {
  const base = `${PAGES_BASE}/changes/${change}/sketches/`.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  const relinked = body.replace(new RegExp(`${base}([a-z])\\.(html|png)(\\?v=[0-9A-Za-z]+)?`, "g"), (_m, letter: string, ext: string) =>
    `${PAGES_BASE}/changes/${change}/sketches/round-${round}-${letter}.${ext}`);
  const line = roundLine(round, revisionUrl);
  const lines = relinked.split("\n");
  const question = lines.findIndex((l) => l.startsWith(CHOICE_QUESTION) || /^Reply with [a-z]\b/.test(l) && l.endsWith(CONFIRM_QUESTION));
  if (question >= 0) {
    lines[question] = line;
    return lines.join("\n");
  }
  if (relinked.includes(line)) return relinked;
  const table = lines.findIndex((l) => l.startsWith("| "));
  lines.splice(table < 0 ? 0 : table, 0, line, "");
  return lines.join("\n");
}

export type PublishOutcome = { ok: true; branch: string; options: Record<string, SketchOption> } | { ok: false; reason: string };

/** Why a revision wasn't committed, as the issue is told it. */
export type RevisionRefusal = "unusable" | "moved-file" | "branch-moved" | "confirmed";

export type RevisionOutcome =
  | {
      ok: true;
      head: string;
      options: Record<string, SketchOption>;
      sketchTexts: Record<string, string>;
      /** The round the commit kept, if the revision changed the sketches. */
      round: { n: number; letters: string[] } | null;
    }
  | { ok: false; refusal: RevisionRefusal; reason: string };

/** Turns a succeeded spec run's artifacts and file record into its draft branch on the fork. */
export class DraftPublisher {
  constructor(private readonly deps: { github: GitHub; fabro: FabroApi; store: Store }) {}

  /**
   * Checks the draft and creates `change/<name>` from the commit the run read. Every refusal and
   * every failure before the branch exists comes back as `ok: false`, with nothing written.
   */
  async publish(record: RunRecord, resultEntry: ArtifactEntry, result: Extract<SpecResult, { kind: "draft" }>): Promise<PublishOutcome> {
    const { github, fabro, store } = this.deps;
    if (!record.targetSha) return { ok: false, reason: "no target commit recorded for the run" };
    try {
      const stage = stageEntries(await fabro.artifacts(record.runId), resultEntry.stage_id);
      const review = stage.get(REVIEW);
      if (!review) return { ok: false, reason: "the review summary is missing" };
      const changed = await fabro.runFiles(record.runId);
      if (changed.meta.truncated) return { ok: false, reason: "Fabro's record of the run's files is truncated" };
      // only the change's own folder leaves the run; a stray edit elsewhere is never committed
      const folder = `openspec/changes/${result.change}/`;
      const proposal = new Map<string, string>();
      for (const file of changed.data) {
        const name = file.new_file.name;
        if (!name.startsWith(folder)) continue;
        const path = proposalPath(name.slice(folder.length));
        if (!path) return { ok: false, reason: `unsafe proposal path ${name}` };
        if (file.change_kind !== "added" || file.binary || file.sensitive || file.truncated) {
          return { ok: false, reason: `${name} isn't a whole new text file` };
        }
        const text = fileText(file);
        if (text === null) return { ok: false, reason: `no text for ${name}` };
        proposal.set(path, text);
      }
      if (!proposal.size || proposal.size > MAX_FILES) return { ok: false, reason: `${proposal.size} proposal files` };
      const listed = [...result.files].sort();
      if (listed.join("\n") !== [...proposal.keys()].sort().join("\n")) {
        return { ok: false, reason: "the proposal files differ from the result's list" };
      }
      const line = linkLine(record.issue, (await github.issue(record.issue)).title);
      const files: Record<string, string> = {};
      for (const [path, text] of proposal) files[`${folder}${path}`] = LINKED_FILES.has(path) ? withLinkLine(text, line) : text;
      const summary = (await fabro.artifact(record.runId, review)).slice(0, MAX_BODY);
      const message = `Draft proposal ${result.change}\n\n${summary.trimEnd()}\n\nIssue #${record.issue}, Fabro run ${record.runId}.\n`;
      const branch = `change/${result.change}`;
      const created = await github.createBranchWithFiles({
        branch,
        baseSha: record.targetSha,
        files,
        message,
        mustBeAbsent: `openspec/changes/${result.change}`,
      });
      if (created === "exists") return { ok: false, reason: `${branch} or its change folder already exists` };
      store.setChange(record.runId, result.change);
      store.setDraftState({ change: result.change, issue: record.issue, labels: result.labels, offered: offeredLetters(result.files) });
      return { ok: true, branch, options: sketchOptions(proposal.get("sketches/options.json")) };
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  /**
   * Commits a revision run's changes to its change folder as one commit on top of the commit the
   * run read, and fast-forwards the draft branch to it. Nothing is written when the record can't be
   * trusted, a file was moved, the branch moved, or, after G2, anything but the sketches changed.
   */
  async publishRevision(
    record: RunRecord,
    result: Extract<SpecResult, { kind: "revision" }>,
    opts: { confirmed: boolean; feedbackLinks: string[]; answered?: AnsweredComment[] },
  ): Promise<RevisionOutcome> {
    const { github, fabro, store } = this.deps;
    const refuse = (refusal: RevisionRefusal, reason: string): RevisionOutcome => ({ ok: false, refusal, reason });
    if (!record.targetSha) return refuse("unusable", "no target commit recorded for the run");
    try {
      const changed = await fabro.runFiles(record.runId);
      if (changed.meta.truncated) return refuse("unusable", "Fabro's record of the run's files is truncated");
      const folder = `openspec/changes/${result.change}/`;
      const set = new Map<string, string>();
      const removed = new Set<string>();
      for (const file of changed.data) {
        // a removed file's path is in old_file; its new_file name is empty
        const name = file.change_kind === "deleted" ? (file.old_file?.name ?? "") : file.new_file.name;
        if (!name.startsWith(folder)) continue;
        const path = proposalPath(name.slice(folder.length));
        if (!path) return refuse("unusable", `unsafe proposal path ${name}`);
        if (file.change_kind === "renamed") return refuse("moved-file", `${name} was moved`);
        // a kept round stays as it was, whatever the run did to it
        if (isKept(path)) continue;
        if (file.binary || file.sensitive || file.truncated) return refuse("unusable", `${name} isn't a whole text file`);
        if (file.change_kind === "deleted") {
          removed.add(path);
          continue;
        }
        if (file.change_kind !== "added" && file.change_kind !== "modified") return refuse("unusable", `${name} is ${file.change_kind}`);
        // a changed file's patch can't be rebuilt without its base, so it needs its contents
        const text = file.change_kind === "modified" ? (file.new_file.contents ?? null) : fileText(file);
        if (text === null) return refuse("unusable", `no text for ${name}`);
        set.set(path, text);
      }
      if (!set.size && !removed.size) return refuse("unusable", "the revision changed nothing in the change's folder");
      const before = await github.folder(folder.slice(0, -1), record.targetSha);
      if (!before) return refuse("unusable", `${folder} is missing at the run's commit`);
      const after = new Set([...Object.keys(before).map((p) => p.slice(folder.length)), ...set.keys()]);
      for (const path of removed) after.delete(path);
      const unkept = (paths: Iterable<string>) => [...paths].filter((p) => !isKept(p)).sort().join("\n");
      if (unkept(result.files) !== unkept(after)) {
        return refuse("unusable", "the proposal files differ from the result's list");
      }
      if (opts.confirmed) {
        for (const path of [...set.keys(), ...removed]) {
          if (path.startsWith("sketches/")) continue;
          const old = before[`${folder}${path}`] ?? "";
          if (path === "design.md" && withoutSketchesSection(old) === withoutSketchesSection(set.get(path) ?? "")) continue;
          return refuse("confirmed", `${path} changed after G2`);
        }
      }
      const head = await github.branchCommit(`change/${result.change}`);
      if (!head || head.sha !== record.targetSha) return refuse("branch-moved", "the draft branch moved while the run went");
      const line = linkLine(record.issue, (await github.issue(record.issue)).title);
      const files: Record<string, string> = {};
      for (const [path, text] of set) {
        files[`${folder}${path}`] = LINKED_FILES.has(path) && !text.includes(`Issue: [#${record.issue}`) ? withLinkLine(text, line) : text;
      }
      // the round the comment offered, kept before the revision replaces it (see design-feedback)
      const old = (path: string) => before[`${folder}${path}`];
      let round: { n: number; letters: string[] } | null = null;
      if ([...set.keys()].some((p) => isOffered(p) && old(p) !== undefined) || [...removed].some(isOffered)) {
        const kept = Object.keys(before).map((p) => KEPT.exec(p.slice(folder.length))?.[1]).filter((n): n is string => n !== undefined);
        const n = Math.max(0, ...kept.map(Number)) + 1;
        const offered = sketches(Object.keys(before).map((p) => p.slice(folder.length)));
        round = { n, letters: offeredLetters(offered) };
        for (const file of offered) files[`${folder}sketches/round-${n}-${file.slice("sketches/".length)}`] = old(file)!;
        if (old("sketches/options.json") !== undefined) files[`${folder}sketches/round-${n}-options.json`] = old("sketches/options.json")!;
        files[`${folder}sketches/round-${n}-feedback.md`] = roundFeedback(n, record.targetSha, opts.answered ?? []);
      }
      const message = `Revise proposal ${result.change}\n\nIssue #${record.issue}, Fabro run ${record.runId}, answering:\n${opts.feedbackLinks.map((l) => `- ${l}`).join("\n")}\n`;
      const sha = await github.commitTree({ parent: record.targetSha, files, removed: [...removed].map((p) => `${folder}${p}`), message });
      if ((await github.fastForward(`change/${result.change}`, sha)) !== "moved") return refuse("branch-moved", "the fast-forward was refused");
      store.setDraftState({ change: result.change, issue: record.issue, head: sha, labels: result.labels, offered: offeredLetters(result.files) });
      const optionsText = set.get("sketches/options.json") ?? before[`${folder}sketches/options.json`];
      const sketchTexts: Record<string, string> = {};
      for (const file of sketches(result.files)) {
        const text = set.get(file) ?? before[`${folder}${file}`];
        if (text !== undefined) sketchTexts[file] = text;
      }
      return { ok: true, head: sha, options: sketchOptions(optionsText), sketchTexts, round };
    } catch (error) {
      return refuse("unusable", error instanceof Error ? error.message : String(error));
    }
  }
}
