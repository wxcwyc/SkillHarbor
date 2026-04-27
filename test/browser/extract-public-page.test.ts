import { describe, expect, test } from "vitest";

import { normalizeExtractedPage } from "../../src/browser/extract-public-page";

describe("normalizeExtractedPage", () => {
  test("prefers metadata summary and resolves relative links against the final url", () => {
    const result = normalizeExtractedPage({
      requestedUrl: "https://example.com/start",
      finalUrl: "https://example.com/articles/lightpanda",
      title: "Lightpanda Deep Dive",
      description: "Fast public page extraction with a lightweight browser runtime.",
      textChunks: [
        "Lightpanda executes page scripts before dumping the DOM.",
        "SkillHarbor can reuse that output for structured extraction."
      ],
      links: [
        { href: "/pricing", text: "Pricing" },
        { href: "https://docs.example.com/guide", text: "Guide" },
        { href: "   ", text: "Empty" }
      ]
    });

    expect(result.summary).toBe(
      "Fast public page extraction with a lightweight browser runtime."
    );
    expect(result.content).toContain("Lightpanda executes page scripts");
    expect(result.links).toEqual([
      { href: "https://example.com/pricing", text: "Pricing" },
      { href: "https://docs.example.com/guide", text: "Guide" }
    ]);
  });

  test("falls back to trimmed body text when metadata summary is missing", () => {
    const result = normalizeExtractedPage({
      requestedUrl: "https://example.com/post",
      finalUrl: "https://example.com/post",
      title: "Untitled",
      textChunks: [
        "",
        "  This page explains how to use Lightpanda with SkillHarbor for public scraping.  ",
        "It also shows how to keep browser runtime management outside the app process."
      ],
      links: []
    });

    expect(result.summary).toBe(
      "This page explains how to use Lightpanda with SkillHarbor for public scraping."
    );
    expect(result.content).toBe(
      "This page explains how to use Lightpanda with SkillHarbor for public scraping.\n\nIt also shows how to keep browser runtime management outside the app process."
    );
  });

  test("keeps the requested url when final url is missing", () => {
    const result = normalizeExtractedPage({
      requestedUrl: "https://example.com/raw",
      title: "Raw Page",
      textChunks: ["Body copy."],
      links: [{ href: "#section", text: "Jump" }]
    });

    expect(result.finalUrl).toBe("https://example.com/raw");
    expect(result.links).toEqual([{ href: "https://example.com/raw#section", text: "Jump" }]);
  });
});
