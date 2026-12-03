import { DEFAULT_DEPLOY_ENVIRONMENT, DEFAULT_PREVIEW_ENVIRONMENT } from "./delivery";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** The one repository the bridge serves. Runs always target it, never upstream nycnoise/nycnoise. */
export const TARGET_REPO = "natea/newenglandmusic";

/** Where the fork's Spek pages are published; a change's page is at changes/<name>/. */
export const PAGES_BASE = "https://natea.github.io/newenglandmusic";

/** Where a branch of the fork is shown on GitHub. */
export const REPO_URL = `https://github.com/${TARGET_REPO}`;

/** The bridge only ever listens here; Tailscale Funnel is what makes it public. */
export const LISTEN_HOST = "127.0.0.1";

/** The sandbox limits, in minutes. */
export type SandboxLimits = {
  idleMinutes: number;
  deleteMinutes: number;
  lifetimeMinutes: number;
  /** The lifetime of a build run's sandbox, which needs longer than the others. */
  buildLifetimeMinutes: number;
};

export type Config = {
  webhookSecret: string;
  githubToken: string;
  /** Lower-cased GitHub logins whose issues and replies the bridge acts on. */
  intakeUsers: string[];
  /** The lower-cased GitHub login of the owner, whose `/approve` is gate G2. */
  ownerLogin: string;
  /** The lower-cased GitHub login that holds an issue while the agent works on it or it waits on Nate. */
  issueOwner: string;
  /** A branch to take workflows from, for testing only; empty means the default branch. */
  workflowRef: string;
  fabroServer: string;
  fabroDevToken: string;
  /** Where Nate opens Fabro's web UI; every run link starts with it. */
  runLinkBase: string;
  daytonaApiKey: string;
  sandboxLimits: SandboxLimits;
  port: number;
  dbPath: string;
  /** natea's GitHub Project whose State field follows the labels (issue-board); null for no board. */
  boardProject: number | null;
  /** A classic token with only the `project` scope, used for the board alone: a fine-grained token can't reach a user's project. */
  boardToken: string | null;
  /** The deployment environment Render reports deploys of `main` in (change-delivery). */
  deployEnvironment: string;
  /** The GitHub deployment environment of a pull request's preview, with `{pr}` for its number. */
  previewEnvironment: string;
};

export class ConfigError extends Error {}

/** Reads KEY=VALUE lines, ignoring blanks and comments, and strips matching quotes. */
export function parseEnv(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.endsWith(value[0])) {
      value = value.slice(1, -1);
    }
    values[line.slice(0, eq).trim()] = value;
  }
  return values;
}

type Sources = {
  envFile?: string;
  /** The process environment, read only when there is no settings file. */
  environment?: Record<string, string | undefined>;
  /** Overrides the default dev token file, for tests. */
  devTokenFile?: string;
};

function expandHome(path: string, home: string): string {
  return path === "~" ? home : path.startsWith("~/") ? join(home, path.slice(2)) : path;
}

/** A dev token file holds the raw token, or the line `FABRO_DEV_TOKEN=<token>` that Docker Compose reads. */
export function tokenFrom(text: string): string {
  const fromLine = parseEnv(text).FABRO_DEV_TOKEN;
  return (fromLine ?? text).trim();
}

function minutes(env: Record<string, string>, key: string, fallback: number, where: string): number {
  const raw = env[key];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw.trim()) || value < 1 || value > 1440) {
    throw new ConfigError(`${key} in ${where} must be a whole number of minutes from 1 to 1440`);
  }
  return value;
}

/**
 * Loads the bridge's settings from ~/.intentable/bridge.env when it exists, otherwise from the
 * environment, as Render or Railway give them. A missing or bad setting is named in the error;
 * no secret is ever put in a message.
 */
