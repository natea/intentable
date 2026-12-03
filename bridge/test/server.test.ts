import { afterEach, describe, expect, test } from "bun:test";
import { requestHandler } from "../src/server";
import { harness } from "./kit/harness";
import { payloads, ALEX, webhook } from "./kit/payloads";

let h: ReturnType<typeof harness>;
afterEach(() => h?.stop());

describe("bridge-hosting: Only the bridge is public", () => {
  test("Other paths on the public address", async () => {
    h = harness();
    const handle = requestHandler(h.bridge);
    for (const [method, path] of [["GET", "/"], ["GET", "/webhook"], ["POST", "/health"], ["GET", "/api/v1/runs"], ["POST", "/webhook/x"]]) {
      expect((await handle(new Request(`http://bridge${path}`, { method }))).status).toBe(404);
    }
    const health = await handle(new Request("http://bridge/health"));
    expect(health.status).toBe(200);
    expect(await health.text()).toBe("ok");
    h.github.addIssue(42, ALEX);
    const req = webhook("issues", payloads.issueOpened(42, ALEX));
    expect((await handle(new Request("http://bridge/webhook", { method: "POST", headers: req.headers, body: req.body }))).status).toBe(202);
  });
});
