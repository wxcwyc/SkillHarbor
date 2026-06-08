import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoAssetStoreForTests } from "../../src/video/asset-store";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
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
