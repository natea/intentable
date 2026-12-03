// Clears an issue's build attempt and starts a new build run for it, through the bridge's own code,
// so the running bridge watches the run and publishes its work. For when a build run failed, or its
// work couldn't be published because the draft branch moved.
//
//   bun ~/intentable/deploy/spark/retry-build.ts <issue>
//
// The issue must be in state:building with a G2 recorded, no run going, and no build's work on its
// draft branch yet. The new run targets the draft branch's head, which must hold the G2 commit. It
// reads the bridge's settings and database like the bridge does, and never prints a secret.
import { Bridge } from "../../bridge/src/bridge";
import { loadConfig } from "../../bridge/src/config";
import { FabroApi } from "../../bridge/src/fabro-api";
import { GitHub } from "../../bridge/src/github";
import { RunWatcher } from "../../bridge/src/status";
import { Store } from "../../bridge/src/store";
import { RunStarter } from "../../bridge/src/workflow";

const issue = Number(process.argv[2]);
if (!Number.isInteger(issue) || issue <= 0) {
  console.error("usage: retry-build.ts <issue>");
  process.exit(2);
}

const config = await loadConfig();
const store = new Store(config.dbPath);
const github = new GitHub(config.githubToken);
const fabro = new FabroApi(config.fabroServer, config.fabroDevToken, config.runLinkBase);
const log = (message: string) => console.log(message);

const watcher = new RunWatcher({ store, github, fabro, log });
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
const reason = await bridge.retryBuild(issue);
store.close();
if (reason !== null) {
  console.error(`nothing started: ${reason}`);
  process.exit(1);
}