export async function loadConfig(sources: Sources = {}): Promise<Config> {
  const home = homedir();
  const envFile = sources.envFile ?? join(home, ".intentable", "bridge.env");
  const envSource = Bun.file(envFile);

  let env: Record<string, string>;
  let where: string;
  if (await envSource.exists()) {
    if (statSync(envFile).mode & 0o044) {
      throw new ConfigError(`${envFile} can be read by other users; run chmod 600 ${envFile}`);
    }
    env = parseEnv(await envSource.text());
    where = envFile;
  } else {
    env = Object.fromEntries(
      Object.entries(sources.environment ?? process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
    );
    where = "the environment";
  }

  const missing = ["GITHUB_WEBHOOK_SECRET", "GITHUB_TOKEN", "INTAKE_USERS", "OWNER_LOGIN", "DAYTONA_API_KEY"].filter((key) => !env[key]?.trim());
  if (missing.length) throw new ConfigError(`missing in ${where}: ${missing.join(", ")}`);

  let fabroDevToken = env.FABRO_DEV_TOKEN?.trim() ?? "";
  if (!fabroDevToken) {
    const devTokenFile = expandHome(sources.devTokenFile ?? env.FABRO_DEV_TOKEN_FILE ?? join(home, ".fabro", "dev-token"), home);
    const tokenSource = Bun.file(devTokenFile);
    if (!(await tokenSource.exists())) throw new ConfigError(`Fabro dev token not found: ${devTokenFile}`);
    fabroDevToken = tokenFrom(await tokenSource.text());
    if (!fabroDevToken) throw new ConfigError(`Fabro dev token is empty: ${devTokenFile}`);
  }

  const intakeUsers = env.INTAKE_USERS.split(",")
    .map((login) => login.trim().toLowerCase())
    .filter(Boolean);
  if (!intakeUsers.length) throw new ConfigError(`missing in ${where}: INTAKE_USERS`);

  const port = env.PORT ? Number(env.PORT) : 8790;
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConfigError(`PORT in ${where} must be a port number`);

  const fabroServer = env.FABRO_SERVER || "http://127.0.0.1:32276";
  return {
    webhookSecret: env.GITHUB_WEBHOOK_SECRET,
    githubToken: env.GITHUB_TOKEN,
    intakeUsers,
    ownerLogin: env.OWNER_LOGIN.trim().toLowerCase(),
    issueOwner: (env.ISSUE_OWNER?.trim() || "natea").toLowerCase(),
    workflowRef: env.FABRO_WORKFLOW_REF ?? "",
    fabroServer,
    fabroDevToken,
    runLinkBase: (env.RUN_LINK_BASE || fabroServer).replace(/\/+$/, ""),
    daytonaApiKey: env.DAYTONA_API_KEY,
    sandboxLimits: {
      idleMinutes: minutes(env, "SANDBOX_IDLE_MINUTES", 30, where),
      deleteMinutes: minutes(env, "SANDBOX_DELETE_MINUTES", 60, where),
      lifetimeMinutes: minutes(env, "SANDBOX_LIFETIME_MINUTES", 180, where),
      buildLifetimeMinutes: minutes(env, "SANDBOX_BUILD_LIFETIME_MINUTES", 360, where),
    },
    port,
    dbPath: expandHome(env.BRIDGE_DB || join(home, ".intentable", "bridge.db"), home),
    boardProject: boardProject(env, where),
    boardToken: env.BOARD_TOKEN?.trim() || null,
    deployEnvironment: env.DEPLOY_ENVIRONMENT?.trim() || DEFAULT_DEPLOY_ENVIRONMENT,
    previewEnvironment: previewEnvironment(env, where),
  };
}

/** PREVIEW_ENVIRONMENT, which must hold `{pr}` once, or the default `preview-pr-{pr}`. */
function previewEnvironment(env: Record<string, string>, where: string): string {
  const value = env.PREVIEW_ENVIRONMENT?.trim();
  if (!value) return DEFAULT_PREVIEW_ENVIRONMENT;
  if (value.split("{pr}").length !== 2) throw new ConfigError(`PREVIEW_ENVIRONMENT in ${where} must hold {pr} once, for the pull request's number`);
  return value;
}

function boardProject(env: Record<string, string>, where: string): number | null {
  const raw = env.BOARD_PROJECT?.trim();
  if (!raw) return null;
  const number = Number(raw);
  if (!Number.isInteger(number) || number < 1) throw new ConfigError(`BOARD_PROJECT in ${where} must be a project number`);
  return number;
}

/** Where the bridge listens: always 127.0.0.1, on the port in its settings. */
export function listenAddress(config: Pick<Config, "port">): { hostname: string; port: number } {
  return { hostname: LISTEN_HOST, port: config.port };
}
