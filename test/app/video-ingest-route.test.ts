import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoAssetStoreForTests } from "../../src/video/asset-store";
import { __resetVideoOpsJobStoreForTests } from "../../src/video/job-store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
});

describe("video ingest api route", () => {
  test("returns an asset for a supported URL", async () => {
    const { POST } = await import("../../app/api/video/ingest/route");
    const response = await POST(
      new Request("http://localhost/api/video/ingest", {
        method: "POST",
        body: JSON.stringify({
          url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.asset).toMatchObject({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      platformVideoId: "dQw4w9WgXcQ",
    });
    expect(payload.job.sourceAssetIds).toEqual([payload.asset.id]);
  });

  test("stores archive metadata from the request payload", async () => {
    const { POST } = await import("../../app/api/video/ingest/route");
    const response = await POST(
      new Request("http://localhost/api/video/ingest", {
        method: "POST",
        body: JSON.stringify({
          url: "https://cdn.example.com/demo.mp4",
          contentType: "game",
          domainLabel: "Valorant",
          reuseScope: "domain",
          tags: "团战,douyin,growth",
        }),
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.asset).toMatchObject({
      source: "direct",
      contentType: "game",
      domainKey: "game:valorant",
      domainLabel: "Valorant",
      reuseScope: "domain",
      tags: ["团战", "douyin", "growth"],
    });
    expect(payload.job.sourceAssetIds).toEqual([payload.asset.id]);
  });

  test("rejects missing URL input", async () => {
    const { POST } = await import("../../app/api/video/ingest/route");
    const response = await POST(
      new Request("http://localhost/api/video/ingest", {
        method: "POST",
        body: JSON.stringify({ url: " " }),
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Missing url" });
  });
});
