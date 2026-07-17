import { describe, expect, test, vi } from "vitest";

import { createYoutubeOfficialTranscriptResolver } from "../../src/video/analysis/youtube-official-transcript";

describe("YouTube official transcript resolver", () => {
  test("stays disabled without an OAuth access token", async () => {
    const fetchImpl = vi.fn();
    const resolver = createYoutubeOfficialTranscriptResolver({
      getAccessToken: () => undefined,
      fetchImpl: fetchImpl as typeof fetch,
    });

    await expect(resolver("demo")).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("lists and downloads an editable caption track with OAuth", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.headers).toEqual({ Authorization: "Bearer oauth-token" });
      if (url.includes("/captions?")) {
        expect(url).not.toContain("key=");
        return new Response(JSON.stringify({
          items: [
            { id: "auto-track", etag: "auto-v1", snippet: { language: "en", trackKind: "ASR" } },
            { id: "manual-track", etag: "manual-v2", snippet: { language: "zh-CN", trackKind: "standard" } },
          ],
        }), { status: 200 });
      }
      expect(url).toContain("/captions/manual-track?tfmt=sbv");
      return new Response(
        "0:00:00.000,0:00:02.500\n第一句\n\n0:00:03.000,0:00:05.000\n第二句\n",
        { status: 200 },
      );
    });
    const resolver = createYoutubeOfficialTranscriptResolver({
      getAccessToken: () => "oauth-token",
      fetchImpl: fetchImpl as typeof fetch,
    });

    const result = await resolver("demo");

    expect(result).toMatchObject({
      provider: "youtube-official-oauth",
      version: "manual-v2",
      language: "zh-CN",
      trackKind: "manual",
      segments: [
        { startMs: 0, endMs: 2_500, text: "第一句" },
        { startMs: 3_000, endMs: 5_000, text: "第二句" },
      ],
    });
  });

  test("falls back when OAuth cannot access captions for the video", async () => {
    const resolver = createYoutubeOfficialTranscriptResolver({
      getAccessToken: () => "oauth-token",
      fetchImpl: async () => new Response("forbidden", { status: 403 }),
    });

    await expect(resolver("public-video")).resolves.toBeNull();
  });
});
