import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { VideoAnalysisProgress } from "../../src/ui/clip/video-analysis-progress";

afterEach(cleanup);

describe("VideoAnalysisProgress", () => {
  test("shows an honest indeterminate state while the analysis request is running", () => {
    render(<VideoAnalysisProgress state="running" assetId="asset-1" startedAt={Date.now()} bundle={null} />);

    expect(screen.getByRole("status", { name: "视频分析进度" })).toHaveTextContent("分析任务执行中");
    expect(screen.getByText(/等待分析服务返回实际结果/)).toBeInTheDocument();
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("分析请求已提交");
  });

  test("settles capability stages from the returned analysis bundle", () => {
    render(<VideoAnalysisProgress state="done" assetId="asset-1" startedAt={Date.now() - 1200} bundle={{
      assetId: "asset-1",
      metadata: { title: "Demo", durationMs: 30_000, source: "local" },
      transcriptText: "这是一段字幕",
      signals: [
        { kind: "transcript", startMs: 0, endMs: 3_000, score: 0.8 },
        { kind: "sceneChange", startMs: 2_000, endMs: 2_500, score: 0.7 },
      ],
      classification: { contentType: "game", confidence: 0.82, reasons: [] },
      riskSignals: [],
      createdAt: "2026-07-20T00:00:00.000Z",
    }} />);

    expect(screen.getByRole("status", { name: "视频分析进度" })).toHaveTextContent("内容理解完成");
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("字幕 / ASR 可用");
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("未检测到 OCR 或视觉摘要");
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("分类 game，置信度 82%");
  });
});
