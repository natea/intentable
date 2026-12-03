// Checks the GitHub Project the bridge keeps in step with the state labels (issue-board): linked to
// the repository, a "State" field with every state, and a board view by State. It links the project
// if it isn't, and names anything else missing; it never creates a project or changes the field.
//
//   bun ~/intentable/deploy/spark/check-board.ts <project number>
//
// It reads the bridge's settings for its token, and never prints a secret.
import { checkBoard } from "../../bridge/src/board";
import { loadConfig, TARGET_REPO } from "../../bridge/src/config";
import { GitHub } from "../../bridge/src/github";
import { STATES } from "../../bridge/src/labels";

const number = Number(process.argv[2]);
if (!Number.isInteger(number) || number <= 0) {
  console.error("usage: check-board.ts <project number>");
  process.exit(2);
}
const config = await loadConfig();
const findings = await checkBoard(new GitHub(config.boardToken ?? config.githubToken), TARGET_REPO.split("/")[0], number, TARGET_REPO, STATES);
for (const line of findings) console.log(line);
process.exit(findings.some((f) => f.endsWith("is ready")) ? 0 : 1);
