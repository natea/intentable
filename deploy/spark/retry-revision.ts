// Puts the feedback of an issue's last revision run back in the queue and starts a new revision for it, through the bridge's own code,
// so the running bridge watches the run and commits its revision. For when a revision run failed.
//
//   bun ~/intentable/deploy/spark/retry-revision.ts <issue>
//
// The issue's draft must be waiting for review (spec-review before G2, needs-design before a pick), with no run going. It reads the bridge's settings and database like the
// bridge does, and never prints a secret.
import { Assigner } from "../../bridge/src/assignment";
import { Bridge } from "../../bridge/src/bridge";
import { loadConfig } from "../../bridge/src/config";
import { FabroApi } from "../../bridge/src/fabro-api";
import { GitHub } from "../../bridge/src/github";
import { RunWatcher } from "../../bridge/src/status";
import { Store } from "../../bridge/src/store";
import { RunStarter } from "../../bridge/src/workflow";

const issue = Number(process.argv[2]);
if (!Number.isInteger(issue) || issue <= 0) {
  console.error("usage: retry-revision.ts <issue>");
  process.exit(2);
}

const config = await loadConfig();
const store = new Store(config.dbPath);
const github = new GitHub(config.githubToken);
const fabro = new FabroApi(config.fabroServer, config.fabroDevToken, config.runLinkBase);
const log = (message: string) => console.log(message);

const assigner = new Assigner({ github, issueOwner: config.issueOwner, log });
const watcher = new RunWatcher({ store, github, fabro, hold: (i, h) => assigner.holdBy(i, h), log });
const bridge = new Bridge({
  webhookSecret: config.webhookSecret,
  intakeUsers: config.intakeUsers,
  ownerLogin: config.ownerLogin,
  store,
  github,
  fabro: new RunStarter({ github, fabro, workflowRef: config.workflowRef }),
  hooks: {
    runStarted: (i, w, r) => watcher.runStarted(i, w, r),
    runStartFailed: (i, w, r) => watcher.runStartFailed(i, w, r),
  },
  log,
});
const reason = await bridge.retryRevision(issue);
store.close();
if (reason !== null) {
  console.error(`nothing started: ${reason}`);
  process.exit(1);
}
