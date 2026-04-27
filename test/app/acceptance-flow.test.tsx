import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import SearchPage from "../../app/search/page";

const originalFetch = global.fetch;

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;
  delete process.env.YOUTUBE_API_KEY;
  vi.restoreAllMocks();
});

describe("acceptance flow", () => {
  test("supports the core internal discovery path", async () => {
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
      }) as typeof fetch;

    render(
      await SearchPage({
        searchParams: Promise.resolve({
          q: "codex",
          topic: "project"
        })
      })
    );

    expect(screen.getByRole("heading", { name: "即时探索搜索" })).toBeInTheDocument();
    expect(screen.getByText("microsoft/typescript")).toBeInTheDocument();
  });

  test("keeps search usable when model auth is unavailable", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: []
        })
      }) as typeof fetch;

    render(
      await SearchPage({
        searchParams: Promise.resolve({
          q: "codex",
          topic: "project"
        })
      })
    );

    expect(screen.getByText("没有找到结果")).toBeInTheDocument();
  });

  test("keeps search usable when youtube returns forbidden", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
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
        ok: false,
        status: 403
      }) as typeof fetch;

    render(
      await SearchPage({
        searchParams: Promise.resolve({
          q: "codex",
          topic: "all"
        })
      })
    );

    expect(screen.getAllByText("microsoft/typescript").length).toBeGreaterThan(0);
    expect(screen.getByText(/YouTube 暂时拒绝请求/)).toBeInTheDocument();
  });
});
