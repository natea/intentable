import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigError, listenAddress, loadConfig, parseEnv } from "../src/config";

const REQUIRED = "GITHUB_WEBHOOK_SECRET=whsec\nGITHUB_TOKEN=ghtok\nINTAKE_USERS=alex\nOWNER_LOGIN=natea\nDAYTONA_API_KEY=dtn_key\n";

/** A settings file, private as the bridge requires, and a dev token file beside it. */
function files(env: string, token = "fabro_dev_secret_value", mode = 0o600) {
  const dir = mkdtempSync(join(tmpdir(), "bridge-config-"));
  writeFileSync(join(dir, "bridge.env"), env);
  chmodSync(join(dir, "bridge.env"), mode);
  writeFileSync(join(dir, "dev-token"), token);
  return { envFile: join(dir, "bridge.env"), devTokenFile: join(dir, "dev-token") };
}

describe("config", () => {
  test("reads the settings, lower-casing intake logins", async () => {
    const config = await loadConfig(
      files('GITHUB_WEBHOOK_SECRET=whsec\nGITHUB_TOKEN="ghtok"\n# comment\nINTAKE_USERS=Alex, sam ,natea\nOWNER_LOGIN= NateA \nDAYTONA_API_KEY=k\n'),
    );
    expect(config.intakeUsers).toEqual(["alex", "sam", "natea"]);
    expect(config.ownerLogin).toBe("natea");
    expect(config.githubToken).toBe("ghtok");
    expect(config.workflowRef).toBe("");
    expect(config.fabroServer).toBe("http://127.0.0.1:32276");
    expect(config.runLinkBase).toBe("http://127.0.0.1:32276");
    expect(config.fabroDevToken).toBe("fabro_dev_secret_value");
  });

  test("The issue owner defaults to natea, and is lower-cased", async () => {
    expect((await loadConfig(files(REQUIRED))).issueOwner).toBe("natea");
    expect((await loadConfig(files(`${REQUIRED}ISSUE_OWNER= Intentable-Bot \n`))).issueOwner).toBe("intentable-bot");
  });

  test("The board and the deploy environment are optional", async () => {
    const plain = await loadConfig(files(REQUIRED));
    expect(plain.boardProject).toBeNull();
    expect(plain.deployEnvironment).toBe("main - newenglandmusic");
    const set = await loadConfig(files(`${REQUIRED}BOARD_PROJECT=6\nDEPLOY_ENVIRONMENT=production\n`));
    expect(set.boardProject).toBe(6);
    expect(set.boardToken).toBeNull();
    expect((await loadConfig(files(`${REQUIRED}BOARD_PROJECT=6\nBOARD_TOKEN=ghp_board\n`))).boardToken).toBe("ghp_board");
    expect(loadConfig(files(`${REQUIRED}PREVIEW_ENVIRONMENT=preview\n`))).rejects.toThrow(ConfigError);
    expect((await loadConfig(files(`${REQUIRED}PREVIEW_ENVIRONMENT=pr-{pr}-site\n`))).previewEnvironment).toBe("pr-{pr}-site");
    expect(set.deployEnvironment).toBe("production");
    expect(loadConfig(files(`${REQUIRED}BOARD_PROJECT=six\n`))).rejects.toThrow(ConfigError);
  });

  test("The default port", async () => {
    const config = await loadConfig(files(REQUIRED));
    expect(listenAddress(config)).toEqual({ hostname: "127.0.0.1", port: 8790 });
    expect(listenAddress(await loadConfig(files(`${REQUIRED}PORT=9100\n`)))).toEqual({ hostname: "127.0.0.1", port: 9100 });
  });

  test("Settings from the environment", async () => {
    const config = await loadConfig({
      envFile: join(mkdtempSync(join(tmpdir(), "bridge-config-")), "absent.env"),
      environment: {
        GITHUB_WEBHOOK_SECRET: "whsec",
        GITHUB_TOKEN: "ghtok",
        INTAKE_USERS: "alex,sam",
        OWNER_LOGIN: "natea",
        DAYTONA_API_KEY: "dtn_key",
        FABRO_DEV_TOKEN: "fabro_dev_from_env",
        RUN_LINK_BASE: "https://spark.example.ts.net:8444/",
      },
    });
    expect(config.intakeUsers).toEqual(["alex", "sam"]);
    expect(config.fabroDevToken).toBe("fabro_dev_from_env");
    expect(config.runLinkBase).toBe("https://spark.example.ts.net:8444");
  });

  test("reads the dev token from a Compose env file too", async () => {
    const config = await loadConfig(files(REQUIRED, "# for compose\nFABRO_DEV_TOKEN=fabro_dev_in_env_file\n"));
    expect(config.fabroDevToken).toBe("fabro_dev_in_env_file");
  });

  test("A longer lifetime for previews", async () => {
    const config = await loadConfig(files(`${REQUIRED}SANDBOX_LIFETIME_MINUTES=1440\n`));
    expect(config.sandboxLimits).toEqual({ idleMinutes: 30, deleteMinutes: 60, lifetimeMinutes: 1440, buildLifetimeMinutes: 360 });
  });

  test("A longer build lifetime", async () => {
    const config = await loadConfig(files(`${REQUIRED}SANDBOX_BUILD_LIFETIME_MINUTES=600\n`));
    expect(config.sandboxLimits).toEqual({ idleMinutes: 30, deleteMinutes: 60, lifetimeMinutes: 180, buildLifetimeMinutes: 600 });
  });

  test("A bad build lifetime", async () => {
    await expect(loadConfig(files(`${REQUIRED}SANDBOX_BUILD_LIFETIME_MINUTES=2000\n`))).rejects.toThrow("SANDBOX_BUILD_LIFETIME_MINUTES");
  });

  test("Owner not set", async () => {
    for (const env of [REQUIRED.replace("OWNER_LOGIN=natea\n", ""), REQUIRED.replace("OWNER_LOGIN=natea", "OWNER_LOGIN=  ")]) {
      const error = await loadConfig(files(env)).catch((e) => e);
      expect(error).toBeInstanceOf(ConfigError);
      expect(error.message).toContain("OWNER_LOGIN");
    }
  });

  test("A bad setting", async () => {
    const error = await loadConfig(files(`${REQUIRED}SANDBOX_IDLE_MINUTES=0\n`)).catch((e) => e);
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.message).toContain("SANDBOX_IDLE_MINUTES");
    for (const bad of ["1441", "2.5", "thirty"]) {
      await expect(loadConfig(files(`${REQUIRED}SANDBOX_DELETE_MINUTES=${bad}\n`))).rejects.toThrow("SANDBOX_DELETE_MINUTES");
    }
  });

  test("No key in the settings", async () => {
    const error = await loadConfig(files("GITHUB_WEBHOOK_SECRET=a\nGITHUB_TOKEN=b\nINTAKE_USERS=alex\nOWNER_LOGIN=natea\n")).catch((e) => e);
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.message).toContain("DAYTONA_API_KEY");
  });

  test("A settings file others can read", async () => {
    for (const mode of [0o644, 0o640]) {
      const paths = files(`${REQUIRED}GITHUB_TOKEN=ghtok_should_not_leak\n`, "fabro_dev_secret_value", mode);
      const error = await loadConfig(paths).catch((e) => e);
      expect(error).toBeInstanceOf(ConfigError);
      expect(error.message).toContain(paths.envFile);
      expect(error.message).toContain("chmod 600");
      expect(error.message).not.toContain("ghtok_should_not_leak");
    }
  });

  test("names missing values without printing any value", async () => {
    const paths = files("GITHUB_TOKEN=ghtok_should_not_leak\n");
    const error = await loadConfig(paths).catch((e) => e);
    expect(error).toBeInstanceOf(ConfigError);
    expect(error.message).toContain("GITHUB_WEBHOOK_SECRET");
    expect(error.message).toContain("INTAKE_USERS");
    expect(error.message).not.toContain("ghtok_should_not_leak");
  });

  test("fails clearly without Fabro's dev token", async () => {
    const paths = files(REQUIRED, "");
    await expect(loadConfig(paths)).rejects.toThrow("Fabro dev token is empty");
  });

  test("The README's example settings are enough to start", async () => {
    const readme = await Bun.file(join(import.meta.dir, "..", "README.md")).text();
    const example = readme.split("## Settings")[1].split("```")[1];
    const paths = files(example);
    const config = await loadConfig(paths);
    expect(config.ownerLogin).toBe("natea");
    expect(config.sandboxLimits.buildLifetimeMinutes).toBe(360);
  });

  test("parseEnv ignores junk lines", () => {
    expect(parseEnv("A=1\n\nnot a pair\n=x\nB='two words'\n")).toEqual({ A: "1", B: "two words" });
  });
});
