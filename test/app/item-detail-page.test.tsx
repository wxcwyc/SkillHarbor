import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import ItemDetailPage from "../../app/item/[id]/page";

const originalFetch = global.fetch;

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;
  delete process.env.YOUTUBE_API_KEY;
  vi.restoreAllMocks();
});

describe("item detail page", () => {
  test("renders enriched github item detail with install guidance", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          full_name: "microsoft/typescript",
          html_url: "https://github.com/microsoft/typescript",
          description: "TypeScript is a language for application-scale JavaScript.",
          stargazers_count: 99000,
          language: "TypeScript"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          content: Buffer.from("# TypeScript\n\n## Installation\n\n```bash\npnpm add typescript\n```\n\n## Usage\n\nRun `tsc --init`.").toString("base64"),
          encoding: "base64"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ([
          { name: "package.json", type: "file" },
          { name: "README.md", type: "file" },
          { name: "src", type: "dir" }
        ])
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          content: Buffer.from(
            JSON.stringify({
              name: "typescript",
              scripts: {
                build: "tsc -b"
              }
            })
          ).toString("base64"),
          encoding: "base64"
        })
      }) as typeof fetch;

    render(
      await ItemDetailPage({
        params: Promise.resolve({
          id: "github:microsoft/typescript"
        }),
        searchParams: Promise.resolve({})
      })
    );

    expect(screen.getByRole("link", { name: "microsoft/typescript" })).toHaveAttribute(
      "href",
      "https://github.com/microsoft/typescript"
    );
    expect(screen.getAllByText("pnpm add typescript")).toHaveLength(1);
    expect(screen.getByText("可以做出的东西")).toBeInTheDocument();
    expect(screen.getByText("最快开始方式")).toBeInTheDocument();
    expect(screen.getByText("项目成熟度")).toBeInTheDocument();
    expect(screen.getByText("接入成本")).toBeInTheDocument();
    expect(screen.getByText("落地线索")).toBeInTheDocument();
  });

  test("renders youtube item detail with viewing guidance", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [
          {
            id: "abc123",
            snippet: {
              title: "How to use Codex with GitHub",
              description: "Practical workflow video",
              channelTitle: "SkillHarbor",
              publishedAt: "2026-03-12T12:00:00Z"
            },
            statistics: {
              viewCount: "42000"
            }
          }
        ]
      })
    }) as typeof fetch;

    render(
      await ItemDetailPage({
        params: Promise.resolve({
          id: "youtube:abc123"
        }),
        searchParams: Promise.resolve({})
      })
    );

    expect(screen.getByText("How to use Codex with GitHub")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "一句话价值" })).toBeInTheDocument();
    expect(
      screen.getByText("先看视频前 3 到 5 分钟，确认它是否覆盖你当前想解决的问题。")
    ).toBeInTheDocument();
  });

  test("renders related practical videos for github project detail", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          full_name: "vercel/next.js",
          html_url: "https://github.com/vercel/next.js",
          description: "The React Framework.",
          stargazers_count: 130000,
          language: "TypeScript"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          content: Buffer.from("# Next.js\n\n## Installation\n\n```bash\npnpm add next\n```").toString(
            "base64"
          ),
          encoding: "base64"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ([
          { name: "package.json", type: "file" },
          { name: "README.md", type: "file" }
        ])
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          content: Buffer.from(
            JSON.stringify({
              name: "next",
              scripts: {
                dev: "next dev"
              }
            })
          ).toString("base64"),
          encoding: "base64"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: {
                videoId: "yt-related-1"
              },
              snippet: {
                title: "Next.js 15 full tutorial",
                description: "Build and deploy a production app",
                channelTitle: "Build Fast",
                publishedAt: "2026-03-15T10:00:00Z"
              }
            }
          ]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: "yt-related-1",
              snippet: {
                title: "Next.js 15 full tutorial",
                description: "Build and deploy a production app",
                channelTitle: "Build Fast",
                publishedAt: "2026-03-15T10:00:00Z"
              },
              statistics: {
                viewCount: "185000",
                likeCount: "7300"
              }
            }
          ]
        })
      }) as typeof fetch;

    render(
      await ItemDetailPage({
        params: Promise.resolve({
          id: "github:vercel/next.js"
        }),
        searchParams: Promise.resolve({})
      })
    );

    expect(screen.getByRole("heading", { name: "相关实战视频" })).toBeInTheDocument();
    expect(screen.getByText("Next.js 15 full tutorial")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Next.js 15 full tutorial/i })).toHaveAttribute(
      "href",
      "/youtube/yt-related-1"
    );
  });
});
