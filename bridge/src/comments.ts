import { MARKER } from "./issue";
import type { GitHub } from "./github";

/** Posts a comment ending with the bridge marker, so the bridge never mistakes it for a reply. */
export function post(github: GitHub, issue: number, text: string): Promise<number> {
  return github.comment(issue, `${text}\n\n<sub>Posted by intentable's bridge.</sub>\n${MARKER}`);
}
