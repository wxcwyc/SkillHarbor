import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { VideoEditor } from "../../src/ui/clip/video-editor";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("VideoEditor", () => {
  test("renders iframe playback for generic assets marked with iframe playbackKind", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/video/assets?assetId=video_asset_iframe") {
        return new Response(
          JSON.stringify({
            asset: {
              id: "video_asset_iframe",
              source: "youtube",
              originalUrl: "https://www.youtube.com/watch?v=abc123",
              platformMetadata: {
                playbackUrl: "https://www.youtube.com/embed/abc123",
                playbackKind: "iframe"
              }
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_iframe") {
        return new Response(JSON.stringify({ clipAssets: [] }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      if (url === "/api/video/plans?assetId=video_asset_iframe") {
        return new Response(JSON.stringify({ plans: [] }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      if (url.startsWith("/api/video/evidence?")) {
        return new Response(JSON.stringify({ evidence: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor videoId="video_asset_iframe" />);

    const preview = await screen.findByTitle("video_asset_iframe");
    expect(preview.tagName).toBe("IFRAME");
    expect(preview).toHaveAttribute("src", "https://www.youtube.com/embed/abc123");
    expect(screen.queryByLabelText("视频预览")).not.toBeInTheDocument();
  });

  test("routes generic video assets through VideoOps APIs instead of YouTube highlight APIs", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/video/assets?assetId=video_asset_123") {
        return new Response(
          JSON.stringify({
            asset: {
              id: "video_asset_123",
              source: "direct",
              originalUrl: "https://cdn.example.com/demo.mp4",
              platformMetadata: { playbackUrl: "https://cdn.example.com/demo.mp4" }
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/clip-assets?assetId=video_asset_123") {
        return new Response(
          JSON.stringify({
            clipAssets: [
              {
                id: "clip_asset_old",
                title: "历史沉淀片段",
                role: "hook",
                startMs: 1000,
                endMs: 5000,
                reason: "历史高转化片段"
              }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/plans?assetId=video_asset_123") {
        return new Response(
          JSON.stringify({
            plans: [{ id: "edit_plan_old", clips: [] }]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/analyses/analysis_1/confirmation") {
        return new Response(JSON.stringify({
          analysisId: "analysis_1",
          classification: { contentType: "game", confidence: 0.8, objective: "growth", reasons: ["游戏画面"], selectedProfileId: "game" },
          candidates: [],
          confirmation: { entity: { label: "Valorant" }, reuseScope: "entity" },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "/api/video/portraits?jobId=videoops_job_123") {
        return new Response(JSON.stringify({ portraits: [{
          id: "portrait_1",
          version: 1,
          status: "confirmed",
          summary: "一段包含关键操作的游戏视频",
          structure: ["开场", "关键操作", "结果"],
          timelineUnits: [],
          valueMap: [{ dimension: "hook", score: 0.8 }],
          integrityConstraints: [],
          risks: [],
          quality: { score: 0.8, completeness: 0.8, timedEvidenceCoverage: 0.8 },
          degradedReasons: [],
          generation: { mode: "deterministic" },
        }] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.startsWith("/api/video/evidence?")) {
        return new Response(JSON.stringify({ evidence: [] }), { status: 200 });
      }
      if (url === "/api/video/analyze") {
        return new Response(
          JSON.stringify({
            bundle: {
              id: "analysis_1",
              assetId: "video_asset_123",
              metadata: { durationMs: 60_000, source: "local" },
              signals: [],
              classification: { contentType: "game", confidence: 0.8, reasons: [] },
              riskSignals: [],
              createdAt: "2026-06-08T00:00:00.000Z"
            },
            job: { id: "videoops_job_123" }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/edit-plan") {
        const requestBody = JSON.parse((init?.body as string) || "{}") as { fallbackMode?: string };
        if (requestBody.fallbackMode !== "uniform_summary") {
          return new Response(
            JSON.stringify({
              plan: {
                id: "edit_plan_review",
                status: "needs_review",
                needsReviewReason: "no_timed_candidates",
                clips: []
              },
              clipAssets: []
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({
            plan: {
              id: "edit_plan_1",
              status: "ready",
              clips: [
                {
                  id: "clip_1",
                  title: "通用视频片段 1",
                  startMs: 0,
                  endMs: 12_000,
                  enabled: true
                }
              ]
            },
            clipAssets: [
              {
                id: "clip_asset_1",
                title: "通用视频片段 1",
                role: "hook",
                startMs: 0,
                endMs: 12000,
                reason: "适合开头"
              }
            ]
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/render") {
        return new Response(
          JSON.stringify({ outputPath: "/tmp/output.mp4" }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor videoId="video_asset_123" initialJobId="videoops_job_123" initialAnalysisId="analysis_1" />);

    await Promise.resolve();
    expect(fetchMock.mock.calls.map(([input]) => input.toString()).join("\n")).not.toContain(
      "/api/youtube/highlights"
    );
    expect(screen.getByText("通用视频资产")).toBeInTheDocument();
    expect(await screen.findByLabelText("视频预览")).toHaveAttribute(
      "src",
      "https://cdn.example.com/demo.mp4"
    );
    expect(screen.getByRole("link", { name: "素材库" })).toHaveAttribute("href", "/clip/library");
    expect(screen.getByRole("complementary", { name: "剪辑片段" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "剪辑设置" })).toBeInTheDocument();
    expect(await screen.findByText("历史沉淀片段")).toBeInTheDocument();

    const generateButton = await screen.findByRole("button", { name: "生成剪辑方案" });
    fireEvent.click(generateButton);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/video/edit-plan", expect.objectContaining({ method: "POST" }));
    });
    expect(fetchMock.mock.calls.some(([input]) => input.toString() === "/api/video/analyze")).toBe(false);
    expect(await screen.findByRole("region", { name: "分析确认" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "可信资料" })).toBeInTheDocument();
    const firstPlanRequest = JSON.parse(fetchMock.mock.calls.find(([input]) => input.toString() === "/api/video/edit-plan")?.[1]?.body as string);
    expect(firstPlanRequest).toEqual(
      expect.objectContaining({
        objective: "growth",
        jobId: "videoops_job_123",
        targetPlatform: "douyin"
      })
    );
    expect(firstPlanRequest).not.toHaveProperty("bundle");
    expect(fetchMock.mock.calls.map(([input]) => input.toString()).join("\n")).not.toContain(
      "/api/youtube/highlights"
    );
    expect(await screen.findByText(/未发现可定位的可靠候选/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "均匀摘要切片" }));
    await waitFor(() => {
      const requests = fetchMock.mock.calls
        .filter(([input]) => input.toString() === "/api/video/edit-plan")
        .map(([, init]) => JSON.parse(init?.body as string));
      expect(requests).toContainEqual(expect.objectContaining({ fallbackMode: "uniform_summary" }));
    });
    await waitFor(() => {
      expect(screen.getAllByText("通用视频片段 1").length).toBeGreaterThan(0);
    });
    expect(screen.getByText("已沉淀素材")).toBeInTheDocument();
    expect(screen.getAllByText("通用视频片段 1").length).toBeGreaterThan(1);

    expect(screen.getByText("历史方案")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "导出 MP4" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/video/render",
        expect.objectContaining({ method: "POST" })
      );
    });
    expect(await screen.findByText(/已输出/)).toBeInTheDocument();
  });
});
