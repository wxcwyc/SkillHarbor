import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import HomePage from "../../app/page";

const originalFetch = global.fetch;

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;
  delete process.env.YOUTUBE_API_KEY;
  vi.restoreAllMocks();
});

describe("HomePage", () => {
  test("renders github trending, hot videos, and search entry", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => `
          <article class="Box-row">
            <h2><a href="/microsoft/typescript">microsoft / typescript</a></h2>
            <p>TypeScript is a language for application-scale JavaScript.</p>
            <span itemprop="programmingLanguage">TypeScript</span>
            <a href="/microsoft/typescript/stargazers">99,000</a>
          </article>
          <article class="Box-row">
            <h2><a href="/vercel/next.js">vercel / next.js</a></h2>
            <p>The React Framework.</p>
            <span itemprop="programmingLanguage">TypeScript</span>
            <a href="/vercel/next.js/stargazers">130,000</a>
          </article>
        `
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: {
                videoId: "hot001"
              },
              snippet: {
                title: "Top GitHub automation tools",
                description: "Trending automation picks",
                channelTitle: "Open Source Weekly",
                publishedAt: "2026-03-11T09:00:00Z"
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
              id: "hot001",
              snippet: {
                title: "Top GitHub automation tools",
                description: "Trending automation picks",
                channelTitle: "Open Source Weekly",
                publishedAt: "2026-03-11T09:00:00Z"
              },
              statistics: {
                viewCount: "45000",
                likeCount: "2000"
              }
            }
          ]
        })
      }) as typeof fetch;

    render(await HomePage({}));

    expect(
      screen.getByRole("heading", { name: "SkillHarbor" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "GitHub 榜单" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "YouTube AI 热门" })
    ).toBeInTheDocument();
    expect(screen.getByText("microsoft/typescript")).toBeInTheDocument();
    expect(screen.getByText("vercel/next.js")).toBeInTheDocument();
    expect(screen.getByText("当前展示 2 个 GitHub Trending 条目")).toBeInTheDocument();
  });

  test("keeps homepage usable when youtube hot videos fail", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => `
          <article class="Box-row">
            <h2><a href="/microsoft/typescript">microsoft / typescript</a></h2>
            <p>TypeScript is a language for application-scale JavaScript.</p>
            <span itemprop="programmingLanguage">TypeScript</span>
            <a href="/microsoft/typescript/stargazers">99,000</a>
          </article>
        `
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 403
      }) as typeof fetch;

    render(await HomePage({}));

    expect(screen.getAllByText("microsoft/typescript").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("tab", { name: "YouTube AI 热门" }));
    expect(
      screen.getByText("YouTube 暂时拒绝请求（403），请检查 key、权限或配额。")
    ).toBeInTheDocument();
  });

  test("supports github trending period selection", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => `
          <article class="Box-row">
            <h2><a href="/microsoft/typescript">microsoft / typescript</a></h2>
            <p>TypeScript is a language for application-scale JavaScript.</p>
            <span itemprop="programmingLanguage">TypeScript</span>
            <a href="/microsoft/typescript/stargazers">99,000</a>
          </article>
        `
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: []
        })
      }) as typeof fetch;

    render(
      await HomePage({
        searchParams: Promise.resolve({
          since: "weekly"
        })
      } as never)
    );

    expect(global.fetch).toHaveBeenCalledWith(
      "https://github.com/trending?since=weekly",
      expect.anything()
    );
  });

  test("switches to youtube tab without sharing the github list area", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => `
          <article class="Box-row">
            <h2><a href="/microsoft/typescript">microsoft / typescript</a></h2>
            <p>TypeScript is a language for application-scale JavaScript.</p>
            <span itemprop="programmingLanguage">TypeScript</span>
            <a href="/microsoft/typescript/stargazers">99,000</a>
          </article>
        `
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: {
                videoId: "hot001"
              },
              snippet: {
                title: "Top GitHub automation tools",
                description: "Trending automation picks",
                channelTitle: "Open Source Weekly",
                publishedAt: "2026-03-11T09:00:00Z"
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
              id: "hot001",
              snippet: {
                title: "Top GitHub automation tools",
                description: "Trending automation picks",
                channelTitle: "Open Source Weekly",
                publishedAt: "2026-03-11T09:00:00Z"
              },
              statistics: {
                viewCount: "45000",
                likeCount: "2000"
              }
            }
          ]
        })
      }) as typeof fetch;

    render(await HomePage({}));

    fireEvent.click(screen.getByRole("tab", { name: "YouTube AI 热门" }));

    expect(screen.getByText("Top GitHub automation tools")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Top GitHub automation tools/i })
    ).toHaveAttribute("href", "/youtube/hot001");
    expect(
      screen.getByText("当前展示 1 个 AI 相关近 30 天热视频（按播放与点赞综合排序）")
    ).toBeInTheDocument();
  });
});
