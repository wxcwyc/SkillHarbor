import { describe, expect, test, vi } from "vitest";

vi.mock("../../src/browser/lightpanda-client", () => ({
  extractPublicPageWithLightpanda: vi.fn(async (url: string) => ({
    requestedUrl: url,
    finalUrl: url,
    title: "Example title",
    summary: "Example summary",
    content: "Example content",
    links: [{ href: `${url}/child`, text: "Child" }]
  }))
}));

vi.mock("../../src/browser/crawl", () => ({
  executeCrawlPlan: vi.fn(async (plan: { seedUrl: string }) => ({
    plan,
    pages: [
      {
        url: plan.seedUrl,
        title: "Seed page",
        summary: "Seed summary",
        depth: 0
      }
    ],
    rows: [
      {
        title: "Seed page",
        url: plan.seedUrl,
        summary: "Seed summary"
      }
    ],
    export: {
      format: "table",
      content: "",
      columns: ["title", "url", "summary"],
      rows: [
        {
          title: "Seed page",
          url: plan.seedUrl,
          summary: "Seed summary"
        }
      ]
    },
    stats: {
      visited: 1,
      skipped: 0,
      errors: 0
    },
    errors: []
  }))
}));

describe("browser extract route", () => {
  test("rejects missing url", async () => {
    const { POST } = await import("../../app/api/browser/extract/route");
    const response = await POST(
      new Request("http://localhost/api/browser/extract", {
        method: "POST",
        body: JSON.stringify({})
      })
    );

    expect(response.status).toBe(400);
  });

  test("rejects non-http urls", async () => {
    const { POST } = await import("../../app/api/browser/extract/route");
    const response = await POST(
      new Request("http://localhost/api/browser/extract", {
        method: "POST",
        body: JSON.stringify({
          url: "file:///etc/passwd"
        })
      })
    );

    expect(response.status).toBe(400);
  });

  test("returns extracted browser payloads", async () => {
    const { POST } = await import("../../app/api/browser/extract/route");
    const response = await POST(
      new Request("http://localhost/api/browser/extract", {
        method: "POST",
        body: JSON.stringify({
          url: "https://example.com/page"
        })
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.title).toBe("Example title");
    expect(payload.links).toHaveLength(1);
  });

  test("executes crawl plans when a crawl payload is provided", async () => {
    const { POST } = await import("../../app/api/browser/extract/route");
    const response = await POST(
      new Request("http://localhost/api/browser/extract", {
        method: "POST",
        body: JSON.stringify({
          crawlPlan: {
            seedUrl: "https://example.com/start",
            goal: "抓取 docs 页面",
            sameDomainOnly: true,
            includePatterns: ["/docs"],
            excludePatterns: [],
            maxPages: 3,
            maxDepth: 1,
            outputFormat: "table",
            rowFields: ["title", "url", "summary"]
          }
        })
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.export.format).toBe("table");
    expect(payload.rows).toHaveLength(1);
  });

  test("rejects invalid crawl payloads", async () => {
    const { POST } = await import("../../app/api/browser/extract/route");
    const response = await POST(
      new Request("http://localhost/api/browser/extract", {
        method: "POST",
        body: JSON.stringify({
          crawlPlan: {
            seedUrl: "notaurl"
          }
        })
      })
    );

    expect(response.status).toBe(400);
  });
});
