/** Hidden text ending every bridge comment, so the bridge never treats its own comments as replies. */
export const MARKER = "<!-- intentable-bridge -->";

export function hasMarker(body: string | null | undefined): boolean {
  return (body ?? "").includes(MARKER);
}

/** The state an issue's labels record, such as "needs-info", or null without a state label. */
export function stateOf(labels: { name: string }[]): string | null {
  return labels.map((l) => l.name).find((n) => n.startsWith("state:"))?.slice("state:".length) ?? null;
}
