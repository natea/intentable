import type { SandboxLimits } from "./config";
import type { Store } from "./store";
import type { FabroApi } from "./fabro-api";

/** The label Fabro puts on every Daytona sandbox it manages, and the one naming its run. */
export const MANAGED_LABEL = "sh.sandbox-driver.managed";
export const RUN_LABEL = "petri.run";

/** How often the bridge checks its Fabro server's sandboxes, so a new one runs at most this long unlimited. */
export const CHECK_INTERVAL_SECONDS = 120;

/** A sandbox as Daytona lists it, with the fields the limits read. */
export type Sandbox = {
  id: string;
  name?: string;
  state?: string;
  labels?: Record<string, string>;
  /** Minutes idle before Daytona stops it; 0 means off. */
  autoStopInterval?: number | null;
  /** Minutes after stopping before Daytona deletes it; negative or missing means off. */
  autoDeleteInterval?: number | null;
  /** When Daytona destroys it, whatever it is doing. */
  autoDestroyAt?: string | null;
};

type Limit = "autostop" | "autodelete" | "ttl";

/** The Daytona API calls the bridge makes, with its own key. */
export class Daytona {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = "https://app.daytona.io/api",
  ) {}

  private request(method: string, path: string): Promise<Response> {
    return fetch(`${this.baseUrl}${path}`, { method, headers: { authorization: `Bearer ${this.apiKey}` } });
  }

  /** Every sandbox carrying all the given labels, following Daytona's pages. */
  async sandboxes(labels: Record<string, string>): Promise<Sandbox[]> {
    const found: Sandbox[] = [];
    let cursor: string | undefined;
    do {
      const query = new URLSearchParams({ labels: JSON.stringify(labels), limit: "100" });
      if (cursor) query.set("cursor", cursor);
      const response = await this.request("GET", `/sandbox?${query}`);
      if (!response.ok) throw new Error(`Daytona's sandbox list answered ${response.status}`);
      const page = (await response.json()) as { items?: Sandbox[]; nextCursor?: string | null };
      found.push(...(page.items ?? []));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    return found;
  }

  /** Sets one limit; returns Daytona's status. */
  async setLimit(id: string, limit: Limit, minutes: number): Promise<number> {
    return (await this.request("POST", `/sandbox/${encodeURIComponent(id)}/${limit}/${minutes}`)).status;
  }

  async remove(id: string): Promise<number> {
    return (await this.request("DELETE", `/sandbox/${encodeURIComponent(id)}`)).status;
  }
}

const SKIPPED_STATES = new Set(["error", "destroying", "destroyed"]);
const NAMES: Record<Limit, string> = { autostop: "idle stop", autodelete: "delete delay", ttl: "lifetime" };

/**
 * The changes a sandbox needs to be within the limits; never one that lengthens its life. `lifetime`
 * is the lifetime that applies to it: the build lifetime for a build run's sandbox, else the lifetime.
 */
export function neededChanges(sandbox: Sandbox, limits: SandboxLimits, now = Date.now(), lifetime = limits.lifetimeMinutes): [Limit, number][] {
  const changes: [Limit, number][] = [];
  const archived = sandbox.state === "archived";
  if (!archived) {
    const stop = sandbox.autoStopInterval ?? 0;
    if (stop === 0 || stop > limits.idleMinutes) changes.push(["autostop", limits.idleMinutes]);
    const del = sandbox.autoDeleteInterval;
    if (del === null || del === undefined || del < 0) changes.push(["autodelete", limits.deleteMinutes]);
  }
  const deadline = sandbox.autoDestroyAt ? Date.parse(sandbox.autoDestroyAt) : Number.NaN;
  if (Number.isNaN(deadline) || deadline > now + lifetime * 60_000) changes.push(["ttl", lifetime]);
  return changes;
}

/** Gives the Fabro server's sandboxes their limits, and deletes a succeeded run's sandboxes. */
export class SandboxLimiter {
  constructor(
    private readonly deps: {
      daytona: Daytona;
      fabro: Pick<FabroApi, "knowsRun">;
      limits: SandboxLimits;
      /** The bridge's record of runs, to tell a build run's sandbox from the others. */
      store?: Pick<Store, "run">;
      log?: (message: string) => void;
    },
  ) {}

  private log(message: string): void {
    this.deps.log?.(message);
  }

  /** One check of every sandbox Fabro manages. Logs only what changed or failed. */
  async check(now = Date.now()): Promise<void> {
    const { daytona, fabro, limits } = this.deps;
    let sandboxes: Sandbox[];
    try {
      sandboxes = await daytona.sandboxes({ [MANAGED_LABEL]: "true" });
    } catch (error) {
      this.log(`couldn't list Daytona sandboxes, will try again at the next check: ${error instanceof Error ? error.message : error}`);
      return;
    }
    for (const sandbox of sandboxes) {
      if (sandbox.state && SKIPPED_STATES.has(sandbox.state)) continue;
      const runId = sandbox.labels?.[RUN_LABEL];
      if (!runId || (await fabro.knowsRun(runId)) !== true) continue; // another server's, or no answer: skip
      // a build the bridge started runs longer; one started by hand isn't recorded and gets the lifetime
      const lifetime = this.deps.store?.run(runId)?.workflow === "build" ? limits.buildLifetimeMinutes : limits.lifetimeMinutes;
      for (const [limit, minutes] of neededChanges(sandbox, limits, now, lifetime)) {
        const label = `sandbox ${sandbox.name ?? sandbox.id}`;
        try {
          const status = await daytona.setLimit(sandbox.id, limit, minutes);
          if (status >= 200 && status < 300) this.log(`${label}: set its ${NAMES[limit]} to ${minutes} minutes`);
          else this.log(`${label}: setting its ${NAMES[limit]} failed: Daytona answered ${status}`);
        } catch (error) {
          this.log(`${label}: setting its ${NAMES[limit]} failed: ${error instanceof Error ? error.message : error}`);
        }
      }
    }
  }

  /** Deletes the sandboxes of a run that has succeeded. Nothing is logged when there are none. */
  async deleteForRun(runId: string): Promise<void> {
    const { daytona } = this.deps;
    let sandboxes: Sandbox[];
    try {
      sandboxes = await daytona.sandboxes({ [MANAGED_LABEL]: "true", [RUN_LABEL]: runId });
    } catch (error) {
      this.log(`couldn't list run ${runId}'s sandboxes to delete them; their limits will end them: ${error instanceof Error ? error.message : error}`);
      return;
    }
    for (const sandbox of sandboxes) {
      const status = await daytona.remove(sandbox.id).catch(() => 0);
      if (status >= 200 && status < 300) this.log(`deleted sandbox ${sandbox.name ?? sandbox.id} of run ${runId}`);
      else if (status !== 404) this.log(`deleting sandbox ${sandbox.name ?? sandbox.id} of run ${runId} failed; its limits will end it`);
    }
  }
}
