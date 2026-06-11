import { beforeEach, describe, expect, test } from "vitest";
import { __resetVideoAssetStoreForTests } from "../../src/video/asset-store";
import { ingestVideoUrl } from "../../src/video/ingest";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("ingestVideoUrl", () => {
  test("creates a ready youtube url asset with platform id", async () => {
    const asset = await ingestVideoUrl(" https://www.youtube.com/watch?v=abc123&t=30s ");

    expect(asset.source).toBe("youtube");
    expect(asset.inputType).toBe("url");
    expect(asset.ingestStatus).toBe("ready");
    expect(asset.needsUpload).toBe(false);
    expect(asset.originalUrl).toBe("https://www.youtube.com/watch?v=abc123&t=30s");
    expect(asset.platformMetadata?.normalizedUrl).toBe(
      "https://www.youtube.com/watch?v=abc123&t=30s",
    );
    expect(asset.platformVideoId).toBe("abc123");
  });

  test("marks restricted douyin urls as needs upload", async () => {
    const asset = await ingestVideoUrl("https://v.douyin.com/abc123/");

    expect(asset.source).toBe("douyin");
    expect(asset.inputType).toBe("url");
    expect(asset.ingestStatus).toBe("needs_upload");
    expect(asset.needsUpload).toBe(true);
    expect(asset.originalUrl).toBe("https://v.douyin.com/abc123/");
    expect(asset.platformMetadata?.normalizedUrl).toBe("https://v.douyin.com/abc123/");
    expect(asset.lastError).toContain("Upload the source video");
  });

  test("marks unknown urls as failed", async () => {
    const asset = await ingestVideoUrl("https://example.com/video/1");

    expect(asset.source).toBe("unknown");
    expect(asset.inputType).toBe("url");
    expect(asset.ingestStatus).toBe("failed");
    expect(asset.needsUpload).toBe(false);
    expect(asset.originalUrl).toBe("https://example.com/video/1");
    expect(asset.platformMetadata?.normalizedUrl).toBe("https://example.com/video/1");
    expect(asset.lastError).toMatch(/unsupported|invalid/i);
  });

  test("creates a ready direct media url asset", async () => {
    const asset = await ingestVideoUrl("https://cdn.example.com/video.mp4");

    expect(asset.source).toBe("direct");
    expect(asset.inputType).toBe("url");
    expect(asset.ingestStatus).toBe("ready");
    expect(asset.needsUpload).toBe(false);
    expect(asset.originalUrl).toBe("https://cdn.example.com/video.mp4");
    expect(asset.platformMetadata?.playbackUrl).toBe("https://cdn.example.com/video.mp4");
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
});
