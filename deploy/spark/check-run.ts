// The live checks on the Spark (tasks 7.2 and 7.3), through the bridge's own code: no webhook,
// no catch-up, no database and no GitHub writes, so no real issue is touched.
//
//   bun ~/intentable/deploy/spark/check-run.ts hello --register-only   print the version ID
//   bun ~/intentable/deploy/spark/check-run.ts hello                   run it and watch its sandbox
//
// It reads the bridge's settings like the bridge does, and never prints a secret.
import { loadConfig } from "../../bridge/src/config";
import { FabroApi } from "../../bridge/src/fabro-api";
import { GitHub } from "../../bridge/src/github";
import { Daytona, MANAGED_LABEL, RUN_LABEL, SandboxLimiter } from "../../bridge/src/sandboxes";
import { RunStarter } from "../../bridge/src/workflow";

const [workflow, flag] = process.argv.slice(2);
if (!workflow) {
  console.error("usage: check-run.ts <workflow> [--register-only]");
  process.exit(2);
}

const config = await loadConfig();
const fabro = new FabroApi(config.fabroServer, config.fabroDevToken, config.runLinkBase);
const starter = new RunStarter({ github: new GitHub(config.githubToken), fabro, workflowRef: config.workflowRef });
const daytona = new Daytona(config.daytonaApiKey);
const log = (message: string) => console.log(`${new Date().toISOString()} ${message}`);
const limiter = new SandboxLimiter({ daytona, fabro, limits: config.sandboxLimits, log });

if (flag === "--register-only") {
  const { versionId, target } = await starter.register(workflow);
  log(`${workflow} registered as workflow version ${versionId} (default branch ${target.branch} at ${target.sha})`);
  process.exit(0);
}

const { runId } = await starter.create(workflow, {}, { check: "host-on-spark" });
try {
  await starter.start(runId);
} catch (error) {
  // Fabro keeps a run it created but couldn't start, as "submitted"; it never gets a sandbox.
  console.error(`${error instanceof Error ? error.message : error}`);
  console.error(`run ${runId} was created but not started; remove it with: fabro rm --force ${runId}`);
  process.exit(1);
}
log(`started ${workflow} run ${runId}: ${fabro.runLink(runId)}`);

const show = async (when: string) => {
  for (const s of await daytona.sandboxes({ [MANAGED_LABEL]: "true", [RUN_LABEL]: runId })) {
    log(`${when}: sandbox ${s.name ?? s.id} ${s.state}, auto-stop ${s.autoStopInterval}, auto-delete ${s.autoDeleteInterval}, deadline ${s.autoDestroyAt ?? "none"}`);
  }
};

let limited = false;
for (;;) {
  const run = await fabro.run(runId);
  const status = run?.lifecycle.status.kind ?? "gone";
  if (!limited && status === "running") {
    await show("before the check");
    await limiter.check();
    await show("after the check");
    limited = true;
  }
  if (["succeeded", "failed", "dead", "gone"].includes(status)) {
    log(`run ${runId} ended: ${status}`);
    if (!limited) await limiter.check();
    if (status === "succeeded") {
      await limiter.deleteForRun(runId);
      await show("after deleting"); // prints nothing once the sandbox is gone
    }
    break;
  }
  await Bun.sleep(5000);
}
