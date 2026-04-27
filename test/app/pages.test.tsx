import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import AdminSourcesPage from "../../app/admin/sources/page";
import AdminRunsPage from "../../app/admin/runs/page";
import ChatPage from "../../app/chat/page";
import SearchPage from "../../app/search/page";
import { ItemDetailView } from "../../src/ui/item-detail/item-detail-view";
import { SearchView } from "../../src/ui/search/search-view";

const originalFetch = global.fetch;

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;
  delete process.env.YOUTUBE_API_KEY;
  vi.restoreAllMocks();
});

describe("Task 7 pages", () => {
  test("renders the search page with real discovery results", async () => {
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
        ok: true,
        json: async () => ({
          items: [
            {
              id: {
                videoId: "abc123"
              },
              snippet: {
                title: "How to use Codex with GitHub",
                description: "Practical workflow video",
                channelTitle: "SkillHarbor",
                publishedAt: "2026-03-12T12:00:00Z"
              }
            }
          ]
        })
      }) as typeof fetch;

    render(
      await SearchPage({
        searchParams: Promise.resolve({
          q: "codex",
          topic: "all"
        })
      })
    );

    expect(
      screen.getByRole("heading", { name: "即时探索搜索" })
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue("codex")).toBeInTheDocument();
    expect(screen.getByText("microsoft/typescript")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /How to use Codex with GitHub/i })
    ).toHaveAttribute("href", "/youtube/abc123");
  });

  test("renders the chat page shell", async () => {
    render(await ChatPage());

    expect(screen.getByRole("heading", { name: "Chat Copilot" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "聊天输入框" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "发送任务" })).toBeInTheDocument();
  });

  test("keeps search page usable when youtube search fails", async () => {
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
    expect(
      screen.getByText("YouTube 暂时拒绝请求（403），请检查 key、权限或配额。")
    ).toBeInTheDocument();
  });

  test("renders the item detail page", () => {
    render(
      <ItemDetailView
        item={{
          id: "demo-item",
          kind: "skill",
          source: "github",
          title: "demo-item",
          url: "https://github.com/example/demo-item",
          analysisSource: "llm",
          valueProposition: "demo value",
          projectIdeas: ["场景一"],
          reasonsToWatch: ["理由一", "理由二", "理由三"],
          bestFor: ["工程师"],
          quickStart: ["pnpm add demo-item"],
          evidence: ["<em>demo evidence</em>", "</br>", "<span>demo evidence</span>"],
          metrics: {
            stars: 123,
            language: "TypeScript"
          }
        }}
        refreshHref="/item/demo-item?refresh=1"
      />
    );

    expect(
      screen.getByRole("heading", { name: "条目详情" })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "demo-item" })).toHaveAttribute(
      "href",
      "https://github.com/example/demo-item"
    );
    expect(screen.getByText("关键信号")).toBeInTheDocument();
    expect(screen.getByText("项目成熟度")).toBeInTheDocument();
    expect(screen.getByText("接入成本")).toBeInTheDocument();
    expect(screen.getByText("落地线索")).toBeInTheDocument();
    expect(screen.getByText("原始指标")).toBeInTheDocument();
    expect(
      screen.getByText("目前有 123 个 GitHub Stars，已经有早期采用者在关注这条路线。")
    ).toBeInTheDocument();
    expect(screen.getByText("主实现语言是 TypeScript，技术栈判断会更直接。")).toBeInTheDocument();
    expect(
      screen.getByText("可以直接从这一步开始验证：pnpm add demo-item")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "重新分析" })).toHaveAttribute(
      "href",
      "/item/demo-item?refresh=1"
    );
    expect(screen.getByText("GitHub Stars: 123")).toBeInTheDocument();
    expect(screen.getAllByText("demo evidence")).toHaveLength(1);
    expect(screen.queryByText("</br>")).not.toBeInTheDocument();
  });

  test("renders duplicate install steps without duplicate key warnings", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    render(
      <ItemDetailView
        item={{
          id: "demo-duplicate-steps",
          kind: "project",
          source: "github",
          title: "demo-duplicate-steps",
          url: "https://github.com/example/demo-duplicate-steps",
          analysisSource: "fallback",
          analysisWarning: "No LLM connection is available",
          valueProposition: "demo value",
          projectIdeas: ["场景一"],
          reasonsToWatch: ["理由一", "理由二", "理由三"],
          bestFor: ["工程师"],
          quickStart: ["./scripts/convert.sh", "./scripts/convert.sh"],
          evidence: ["demo evidence"],
          metrics: {}
        }}
        refreshHref="/item/demo-duplicate-steps?refresh=1"
      />
    );

    expect(screen.getAllByText("./scripts/convert.sh")).toHaveLength(2);
    expect(screen.getByText("当前展示的是规则化解析结果，不是大模型结构化分析。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "重新分析" })).toHaveAttribute(
      "href",
      "/item/demo-duplicate-steps?refresh=1"
    );
    expect(
      consoleError.mock.calls.some((call) =>
        call.some(
          (value) =>
            typeof value === "string" && value.includes("Encountered two children with the same key")
        )
      )
    ).toBe(false);
  });

  test("renders the source admin page", () => {
    render(<AdminSourcesPage />);

    expect(
      screen.getByRole("heading", { name: "来源管理" })
    ).toBeInTheDocument();
    expect(screen.getByText("默认来源")).toBeInTheDocument();
  });

  test("renders the run status page", () => {
    render(<AdminRunsPage />);

    expect(
      screen.getByRole("heading", { name: "运行状态" })
    ).toBeInTheDocument();
    expect(screen.getByText("最近探索任务")).toBeInTheDocument();
  });
});
