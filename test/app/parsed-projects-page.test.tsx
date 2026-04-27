import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const { listParsedGithubProjects } = vi.hoisted(() => ({
  listParsedGithubProjects: vi.fn()
}));

vi.mock("../../src/rankings/item-detail-store", () => ({
  listParsedGithubProjects
}));

import ParsedProjectsPage from "../../app/projects/page";

afterEach(() => {
  cleanup();
  listParsedGithubProjects.mockReset();
  vi.restoreAllMocks();
});

describe("parsed projects page", () => {
  test("renders parsed github projects sorted by stars and linked to detail pages", async () => {
    listParsedGithubProjects.mockResolvedValue({
      items: [
        {
          itemId: "github:vercel/next.js",
          title: "vercel/next.js",
          url: "https://github.com/vercel/next.js",
          analysisSource: "llm",
          valueProposition: "React framework with production SSR defaults.",
          stars: 130000,
          language: "TypeScript",
          projectType: "Web App",
          cachedAt: "2026-04-02T04:00:00.000Z",
          sourceUpdatedAt: "2026-04-01T00:00:00.000Z",
          sourcePushedAt: "2026-04-01T00:00:00.000Z"
        },
        {
          itemId: "github:openai/openai-node",
          title: "openai/openai-node",
          url: "https://github.com/openai/openai-node",
          analysisSource: "fallback",
          valueProposition: "Official JS SDK for OpenAI APIs.",
          stars: 12000,
          language: "TypeScript",
          projectType: "Library",
          cachedAt: "2026-04-02T04:00:00.000Z",
          sourceUpdatedAt: "2026-04-01T00:00:00.000Z",
          sourcePushedAt: "2026-04-01T00:00:00.000Z"
        }
      ],
      page: 1,
      pageSize: 24,
      total: 2,
      totalPages: 1,
      availableLanguages: ["TypeScript", "Go"],
      availableProjectTypes: ["Library", "Web App"],
      appliedLanguage: undefined,
      appliedProjectType: undefined
    });

    render(
      await ParsedProjectsPage({
        searchParams: Promise.resolve({})
      })
    );

    expect(listParsedGithubProjects).toHaveBeenCalledWith({
      page: 1,
      pageSize: 24,
      language: undefined,
      projectType: undefined
    });
    expect(screen.getByRole("heading", { name: "解析项目库" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "数据概览" })).toBeInTheDocument();
    expect(screen.getByText("vercel/next.js")).toBeInTheDocument();
    expect(screen.getByText("openai/openai-node")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /vercel\/next\.js/i })).toHaveAttribute(
      "href",
      "/item/github%3Avercel%2Fnext.js"
    );
    expect(screen.getByText("共 2 个已解析项目，当前第 1 / 1 页。")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "查看解析详情" })).toHaveLength(2);
  });

  test("forwards filter query params to backend list function", async () => {
    listParsedGithubProjects.mockResolvedValue({
      items: [],
      page: 2,
      pageSize: 24,
      total: 0,
      totalPages: 1,
      availableLanguages: ["TypeScript"],
      availableProjectTypes: ["Web App"],
      appliedLanguage: "TypeScript",
      appliedProjectType: "Web App"
    });

    render(
      await ParsedProjectsPage({
        searchParams: Promise.resolve({
          page: "2",
          language: "TypeScript",
          type: "Web App"
        })
      })
    );

    expect(listParsedGithubProjects).toHaveBeenCalledWith({
      page: 2,
      pageSize: 24,
      language: "TypeScript",
      projectType: "Web App"
    });
    expect(screen.getByText("当前筛选：TypeScript / Web App")).toBeInTheDocument();
    expect(screen.getByText("当前筛选为空")).toBeInTheDocument();
  });
});
