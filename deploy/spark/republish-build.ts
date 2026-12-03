// Publishes a succeeded build run's work again, without a new run: for when only the publishing
// failed, for example GitHub refusing the pull request before the token had Pull requests write.
//
//   bun ~/intentable/deploy/spark/republish-build.ts <run-id>
//
// It runs the same checks on the run branch, skips the fast-forward when the draft branch already
// holds the run's work, opens the pull request and comments on the issue. It refuses a run that
// isn't a succeeded build run, and an issue that already has its pull request. It reads the
// bridge's settings and database like the bridge does, and never prints a secret.
import { loadConfig } from "../../bridge/src/config";
import { FabroApi } from "../../bridge/src/fabro-api";
import { GitHub } from "../../bridge/src/github";
import { RunWatcher } from "../../bridge/src/status";
import { Store } from "../../bridge/src/store";

const [runId] = process.argv.slice(2);
if (!runId) {
  console.error("usage: republish-build.ts <run-id>");
  process.exit(2);
}

const config = await loadConfig();
const store = new Store(config.dbPath);
const watcher = new RunWatcher({
  store,
  github: new GitHub(config.githubToken),
  fabro: new FabroApi(config.fabroServer, config.fabroDevToken, config.runLinkBase),
  log: (message) => console.log(message),
});
const reason = await watcher.republishBuild(runId);
store.close();
if (reason !== null) {
  console.error(`not published: ${reason}`);
  process.exit(1);
}
console.log(`published the build of ${runId}`);
