import { createHmac } from "node:crypto";

export const TEST_SECRET = "test-webhook-secret";

/** GitHub's X-Hub-Signature-256 value for a body. */
export function sign(body: string, secret = TEST_SECRET): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

export type User = { login: string; id: number };
export const ALEX: User = { login: "alex", id: 1001 };
export const SAM: User = { login: "mark-g", id: 1002 };
export const NATE: User = { login: "natea", id: 1003 };
export const STRANGER: User = { login: "drive-by", id: 2001 };

const repository = (fullName = "natea/newenglandmusic") => ({
  full_name: fullName,
  name: fullName.split("/")[1],
  owner: { login: fullName.split("/")[0] },
});

export function issue(number: number, user: User, extra: Record<string, unknown> = {}) {
  return {
    number,
    title: `Issue ${number}`,
    body: `Body of issue ${number}`,
    user,
    labels: [] as { name: string }[],
    state: "open" as "open" | "closed",
    ...extra,
  };
}

/** Shapes of GitHub's webhook payloads, trimmed to the fields the bridge reads. */
export const payloads = {
  issueOpened: (number: number, user: User, opts: { repo?: string; action?: string } = {}) => ({
    action: opts.action ?? "opened",
    issue: issue(number, user),
    repository: repository(opts.repo),
    sender: user,
  }),
  commentCreated: (
    number: number,
    user: User,
    body: string,
    opts: { commentId?: number; action?: string; labels?: string[]; pullRequest?: boolean; issueUser?: User; closed?: boolean } = {},
  ) => ({
    action: opts.action ?? "created",
    issue: issue(number, opts.issueUser ?? ALEX, {
      labels: (opts.labels ?? []).map((name) => ({ name })),
      state: opts.closed ? "closed" : "open",
      ...(opts.pullRequest ? { pull_request: { url: "https://api.github.com/x" } } : {}),
    }),
    comment: { id: opts.commentId ?? 5000 + number, body, user, created_at: new Date().toISOString() },
    repository: repository(),
    sender: user,
  }),
  push: (ref: string, opts: { repo?: string } = {}) => ({ ref, repository: repository(opts.repo), sender: NATE }),
  ping: () => ({ zen: "Keep it logically awesome.", hook_id: 1, repository: repository() }),
};

/** A webhook request as GitHub sends it. */
export function webhook(event: string, payload: unknown, opts: { delivery?: string; secret?: string | null } = {}) {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-github-event": event,
    "x-github-delivery": opts.delivery ?? crypto.randomUUID(),
  };
  if (opts.secret !== null) headers["x-hub-signature-256"] = sign(body, opts.secret ?? TEST_SECRET);
  return { body, headers };
}
