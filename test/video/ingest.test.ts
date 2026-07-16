import { beforeEach, describe, expect, test } from "vitest";
import { __resetVideoAssetStoreForTests } from "../../src/video/asset-store";
import { ingestVideoUrl } from "../../src/video/ingest";
import { createSourceAdapterRegistry } from "../../src/video/sources/registry";
import type { SourceAdapter } from "../../src/video/sources/types";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("ingestVideoUrl", () => {
  test("persists actual youtube acquisition results from the source adapter registry", async () => {
    const youtubeAdapter: SourceAdapter = {
      source: "youtube",
      async acquire(input) {
        return {
          source: "youtube",
          normalizedUrl: input.normalizedUrl,
          platformVideoId: input.platformVideoId,
          metadata: {
            title: "Demo video",
            description: "Source description",
            author: "Demo channel",
            durationMs: 42_000,
            thumbnailUrl: "https://img.example.com/demo.jpg",
            platformMetadata: {
              transcriptProvider: "youtube-manual",
            },
          },
          playback: {
            kind: "iframe",
            url: "https://www.youtube.com/embed/abc123",
          },
          capabilities: {
            metadata: "ready",
            transcript: "failed",
            media: "unavailable",
          },
          warnings: ["Transcript fetch failed."],
        };
      },
    };
    const asset = await ingestVideoUrl(" https://www.youtube.com/watch?v=abc123&t=30s ", {}, {
      registry: createSourceAdapterRegistry([youtubeAdapter]),
    });

    expect(asset.source).toBe("youtube");
    expect(asset.inputType).toBe("url");
    expect(asset.ingestStatus).toBe("ready");
    expect(asset.needsUpload).toBe(false);
    expect(asset.metadataStatus).toBe("ready");
    expect(asset.transcriptStatus).toBe("failed");
    expect(asset.mediaStatus).toBe("unavailable");
    expect(asset.capabilities).toEqual({
      metadata: "ready",
      transcript: "failed",
      media: "unavailable",
    });
    expect(asset.warnings).toEqual(["Transcript fetch failed."]);
    expect(asset.originalUrl).toBe("https://www.youtube.com/watch?v=abc123&t=30s");
    expect(asset.platformMetadata?.normalizedUrl).toBe(
      "https://www.youtube.com/watch?v=abc123&t=30s",
    );
    expect(asset.platformMetadata?.playbackUrl).toBe("https://www.youtube.com/embed/abc123");
    expect(asset.platformMetadata?.playbackKind).toBe("iframe");
    expect(asset.platformMetadata?.transcriptProvider).toBe("youtube-manual");
    expect(asset.platformVideoId).toBe("abc123");
    expect(asset.title).toBe("Demo video");
    expect(asset.description).toBe("Source description");
    expect(asset.author).toBe("Demo channel");
    expect(asset.durationMs).toBe(42_000);
    expect(asset.thumbnailUrl).toBe("https://img.example.com/demo.jpg");
  });

  test("marks restricted douyin urls as needs upload", async () => {
    const asset = await ingestVideoUrl("https://v.douyin.com/abc123/");

    expect(asset.source).toBe("douyin");
    expect(asset.inputType).toBe("url");
    expect(asset.ingestStatus).toBe("needs_upload");
    expect(asset.needsUpload).toBe(true);
    expect(asset.metadataStatus).toBe("unavailable");
    expect(asset.transcriptStatus).toBe("unavailable");
    expect(asset.mediaStatus).toBe("needs_upload");
    expect(asset.capabilities).toEqual({
      metadata: "unavailable",
      transcript: "unavailable",
      media: "needs_upload",
    });
    expect(asset.originalUrl).toBe("https://v.douyin.com/abc123/");
    expect(asset.platformMetadata?.normalizedUrl).toBe("https://v.douyin.com/abc123/");
    expect(asset.lastError).toContain("Upload the source video");
    expect(asset.warnings).toEqual([
      "Upload the source video to continue analysis for this platform.",
    ]);
  });

  test("marks unknown urls as failed", async () => {
    const asset = await ingestVideoUrl("https://example.com/video/1");

    expect(asset.source).toBe("unknown");
    expect(asset.inputType).toBe("url");
    expect(asset.ingestStatus).toBe("failed");
    expect(asset.needsUpload).toBe(false);
    expect(asset.metadataStatus).toBe("failed");
    expect(asset.transcriptStatus).toBe("failed");
    expect(asset.mediaStatus).toBe("failed");
    expect(asset.capabilities).toEqual({
      metadata: "failed",
      transcript: "failed",
      media: "failed",
    });
    expect(asset.originalUrl).toBe("https://example.com/video/1");
    expect(asset.platformMetadata?.normalizedUrl).toBe("https://example.com/video/1");
    expect(asset.lastError).toMatch(/unsupported|invalid/i);
    expect(asset.warnings).toEqual(["Unsupported or invalid video URL"]);
  });

  test("creates a ready direct media url asset", async () => {
    const asset = await ingestVideoUrl("https://cdn.example.com/video.mp4");

    expect(asset.source).toBe("direct");
    expect(asset.inputType).toBe("url");
    expect(asset.ingestStatus).toBe("ready");
    expect(asset.needsUpload).toBe(false);
    expect(asset.metadataStatus).toBe("unavailable");
    expect(asset.transcriptStatus).toBe("unavailable");
    expect(asset.mediaStatus).toBe("ready");
    expect(asset.capabilities).toEqual({
      metadata: "unavailable",
      transcript: "unavailable",
      media: "ready",
    });
    expect(asset.originalUrl).toBe("https://cdn.example.com/video.mp4");
    expect(asset.platformMetadata?.playbackUrl).toBe("https://cdn.example.com/video.mp4");
    expect(asset.platformMetadata?.playbackKind).toBe("direct");
  });

  test("stores archive metadata supplied during url ingest", async () => {
    const asset = await ingestVideoUrl("https://cdn.example.com/video.mp4", {
      contentType: "game",
      domainKey: "game:valorant",
      domainLabel: "Valorant",
      reuseScope: "domain",
      tags: ["团战", "douyin"],
    });

    expect(asset).toMatchObject({
      contentType: "game",
      domainKey: "game:valorant",
      domainLabel: "Valorant",
      reuseScope: "domain",
      tags: ["团战", "douyin"],
    });
  });

  test("persists bilibili adapter capability states without overstating readiness", async () => {
    const bilibiliAdapter: SourceAdapter = {
      source: "bilibili",
      async acquire(input) {
        return {
          source: "bilibili",
          normalizedUrl: input.normalizedUrl,
          metadata: {
            title: "Bilibili demo",
          },
          capabilities: {
            metadata: "ready",
            transcript: "unavailable",
            media: "unavailable",
          },
          warnings: ["Public subtitles unavailable."],
        };
      },
    };
    const asset = await ingestVideoUrl("https://www.bilibili.com/video/BV1xx411c7mD", {}, {
      registry: createSourceAdapterRegistry([bilibiliAdapter]),
    });

    expect(asset).toMatchObject({
      source: "bilibili",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Bilibili demo",
      metadataStatus: "ready",
      transcriptStatus: "unavailable",
      mediaStatus: "unavailable",
      warnings: ["Public subtitles unavailable."],
      capabilities: {
        metadata: "ready",
        transcript: "unavailable",
        media: "unavailable",
      },
    });
    expect(asset.platformMetadata?.playbackUrl).toBeUndefined();
  });

  test("keeps ready-state adapter warnings out of lastError", async () => {
    const youtubeAdapter: SourceAdapter = {
      source: "youtube",
      async acquire(input) {
        return {
          source: "youtube",
          normalizedUrl: input.normalizedUrl,
          capabilities: {
            metadata: "ready",
            transcript: "unavailable",
            media: "unavailable",
          },
          warnings: ["Transcript fetch skipped."],
        };
      },
    };
    const asset = await ingestVideoUrl("https://www.youtube.com/watch?v=abc123", {}, {
      registry: createSourceAdapterRegistry([youtubeAdapter]),
    });

    expect(asset).toMatchObject({
      source: "youtube",
      ingestStatus: "ready",
      warnings: ["Transcript fetch skipped."],
    });
    expect(asset.lastError).toBeUndefined();
  });

  test("degrades adapter failures into stored asset states instead of throwing", async () => {
    const youtubeAdapter: SourceAdapter = {
      source: "youtube",
      async acquire() {
        throw new Error("Adapter outage.");
      },
    };
    const asset = await ingestVideoUrl("https://www.youtube.com/watch?v=abc123", {}, {
      registry: createSourceAdapterRegistry([youtubeAdapter]),
    });

    expect(asset).toMatchObject({
      source: "youtube",
      ingestStatus: "ready",
      needsUpload: false,
      metadataStatus: "failed",
      transcriptStatus: "failed",
      mediaStatus: "unavailable",
      warnings: ["Adapter outage."],
      capabilities: {
        metadata: "failed",
        transcript: "failed",
        media: "unavailable",
      },
    });
  });
});
