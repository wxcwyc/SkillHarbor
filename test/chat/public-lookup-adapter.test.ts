import { describe, expect, test, vi } from "vitest";

import { createBrowserPublicLookupAdapter } from "../../src/chat/adapters/public-lookup-adapter";

describe("public lookup adapter", () => {
  test("prefers llm-planned candidate urls over static source rules when planning succeeds", async () => {
    const extractPublicPage = vi.fn(async (url: string) => ({
      requestedUrl: url,
      finalUrl: url,
      title: "SteamDB Charts",
      summary: "SteamDB charts",
      content: "Charts",
      links: [
        {
          href: "https://steamdb.info/charts/",
          text: "SteamDB Charts"
        }
      ]
    }));
    const planLookup = vi.fn(async () => ({
      strategy: "candidate_urls" as const,
      candidateUrls: ["https://steamdb.info/charts/"]
    }));

    const adapter = createBrowserPublicLookupAdapter({
      extractPublicPage,
      planLookup
    });

    const result = await adapter.execute({
      query: "Steam 热销榜"
    });

    expect(planLookup).toHaveBeenCalledWith("Steam 热销榜");
    expect(extractPublicPage).toHaveBeenCalledWith("https://steamdb.info/charts/");
    expect(result.items[0]?.source).toBe("steamdb.info");
  });

  test("falls back to search when a direct steam page looks like a sign-in wall", async () => {
    const extractPublicPage = vi.fn(async (url: string) => {
      if (url === "https://store.steampowered.com/charts/topsellers/") {
        return {
          requestedUrl: url,
          finalUrl: url,
          title: "Sign in",
          summary: "Please sign in to continue.",
          content: "Sign in",
          links: [
            {
              href: "https://store.steampowered.com/login/",
              text: "Sign in"
            }
          ]
        };
      }

      return {
        requestedUrl: url,
        finalUrl: url,
        title: "Bing Search",
        summary: "Steam 热销榜搜索结果。",
        content: "Search results",
        links: [
          {
            href: "https://store.steampowered.com/charts/topsellers/",
            text: "Top selling and top played games across Steam",
            summary: "Steam charts"
          },
          {
            href: "https://steamdb.info/",
            text: "SteamDB Charts",
            summary: "SteamDB charts"
          }
        ]
      };
    });

    const adapter = createBrowserPublicLookupAdapter({
      extractPublicPage
    });

    const result = await adapter.execute({
      query: "Steam 热销榜"
    });

    expect(extractPublicPage).toHaveBeenNthCalledWith(1, "https://store.steampowered.com/charts/topsellers/");
    expect(extractPublicPage).toHaveBeenNthCalledWith(
      2,
      "https://www.bing.com/search?q=site%3Astore.steampowered.com%20Steam%20%E7%83%AD%E9%94%80%E6%A6%9C"
    );
    expect(result.items[0]?.title).toContain("Top selling");
  });
});
