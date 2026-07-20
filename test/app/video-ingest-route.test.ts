import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { __resetVideoAssetStoreForTests } from "../../src/video/asset-store";
import { __resetVideoOpsJobStoreForTests } from "../../src/video/job-store";

const REGISTRY_MODULE = "../../src/video/sources/registry";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
});

afterEach(() => {
  vi.doUnmock(REGISTRY_MODULE);
  vi.resetModules();
  __resetVideoAssetStoreForTests();
});

describe("video ingest api route", () => {
  test("returns an asset for a supported URL", async () => {
    vi.resetModules();
    vi.doMock(REGISTRY_MODULE, () => ({
      createSourceAdapterRegistry() {
        return {
          getAdapter() {
            return {
              source: "youtube",
              async acquire(input: { normalizedUrl: string; platformVideoId?: string }) {
                return {
                  source: "youtube",
                  normalizedUrl: input.normalizedUrl,
                  platformVideoId: input.platformVideoId,
                  metadata: {
                    title: "Demo video",
                  },
                  playback: {
                    kind: "iframe",
                    url: "https://www.youtube.com/embed/dQw4w9WgXcQ",
                  },
                  capabilities: {
                    metadata: "ready" as const,
                    transcript: "unavailable" as const,
                    media: "unavailable" as const,
                  },
                  warnings: [],
                };
              },
            };
          },
        };
      },
    }));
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
      metadataStatus: "ready",
      transcriptStatus: "unavailable",
      mediaStatus: "unavailable",
      platformVideoId: "dQw4w9WgXcQ",
    });
    expect(payload.job.sourceAssetIds).toEqual([payload.asset.id]);
  });

  test("stores archive metadata from the request payload", async () => {
    vi.resetModules();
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
    vi.resetModules();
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

  test("returns a degraded stored asset instead of crashing when adapter acquisition fails", async () => {
    vi.resetModules();
    vi.doMock(REGISTRY_MODULE, () => ({
      createSourceAdapterRegistry() {
        return {
          getAdapter() {
            return {
              source: "youtube",
              async acquire() {
                throw new Error("Adapter outage.");
              },
            };
          },
        };
      },
    }));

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
      ingestStatus: "ready",
      metadataStatus: "failed",
      transcriptStatus: "failed",
      mediaStatus: "unavailable",
      warnings: ["Adapter outage."],
    });
  });

  test("returns warnings without lastError when adapter acquisition stays ready", async () => {
    vi.resetModules();
    vi.doMock(REGISTRY_MODULE, () => ({
      createSourceAdapterRegistry() {
        return {
          getAdapter() {
            return {
              source: "youtube",
              async acquire(input: { normalizedUrl: string; platformVideoId?: string }) {
                return {
                  source: "youtube",
                  normalizedUrl: input.normalizedUrl,
                  platformVideoId: input.platformVideoId,
                  capabilities: {
                    metadata: "ready" as const,
                    transcript: "unavailable" as const,
                    media: "unavailable" as const,
                  },
                  warnings: ["Transcript fetch skipped."],
                };
              },
            };
          },
        };
      },
    }));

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
      ingestStatus: "ready",
      warnings: ["Transcript fetch skipped."],
    });
    expect(payload.asset.lastError).toBeUndefined();
  });
});
