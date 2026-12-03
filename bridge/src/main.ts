import { Board } from "./board";
import { Delivery } from "./delivery";
import { Assigner, type HoldBy } from "./assignment";
import { Bridge } from "./bridge";
import { ConfigError, listenAddress, loadConfig, TARGET_REPO } from "./config";
import { FabroApi } from "./fabro-api";
import { GitHub } from "./github";
import { ensureLabels, setOnMoved } from "./labels";
import { QuestionRelay } from "./relay";
import { CHECK_INTERVAL_SECONDS, Daytona, SandboxLimiter } from "./sandboxes";
import { requestHandler } from "./server";
import { RunWatcher } from "./status";
import { Store } from "./store";
import { TaskTracker } from "./tracking";
import { RunStarter } from "./workflow";

const POLL_SECONDS = 10;
/** How often catch-up repeats, for events whose webhooks GitHub gave up on (catch-missed-feedback). */
const CATCH_UP_MINUTES = 5;

async function main(): Promise<void> {
  const config = await loadConfig().catch((error) => {
    if (error instanceof ConfigError) {
      console.error(`intentable bridge: ${error.message}`);
      process.exit(1);
    }
    throw error;
  });

  const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`);
  const store = new Store(config.dbPath);
  const github = new GitHub(config.githubToken);
  const fabro = new FabroApi(config.fabroServer, config.fabroDevToken, config.runLinkBase);
  const assigner = new Assigner({ github, issueOwner: config.issueOwner, log });
  const hold: HoldBy = (issue, holder) => assigner.holdBy(issue, holder);
  const relay = new QuestionRelay({ store, github, fabro, hold });
  const sandboxes = new SandboxLimiter({ daytona: new Daytona(config.daytonaApiKey), fabro, limits: config.sandboxLimits, store, log });
  // the board has its own token: the bridge's fine-grained one can't reach a project owned by a user
  const board =
    config.boardProject && config.boardToken
      ? new Board({ github, projects: new GitHub(config.boardToken), owner: TARGET_REPO.split("/")[0], project: config.boardProject, log })
      : null;
  if (config.boardProject && !config.boardToken) log(`BOARD_PROJECT is set without BOARD_TOKEN, so the board isn't kept in step`);
  // every move the bridge makes shows on the board
  if (board) setOnMoved((issue, state) => board.sync(issue, state));
  // the watcher starts a spec run through the bridge, which is made below
  let bridge: Bridge | undefined;
  const watcher = new RunWatcher({
    store,
    github,
    fabro,
    relay: (run) => relay.relay(run),
    deleteSandboxes: (runId) => sandboxes.deleteForRun(runId),
    onSpecReview: async (issue) => bridge?.startSpec(issue),
    afterRevision: async (issue) => bridge?.feedback.startPending(issue),
    hold,
    log,
  });
  bridge = new Bridge({
    webhookSecret: config.webhookSecret,
    intakeUsers: config.intakeUsers,
    ownerLogin: config.ownerLogin,
    store,
    github,
    fabro: new RunStarter({ github, fabro, workflowRef: config.workflowRef }),
    hooks: {
      runStarted: (issue, workflow, runId) => watcher.runStarted(issue, workflow, runId),
      runStartFailed: (issue, workflow, reason) => watcher.runStartFailed(issue, workflow, reason),
      reply: (issue, comment) => relay.answer(issue, comment),
    },
    tracker: new TaskTracker({ github, store, log }),
    hold,
    log,
    delivery: new Delivery({ store, github, environment: config.deployEnvironment, previewEnvironment: config.previewEnvironment, log }),
    board: board ?? undefined,
  });

  const created = await ensureLabels(github);
  if (created.length) log(`created ${created.length} labels`);

  Bun.serve({
    ...listenAddress(config),
    fetch: requestHandler(bridge),
  });
  log(`listening on ${listenAddress(config).hostname}:${config.port}; intake list: ${config.intakeUsers.join(", ")}; owner: ${config.ownerLogin}; issue owner: ${config.issueOwner}`);

  await bridge.catchUp().catch((error) => log(`catch-up failed: ${error}`));

  let polling = false;
  // Catch-up repeats inside the poll, after it, so the two never overlap and a slow poll only delays it.
  let catchUpDue = false;
  setInterval(() => {
    catchUpDue = true;
  }, CATCH_UP_MINUTES * 60 * 1000);
  setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      await watcher.poll();
      if (catchUpDue) {
        catchUpDue = false;
        await bridge.catchUp({ periodic: true }).catch((error) => log(`catch-up failed: ${error}`));
      }
    } finally {
      polling = false;
    }
  }, POLL_SECONDS * 1000);

  // Its own timer and guard, so slow Daytona calls never hold up the checks on runs.
  let checking = false;
  const checkSandboxes = async () => {
    if (checking) return;
    checking = true;
    try {
      await sandboxes.check();
    } finally {
      checking = false;
    }
  };
  void checkSandboxes();
  setInterval(checkSandboxes, CHECK_INTERVAL_SECONDS * 1000);
}

await main();
