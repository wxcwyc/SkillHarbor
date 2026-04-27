import React from "react";
import { render, screen } from "@testing-library/react";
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
        meta: ["example.com", "2 links"],
        metrics: {
          links: 2
        }
      }
    ],
    error: null
  })),
  isUrlQuery: vi.fn((value: string) => value.startsWith("http"))
}));

describe("browser search page", () => {
  test("renders browser extraction results for pasted urls", async () => {
    const SearchPage = (await import("../../app/search/page")).default;

    render(
      await SearchPage({
        searchParams: Promise.resolve({
          q: "https://example.com/article",
          topic: "all"
        })
      })
    );

    expect(screen.getByText("Example article")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Example article/i })).toHaveAttribute(
      "href",
      "https://example.com/article"
    );
  });
});
