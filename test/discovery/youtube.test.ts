import { afterEach, describe, expect, test, vi } from "vitest";
import type { DiscoveryCard } from "../../src/discovery/types";

const enrichYoutubeCardSummariesMock = vi.fn(
  async (cards: DiscoveryCard[], _options?: { context?: "search" | "hot" | "related" }) => cards
);

vi.mock("../../src/discovery/youtube-summary-cli", () => ({
  enrichYoutubeCardSummaries: (
    cards: DiscoveryCard[],
    options?: { context?: "search" | "hot" | "related" }
  ) => enrichYoutubeCardSummariesMock(cards, options)
}));

import {
  fetchYoutubeHotVideos,
  fetchYoutubeProjectRelatedVideos,
  searchYoutubeVideos
} from "../../src/discovery/youtube";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
  enrichYoutubeCardSummariesMock.mockReset();
  enrichYoutubeCardSummariesMock.mockImplementation(async (cards: DiscoveryCard[]) => cards);
});

describe("youtube discovery service", () => {
  test("normalizes youtube search results into discovery cards", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [
          {
            id: {
              videoId: "abc123"
            },
            snippet: {
              title: "How to use Codex with GitHub",
              description: "Practical workflow video",
              channelTitle: "SkillHarbor",
              publishedAt: "2026-03-12T12:00:00Z"
            }
          }
        ]
      })
    }) as typeof fetch;

    const cards = await searchYoutubeVideos("codex github");

    expect(cards).toHaveLength(1);
    expect(cards[0]?.kind).toBe("video");
    expect(cards[0]?.url).toBe("https://www.youtube.com/watch?v=abc123");
    expect(cards[0]?.meta).toContain("SkillHarbor");
  });

  test("fetches ai hot videos in the recent window and normalizes cards", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: {
                videoId: "hot001"
              },
              snippet: {
                title: "Top AI automation tools",
                description: "Trending automation picks",
                channelTitle: "Open Source Weekly",
                publishedAt: "2026-03-11T09:00:00Z"
              }
            }
          ]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: "hot001",
              snippet: {
                title: "Top AI automation tools",
                description: "Trending automation picks",
                channelTitle: "Open Source Weekly",
                publishedAt: "2026-03-11T09:00:00Z"
              },
              statistics: {
                viewCount: "45000",
                likeCount: "2800"
              }
            }
          ]
        })
      }) as typeof fetch;

    const cards = await fetchYoutubeHotVideos();

    expect(cards).toHaveLength(1);
    expect(cards[0]?.metrics.views).toBe(45000);
    expect(cards[0]?.metrics.likes).toBe(2800);
    expect(cards[0]?.recommendationReason).toContain("近 30 天");
  });

  test("fetches project related practical videos", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: {
                videoId: "related001"
              },
              snippet: {
                title: "Next.js project walkthrough",
                description: "Build and deploy a full app",
                channelTitle: "Build Fast",
                publishedAt: "2026-03-05T10:00:00Z"
              }
            }
          ]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: "related001",
              snippet: {
                title: "Next.js project walkthrough",
                description: "Build and deploy a full app",
                channelTitle: "Build Fast",
                publishedAt: "2026-03-05T10:00:00Z"
              },
              statistics: {
                viewCount: "120000",
                likeCount: "4300"
              }
            }
          ]
        })
      }) as typeof fetch;

    const cards = await fetchYoutubeProjectRelatedVideos("vercel/next.js");

    expect(cards).toHaveLength(1);
    expect(cards[0]?.metrics.views).toBe(120000);
    expect(cards[0]?.recommendationReason).toContain("实战");
  });

  test("falls back to title-based fact excerpt when video description is missing", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: {
                videoId: "missing-desc-1"
              },
              snippet: {
                title: "I made ChatGPT count to 1 million",
                channelTitle: "Nick Wilkins",
                publishedAt: "2026-03-12T10:00:00Z"
              }
            }
          ]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: "missing-desc-1",
              snippet: {
                title: "I made ChatGPT count to 1 million",
                channelTitle: "Nick Wilkins",
                publishedAt: "2026-03-12T10:00:00Z"
              },
              statistics: {
                viewCount: "23719465",
                likeCount: "581638"
              }
            }
          ]
        })
      }) as typeof fetch;

    const cards = await fetchYoutubeHotVideos();

    expect(cards[0]?.summary).toContain("视频标题：I made ChatGPT count to 1 million");
    expect(cards[0]?.summary).not.toContain("Nick Wilkins 的内容方向");
  });

  test("uses summarize-cli enriched summary when adapter returns one", async () => {
    enrichYoutubeCardSummariesMock.mockImplementationOnce(async (cards: DiscoveryCard[]) =>
      cards.map((card, index) =>
        index === 0
          ? {
              ...card,
              summary:
                "结论：值得优先看。关键信息：这条视频覆盖了从问题定义到实际操作步骤。来源：https://www.youtube.com/watch?v=hot001"
            }
          : card
      )
    );

    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: {
                videoId: "hot001"
              },
              snippet: {
                title: "Top AI automation tools",
                description: "Trending automation picks",
                channelTitle: "Open Source Weekly",
                publishedAt: "2026-03-11T09:00:00Z"
              }
            }
          ]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: "hot001",
              snippet: {
                title: "Top AI automation tools",
                description: "Trending automation picks",
                channelTitle: "Open Source Weekly",
                publishedAt: "2026-03-11T09:00:00Z"
              },
              statistics: {
                viewCount: "45000",
                likeCount: "2800"
              }
            }
          ]
        })
      }) as typeof fetch;

    const cards = await fetchYoutubeHotVideos();

    expect(cards[0]?.summary).toContain("值得优先看");
    expect(enrichYoutubeCardSummariesMock).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ context: "hot" })
    );
  });
});
