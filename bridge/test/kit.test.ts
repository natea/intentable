import { describe, expect, test } from "bun:test";
import { fakeServer } from "./kit/fake-server";
import { fakeGitHub, HEAD_SHA, harness } from "./kit/harness";
import { payloads, sign, ALEX, webhook } from "./kit/payloads";

describe("test kit", () => {
  test("signs payloads and fakes GitHub and Fabro, all locally", async () => {
    const github = fakeServer({ "GET /repos/natea/newenglandmusic/issues/(\\d+)": (_c, m) => ({ number: Number(m[1]) }) });
    const fabro = fakeServer({ "GET /api/v1/runs/([^/]+)": (_c, m) => ({ id: m[1], status: { kind: "running" } }) });
    try {
      const req = webhook("issues", payloads.issueOpened(42, ALEX));
      expect(req.headers["x-hub-signature-256"]).toBe(sign(req.body));

      expect(await (await fetch(`${github.url}/repos/natea/newenglandmusic/issues/42`)).json()).toEqual({ number: 42 });
      expect(github.calls).toHaveLength(1);
      expect((await fetch(`${github.url}/nowhere`)).status).toBe(404);

      expect(await (await fetch(`${fabro.url}/api/v1/runs/R9`)).json()).toEqual({ id: "R9", status: { kind: "running" } });

      expect(github.url.startsWith("http://127.0.0.1:")).toBe(true);
      expect(fabro.url.startsWith("http://127.0.0.1:")).toBe(true);
    } finally {
      github.stop();
      fabro.stop();
    }
  });

  test("the fake GitHub only fast-forwards, and compares from its commit graph", async () => {
    const github = fakeGitHub();
    try {
      github.heads.set("change/x", github.commit("draft", HEAD_SHA));
      github.commit("on-top", "draft");
      github.commit("beside", HEAD_SHA);
      const patch = (sha: string) =>
        fetch(`${github.url}/repos/natea/newenglandmusic/git/refs/heads/change/x`, { method: "PATCH", body: JSON.stringify({ sha, force: false }) });
      expect((await patch("beside")).status).toBe(422);
      expect((await patch("on-top")).status).toBe(200);
      expect(github.heads.get("change/x")).toBe("on-top");
      const compare = await (await fetch(`${github.url}/repos/natea/newenglandmusic/compare/${HEAD_SHA}...change/x`)).json();
      expect(compare).toMatchObject({ status: "ahead", ahead_by: 2, behind_by: 0 });
    } finally {
      github.stop();
    }
  });

  test("the fake Pages site serves what a test published, and Fabro recovers from a failure", async () => {
    const h = harness();
    try {
      h.pages.texts.set("https://example.test/c.html", "<!doctype html><p>C</p>");
      h.fabro.fail("create", 500);
      h.fabro.recover("create");
      expect(h.pages.texts.get("https://example.test/c.html")).toContain("<p>C</p>");
      expect(h.fabro.created).toEqual([]);
    } finally {
      h.stop();
    }
  });
});
