import { afterEach, describe, expect, test, vi } from "vitest";

import { GET as getHome } from "../../app/api/discovery/home/route";
import { GET as getSearch } from "../../app/api/discovery/search/route";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("discovery api routes", () => {
  test("home api returns github trending and hot videos", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => `
          <article class="Box-row">
            <h2><a href="/microsoft/typescript">microsoft / typescript</a></h2>
            <p>TypeScript is a language for application-scale JavaScript.</p>
            <span itemprop="programmingLanguage">TypeScript</span>
            <a href="/microsoft/typescript/stargazers">99,000</a>
          </article>
        `
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: {
                videoId: "hot001"
              },
              snippet: {
                title: "Top GitHub automation tools",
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
                title: "Top GitHub automation tools",
                description: "Trending automation picks",
                channelTitle: "Open Source Weekly",
                publishedAt: "2026-03-11T09:00:00Z"
              },
              statistics: {
                viewCount: "45000",
                likeCount: "2000"
              }
            }
          ]
        })
      }) as typeof fetch;

    const response = await getHome();
    const payload = (await response.json()) as {
      trending: Array<{ source: string }>;
      videos: Array<{ source: string }>;
    };

    expect(payload.trending).toHaveLength(1);
    expect(payload.videos).toHaveLength(1);
    expect(payload.trending[0]?.source).toBe("github");
    expect(payload.videos[0]?.source).toBe("youtube");
  });

  test("search api returns normalized mixed results for all topic", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: 1,
              full_name: "microsoft/typescript",
              html_url: "https://github.com/microsoft/typescript",
              description: "TypeScript is a language for application-scale JavaScript.",
              stargazers_count: 99000,
              language: "TypeScript",
              updated_at: "2026-03-12T12:00:00Z"
            }
          ]
        })
      })
      .mockResolvedValueOnce({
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

    const response = await getSearch(
      new Request("http://localhost/api/discovery/search?q=codex&topic=all")
    );
    const payload = (await response.json()) as {
      results: Array<{ source: string }>;
    };

    expect(payload.results).toHaveLength(2);
    expect(payload.results.map((item) => item.source)).toEqual(["github", "youtube"]);
  });

  test("search api rejects missing query", async () => {
    const response = await getSearch(
      new Request("http://localhost/api/discovery/search")
    );

    expect(response.status).toBe(400);
  });
});
