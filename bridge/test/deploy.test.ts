import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const dir = join(import.meta.dir, "..", "..", "deploy", "spark");
const read = (name: string) => Bun.file(join(dir, name)).text();

describe("bridge-hosting: The services survive failures and reboots", () => {
  test("The service definitions", async () => {
    const unit = await read("bridge.service");
    expect(unit).toMatch(/^Restart=on-failure$/m);
    expect(unit).toMatch(/^WantedBy=default\.target$/m);
    expect(unit).toMatch(/^ExecStart=%h\/\.bun\/bin\/bun src\/main\.ts$/m);

    const compose = Bun.YAML.parse(await read("compose.yaml")) as {
      services: { fabro: { image: string; restart: string; ports: string[]; volumes: string[] } };
    };
    const fabro = compose.services.fabro;
    expect(fabro.restart).toBe("unless-stopped"); // Docker starts it at boot and after a failure
    expect(fabro.image).toMatch(/:0\.400\.0-nightly\.0$/); // pinned
    expect(fabro.ports).toEqual(["127.0.0.1:32276:32276"]);
    expect(fabro.volumes).toEqual(["fabro-storage:/storage"]);
    expect(JSON.stringify(compose)).not.toContain("docker.sock");

    const setup = await read("setup.sh");
    expect(setup).toContain('loginctl enable-linger "$USER"'); // user services run with nobody logged in
    expect(setup).not.toMatch(/systemctl --user (enable|start)/); // the bridge waits for cutover
  });
});

describe("bridge-hosting: Only the bridge is public", () => {
  test("The Funnel route", async () => {
    const setup = await read("setup.sh");
    const cutover = await read("cutover.sh");
    expect(setup).not.toContain("tailscale funnel");
    expect(setup).toContain('tailscale serve --bg --https="$FABRO_WEB_PORT" http://127.0.0.1:32276');
    expect(setup).toContain("FABRO_WEB_PORT=8444");
    const funnels = cutover.split("\n").filter((line) => line.includes("tailscale funnel"));
    expect(funnels).toEqual(['tailscale funnel --bg --https="$FUNNEL_PORT" "http://127.0.0.1:$BRIDGE_PORT"']);
    expect(cutover).toContain("FUNNEL_PORT=8443");
    expect(cutover).toContain("BRIDGE_PORT=8790");
    expect(cutover).not.toMatch(/tailscale (serve|funnel) reset/);
  });
});
