import { describe, expect, it, vi } from "vitest";

import { createYouTubeMediaResolver } from "../../src/video/materialization/resolvers/youtube";

describe("YouTube materialization resolver", () => {
  it("converts extractor metadata into ephemeral common media data", async () => {
    const inspect = vi.fn().mockResolvedValue({
      duration: 65.25,
      formats: [
        { url: "https://cdn.example/video", protocol: "https", vcodec: "avc1", acodec: "none", height: 720 },
        { url: "https://cdn.example/audio", protocol: "https", vcodec: "none", acodec: "mp4a" },
      ],
    });
    const resolver = createYouTubeMediaResolver({ inspect });

    await expect(resolver.resolve({
      id: "asset-1",
      source: "youtube",
      originalUrl: "https://www.youtube.com/watch?v=owned",
    })).resolves.toMatchObject({
      source: "youtube",
      sourceUrl: "https://www.youtube.com/watch?v=owned",
      protocol: "progressive",
      durationMs: 65_250,
      videoStreams: [{ url: "https://cdn.example/video", height: 720 }],
      audioStreams: [{ url: "https://cdn.example/audio" }],
    });
  });

  it.each([
    "https://example.com/watch?v=owned",
    "file:///tmp/video.mp4",
    "http://127.0.0.1/video",
  ])("rejects non-YouTube input %s without invoking the extractor", async (originalUrl) => {
    const inspect = vi.fn();
    const resolver = createYouTubeMediaResolver({ inspect });

    await expect(resolver.resolve({ id: "asset-1", source: "youtube", originalUrl }))
      .rejects.toThrow("invalid_youtube_url");
    expect(inspect).not.toHaveBeenCalled();
  });

  it("rejects metadata without a finite duration", async () => {
    const resolver = createYouTubeMediaResolver({
      inspect: vi.fn().mockResolvedValue({ duration: null, formats: [] }),
    });

    await expect(resolver.resolve({
      id: "asset-1",
      source: "youtube",
      originalUrl: "https://youtu.be/owned",
    })).rejects.toThrow("youtube_duration_unavailable");
  });
});
