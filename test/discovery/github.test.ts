import { afterEach, describe, expect, test, vi } from "vitest";

import {
  fetchGithubTrending,
  parseGithubTrendingHtml,
  searchGithubRepositories
} from "../../src/discovery/github";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("github discovery service", () => {
  test("parses github trending html into ranked repository cards", () => {
    const cards = parseGithubTrendingHtml(`
      <article class="Box-row">
        <h2>
          <a href="/microsoft/typescript">
            microsoft / typescript
          </a>
        </h2>
        <p>TypeScript is a language for application-scale JavaScript.</p>
        <span itemprop="programmingLanguage">TypeScript</span>
        <a href="/microsoft/typescript/stargazers">99,000</a>
      </article>
      <article class="Box-row">
        <h2>
          <a href="/vercel/next.js">vercel / next.js</a>
        </h2>
        <p>The React Framework</p>
        <span itemprop="programmingLanguage">TypeScript</span>
        <a href="/vercel/next.js/stargazers">120,000</a>
      </article>
    `);

    expect(cards).toHaveLength(2);
    expect(cards[0]?.title).toBe("microsoft/typescript");
    expect(cards[0]?.url).toBe("https://github.com/microsoft/typescript");
    expect(cards[0]?.meta).toContain("Rank 1");
    expect(cards[0]?.metrics.stars).toBe(99000);
  });

  test("fetches github trending from the real page and normalizes cards", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => `
        <article class="Box-row">
          <h2><a href="/microsoft/typescript">microsoft / typescript</a></h2>
          <p>TypeScript is a language for application-scale JavaScript.</p>
          <span itemprop="programmingLanguage">TypeScript</span>
          <a href="/microsoft/typescript/stargazers">99,000</a>
        </article>
      `
    }) as typeof fetch;

    const cards = await fetchGithubTrending();

    expect(global.fetch).toHaveBeenCalledWith(
      "https://github.com/trending?since=daily",
      expect.objectContaining({
        headers: expect.objectContaining({
          Accept: expect.stringContaining("text/html")
        })
      })
    );
    expect(cards[0]?.source).toBe("github");
    expect(cards[0]?.kind).toBe("project");
  });

  test("normalizes github repository search api results", async () => {
    global.fetch = vi.fn().mockResolvedValue({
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
    }) as typeof fetch;

    const cards = await searchGithubRepositories("typescript");

    expect(cards).toHaveLength(1);
    expect(cards[0]?.title).toBe("microsoft/typescript");
    expect(cards[0]?.meta).toContain("TypeScript");
    expect(cards[0]?.metrics.stars).toBe(99000);
  });
});
