import { describe, expect, test, vi } from "vitest";

import { analyzeSeedPage, executeCrawlPlan } from "../../src/browser/crawl";
import type { BrowserExtractResult } from "../../src/browser/types";

function makePage(input: Partial<BrowserExtractResult> & Pick<BrowserExtractResult, "finalUrl">) {
  return {
    requestedUrl: input.requestedUrl ?? input.finalUrl,
    finalUrl: input.finalUrl,
    title: input.title ?? "",
    summary: input.summary ?? "",
    content: input.content ?? "",
    links: input.links ?? []
  } satisfies BrowserExtractResult;
}

describe("analyzeSeedPage", () => {
  test("groups same-domain child links and suggests crawl targets", () => {
    const analysis = analyzeSeedPage(
      makePage({
        finalUrl: "https://example.com/start",
        title: "Docs Home",
        summary: "Seed page",
        links: [
          { href: "https://example.com/docs/getting-started", text: "Getting started" },
          { href: "https://example.com/docs/api", text: "API" },
          { href: "https://example.com/blog/release-1", text: "Release 1" },
          { href: "https://external.example.org/news", text: "News" }
        ]
      })
    );

    expect(analysis.linkGroups.map((group) => group.hrefPattern)).toContain("/docs");
    expect(analysis.linkGroups.map((group) => group.hrefPattern)).toContain("/blog");
    expect(analysis.suggestedQuestions.some((question) => question.includes("输出"))).toBe(true);
    expect(analysis.suggestedTargets[0]?.hrefPattern).toBe("/docs");
  });
});

describe("executeCrawlPlan", () => {
  test("respects maxPages, maxDepth, same-domain rules, and dedupes normalized urls", async () => {
    const pages = new Map<string, BrowserExtractResult>([
      [
        "https://example.com/start",
        makePage({
          finalUrl: "https://example.com/start",
          title: "Start",
          summary: "Seed",
          links: [
            { href: "https://example.com/docs/a", text: "A" },
            { href: "https://example.com/docs/a#intro", text: "A intro" },
            { href: "https://example.com/docs/b", text: "B" },
            { href: "https://external.example.org/docs/c", text: "External" }
          ]
        })
      ],
      [
        "https://example.com/docs/a",
        makePage({
          finalUrl: "https://example.com/docs/a",
          title: "Doc A",
          summary: "A summary",
          links: [{ href: "https://example.com/docs/deep", text: "Deep" }]
        })
      ],
      [
        "https://example.com/docs/b",
        makePage({
          finalUrl: "https://example.com/docs/b",
          title: "Doc B",
          summary: "B summary",
          links: []
        })
      ],
      [
        "https://example.com/docs/deep",
        makePage({
          finalUrl: "https://example.com/docs/deep",
          title: "Deep",
          summary: "Deep summary",
          links: []
        })
      ]
    ]);

    const extractPage = vi.fn(async (url: string) => {
      const page = pages.get(url);
      if (!page) {
        throw new Error(`Missing page for ${url}`);
      }

      return page;
    });

    const result = await executeCrawlPlan(
      {
        seedUrl: "https://example.com/start",
        goal: "抓取 docs 页面",
        sameDomainOnly: true,
        includePatterns: ["/docs"],
        excludePatterns: [],
        maxPages: 3,
        maxDepth: 1,
        outputFormat: "table",
        rowFields: ["title", "url", "summary"]
      },
      {
        extractPage
      }
    );

    expect(extractPage).toHaveBeenCalledTimes(3);
    expect(result.pages.map((page) => page.url)).toEqual([
      "https://example.com/start",
      "https://example.com/docs/a",
      "https://example.com/docs/b"
    ]);
    expect(result.rows).toEqual([
      {
        summary: "Seed",
        title: "Start",
        url: "https://example.com/start"
      },
      {
        summary: "A summary",
        title: "Doc A",
        url: "https://example.com/docs/a"
      },
      {
        summary: "B summary",
        title: "Doc B",
        url: "https://example.com/docs/b"
      }
    ]);
    expect(result.export.format).toBe("table");
    expect(result.export.columns).toEqual(["title", "url", "summary"]);
    expect(result.stats.skipped).toBeGreaterThanOrEqual(2);
  });

  test("builds json export payloads", async () => {
    const result = await executeCrawlPlan(
      {
        seedUrl: "https://example.com/start",
        goal: "导出 json",
        sameDomainOnly: true,
        includePatterns: [],
        excludePatterns: [],
        maxPages: 1,
        maxDepth: 0,
        outputFormat: "json",
        rowFields: ["title", "url"]
      },
      {
        extractPage: async () =>
          makePage({
            finalUrl: "https://example.com/start",
            title: "Start",
            summary: "Seed",
            content: "Body",
            links: []
          })
      }
    );

    expect(result.export.format).toBe("json");
    expect(result.export.content).toContain('"title": "Start"');
    expect(result.export.content).toContain('"url": "https://example.com/start"');
  });
});
