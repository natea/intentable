// Publishes a succeeded spec run's draft again from Fabro's record of it, without a new run: for when
// only the publishing failed, for example GitHub refusing the write before the token could.
//
//   bun ~/intentable/deploy/spark/republish-draft.ts <run-id>
//
// It reads the bridge's settings and database like the bridge does, and never prints a secret.
// When it can't publish it says why here and posts nothing on the issue.
import { Assigner } from "../../bridge/src/assignment";
import { loadConfig } from "../../bridge/src/config";
import { FabroApi } from "../../bridge/src/fabro-api";
import { GitHub } from "../../bridge/src/github";
import { RunWatcher } from "../../bridge/src/status";
import { Store } from "../../bridge/src/store";

const [runId] = process.argv.slice(2);
if (!runId) {
  console.error("usage: republish-draft.ts <run-id>");
  process.exit(2);
}

const config = await loadConfig();
const store = new Store(config.dbPath);
const github = new GitHub(config.githubToken);
const log = (message: string) => console.log(message);
const assigner = new Assigner({ github, issueOwner: config.issueOwner, log });
const watcher = new RunWatcher({
  store,
  github,
  fabro: new FabroApi(config.fabroServer, config.fabroDevToken, config.runLinkBase),
  hold: (i, h) => assigner.holdBy(i, h),
  log,
});
const reason = await watcher.republish(runId);
store.close();
if (reason !== null) {
  console.error(`not published: ${reason}`);
  process.exit(1);
}
console.log(`published the draft of ${runId}; the running bridge posts its comment once the pages are live`);
