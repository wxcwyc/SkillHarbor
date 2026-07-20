import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { VideoOpsJobWorkspace } from "../../src/ui/clip/video-ops-job-workspace";

vi.mock("../../src/ui/clip/video-editor", () => ({ VideoEditor: () => <div>editor</div> }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("VideoOpsJobWorkspace portrait flow", () => {
  test("opens the observable analysis console and settles it from the API result", async () => {
    let resolveAnalysis: ((response: Response) => void) | undefined;
    const analysisResponse = new Promise<Response>((resolve) => { resolveAnalysis = resolve; });
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = input.toString();
      if (url.includes("/api/video/assets?")) return Promise.resolve(new Response(JSON.stringify({
        asset: { source: "local", platformMetadata: { localVideoId: "local:1" } },
      }), { status: 200 }));
      if (url.includes("/api/video/jobs/job-progress/context")) return Promise.resolve(new Response(JSON.stringify({ context: null }), { status: 200 }));
      if (url.includes("/api/video/analysis/")) return Promise.resolve(new Response("{}", { status: 404 }));
      if (url.includes("/api/video/portraits?")) return Promise.resolve(new Response("{}", { status: 404 }));
      if (url === "/api/video/analyze") return analysisResponse;
      return Promise.resolve(new Response("{}", { status: 404 }));
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<VideoOpsJobWorkspace job={{
      id: "job-progress", sourceAssetIds: ["asset-1"], objective: "growth", targetPlatform: "douyin",
      contentType: "unknown", status: "pending", analysisBundleIds: [], portraitIds: [],
      clipAssetIds: [], planIds: [], renderResultIds: [], createdAt: "x", updatedAt: "x",
    }} assetId="asset-1" />);

    fireEvent.click(screen.getByRole("button", { name: "开始分析" }));
    expect(await screen.findByRole("complementary", { name: "分析控制" })).toBeInTheDocument();
    expect(await screen.findByRole("status", { name: "视频分析进度" })).toHaveTextContent("分析任务执行中");
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("分析请求已提交");

    resolveAnalysis?.(new Response(JSON.stringify({ bundle: {
      assetId: "asset-1",
      metadata: { source: "local", durationMs: 30_000 },
      signals: [{ kind: "audioPeak", startMs: 1_000, endMs: 2_000, score: 0.8 }],
      classification: { contentType: "game", confidence: 0.76, reasons: [] },
      riskSignals: [],
      createdAt: "2026-07-20T00:00:00.000Z",
    } }), { status: 200 }));

    await waitFor(() => expect(screen.getByRole("button", { name: "确认" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "分析" }));
    expect(screen.getByRole("status", { name: "视频分析进度" })).toHaveTextContent("内容理解完成");
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("分类 game，置信度 76%");
  });

  test("generates, displays, and confirms a portrait before strategy", async () => {
    const bundle = {
      assetId: "asset-1",
      metadata: { title: "Demo", durationMs: 30_000 },
      signals: [{ kind: "sceneChange", startMs: 2_000, endMs: 4_000, score: 0.8 }],
      classification: { contentType: "game", confidence: 0.8, reasons: [] },
      riskSignals: [],
      createdAt: "2026-07-20T00:00:00.000Z",
    };
    const portrait = {
      id: "portrait-1",
      status: "needs_confirmation",
      summary: "连续战斗场景",
      quality: 0.82,
      degradedReasons: [],
      timelineUnits: [{ id: "unit-1", startMs: 2_000, endMs: 4_000, summary: "战斗开始" }],
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url.includes("/api/video/assets?")) return new Response(JSON.stringify({
        asset: { source: "local", platformMetadata: { localVideoId: "local:1" } },
      }), { status: 200 });
      if (url.includes("/api/video/jobs/job-1/context") && (!init?.method || init.method === "GET")) return new Response(JSON.stringify({ context: null }), { status: 200 });
      if (url.includes("/api/video/jobs/job-1/context") && init?.method === "PATCH") return new Response(JSON.stringify({ context: {} }), { status: 200 });
      if (url.includes("/api/video/analysis/")) return new Response(JSON.stringify({ bundle }), { status: 200 });
      if (url.includes("/api/video/portraits?")) return new Response("{}", { status: 404 });
      if (url.includes("/api/video/jobs/")) return new Response(JSON.stringify({ job: {} }), { status: 200 });
      if (url === "/api/video/portraits" && init?.method === "POST") return new Response(JSON.stringify({ portrait }), { status: 200 });
      if (url.includes("/api/video/portraits/portrait-1")) return new Response(JSON.stringify({ portrait: { ...portrait, status: "confirmed" } }), { status: 200 });
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<VideoOpsJobWorkspace job={{
      id: "job-1", sourceAssetIds: ["asset-1"], objective: "growth", targetPlatform: "douyin",
      contentType: "game", status: "analyzed", analysisBundleIds: ["asset-1"], portraitIds: [],
      clipAssetIds: [], planIds: [], renderResultIds: [], createdAt: "x", updatedAt: "x",
    }} assetId="asset-1" />);

    expect(await screen.findByRole("region", { name: "视频预览" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "处理流程" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "任务资料" })).toBeInTheDocument();
    expect(screen.getByRole("main", { name: "阶段工作区" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "确认" })).not.toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "确认" }));
    expect(screen.getByRole("region", { name: "系统识别结果" })).toHaveTextContent("游戏");
    expect(screen.getByRole("meter", { name: "分类置信度" })).toHaveAttribute("value", "0.8");
    expect(screen.getByRole("region", { name: "补充视频上下文" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("具体实体"), { target: { value: "Kingdom Come: Deliverance" } });
    fireEvent.change(screen.getByLabelText("视频背景说明"), { target: { value: "无解说的中世纪 RPG 实机探索" } });
    fireEvent.change(screen.getByLabelText("可信资料"), { target: { value: "用户确认视频展示游戏世界氛围" } });
    fireEvent.change(screen.getByLabelText("可信资料 URL"), { target: { value: "https://example.com/official" } });
    fireEvent.click(await screen.findByRole("button", { name: "确认并生成画像" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/video/jobs/job-1/context",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({
          entityLabel: "Kingdom Come: Deliverance",
          backgroundText: "无解说的中世纪 RPG 实机探索",
          trustedText: "用户确认视频展示游戏世界氛围",
          trustedUrls: ["https://example.com/official"],
        }),
      }),
    ));
    expect(screen.getByRole("region", { name: "视频预览" })).toBeInTheDocument();
    expect(await screen.findByText("连续战斗场景")).toBeInTheDocument();
    expect(screen.getByText(/战斗开始/)).toBeInTheDocument();
    const player = await screen.findByLabelText("视频画像预览") as HTMLVideoElement;
    const play = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(player, "play", { value: play });
    fireEvent.click(screen.getByRole("button", { name: /战斗开始/ }));
    expect(player.currentTime).toBe(2);
    expect(play).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("画像摘要"), { target: { value: "用户修正后的摘要" } });
    fireEvent.click(screen.getByRole("button", { name: "确认画像" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/video/portraits/portrait-1",
      expect.objectContaining({ body: JSON.stringify({ action: "confirm", summary: "用户修正后的摘要" }) }),
    ));
    await waitFor(() => expect(screen.getByRole("button", { name: "运营策略" })).not.toBeDisabled());
  });
});
