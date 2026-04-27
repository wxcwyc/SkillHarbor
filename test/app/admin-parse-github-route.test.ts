import { describe, expect, test, vi } from "vitest";

const { loadItemDetail } = vi.hoisted(() => ({
  loadItemDetail: vi.fn()
}));

vi.mock("../../src/discovery/item-detail", () => ({
  loadItemDetail
}));

describe("admin parse github route", () => {
  test("parses github input and stores detail through loadItemDetail", async () => {
    loadItemDetail.mockResolvedValue({
      id: "github:vercel/next.js",
      kind: "project",
      source: "github",
      title: "vercel/next.js",
      url: "https://github.com/vercel/next.js",
      analysisSource: "llm",
      valueProposition: "demo",
      projectIdeas: [],
      reasonsToWatch: [],
      bestFor: [],
      quickStart: [],
      evidence: [],
      metrics: {}
    });

    const { POST } = await import("../../app/api/admin/sources/parse-github/route");
    const response = await POST(
      new Request("http://localhost/api/admin/sources/parse-github", {
        method: "POST",
        body: JSON.stringify({
          input: "https://github.com/vercel/next.js"
        })
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(loadItemDetail).toHaveBeenCalledWith("github:vercel/next.js", {
      forceRefresh: true,
      cacheFallback: true
    });
  });

  test("rejects invalid github input", async () => {
    const { POST } = await import("../../app/api/admin/sources/parse-github/route");
    const response = await POST(
      new Request("http://localhost/api/admin/sources/parse-github", {
        method: "POST",
        body: JSON.stringify({
          input: "https://gitlab.com/vercel/next.js"
        })
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("GitHub");
  });
});
