import { describe, expect, test, vi } from "vitest";

vi.mock("../../src/discovery/browser", () => ({
  extractBrowserDiscoveryResult: vi.fn(async (url: string) => ({
    items: [
      {
        id: "browser:https%3A%2F%2Fexample.com%2Farticle",
        kind: "page",
        source: "browser",
        title: "Example article",
        url,
        summary: "Browser extracted summary",
        recommendationReason: "Browser extracted reason",
        meta: ["example.com", "1 links"],
        metrics: {
          links: 1
        }
      }
    ],
    error: null
  })),
  isUrlQuery: vi.fn((value: string) => value.startsWith("http"))
}));

describe("browser search route", () => {
  test("returns browser extraction results when q is a url", async () => {
    const { GET } = await import("../../app/api/discovery/search/route");
    const response = await GET(
      new Request("http://localhost/api/discovery/search?q=https://example.com/article&topic=all")
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.results).toHaveLength(1);
    expect(payload.results[0]?.source).toBe("browser");
    expect(payload.results[0]?.title).toBe("Example article");
  });
});
