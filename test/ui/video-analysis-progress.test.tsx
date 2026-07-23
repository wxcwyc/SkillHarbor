import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { VideoAnalysisProgress } from "../../src/ui/clip/video-analysis-progress";

afterEach(cleanup);

describe("VideoAnalysisProgress", () => {
  test("shows persisted pre-partition stage progress instead of a generic wait", () => {
    render(<VideoAnalysisProgress
      assetId="video_asset_stage"
      state="running"
      startedAt={Date.now() - 1_500}
      bundle={{
        assetId: "video_asset_stage",
        metadata: { source: "local" },
        signals: [],
        classification: { contentType: "unknown", confidence: 0, reasons: [] },
        riskSignals: [],
        stageCosts: {
          technical_probe: { status: "completed", inputSize: 1, cacheHit: false, costUnits: 0, provider: "ffprobe" },
          transcript_acquisition: { status: "running", inputSize: 0, cacheHit: false, costUnits: 0 },
        },
        createdAt: "2026-07-22T00:00:00.000Z",
      }}
    />);

    expect(screen.queryByText("WAIT  等待分析服务返回实际结果")).not.toBeInTheDocument();
    expect(screen.getByText("媒体探测").parentElement).toHaveTextContent("完成");
    expect(screen.getByText("字幕获取").parentElement).toHaveTextContent("处理中");
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent(/PROBE\s+媒体信息与编码探测完成 · ffprobe/);
  });

  test("shows an honest indeterminate state while the analysis request is running", () => {
    render(<VideoAnalysisProgress state="running" assetId="asset-1" startedAt={Date.now()} bundle={null} />);

    expect(screen.getByRole("status", { name: "视频分析进度" })).toHaveTextContent("分析任务执行中");
    expect(screen.getByText(/等待分析服务返回实际结果/)).toBeInTheDocument();
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("分析请求已提交");
  });

  test("shows persisted partition and event progress while analysis is still running", () => {
    render(<VideoAnalysisProgress state="running" assetId="asset-1" startedAt={Date.now() - 1200} bundle={{
      assetId: "asset-1",
      metadata: { durationMs: 90_000, source: "local" },
      signals: [{ kind: "sceneChange", startMs: 10_000, endMs: 10_500, score: 0.8 }],
      analysisPartitions: [
        { id: "partition_1", startMs: 0, endMs: 30_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "completed" },
        { id: "partition_2", startMs: 30_000, endMs: 60_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "running" },
        { id: "partition_3", startMs: 60_000, endMs: 90_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "pending" },
      ],
      eventCandidates: [{
        id: "candidate_1", partitionId: "partition_1", startMs: 8_000, peakMs: 10_000, endMs: 12_000,
        score: 0.8, signalScores: { motion: 0.8 }, reasons: ["motion"], evidenceIds: ["frame_1"],
      }],
      localEventObservations: [{
        id: "event_1", eventCandidateId: "candidate_1", partitionId: "partition_1",
        startMs: 8_000, peakMs: 10_000, endMs: 12_000, subject: "玩家", action: "完成反击", result: "获胜",
        evidenceIds: ["frame_1"], frameReferences: [{ timestampMs: 10_000, role: "peak", evidenceIds: ["frame_1"] }],
        confidence: 0.88, uncertainty: [],
      }],
      classification: { contentType: "game", confidence: 0.82, reasons: [] },
      riskSignals: [],
      stageCosts: {
        technical_probe: { status: "completed", inputSize: 1, cacheHit: false, costUnits: 0, provider: "ffprobe" },
        partitioning: { status: "running", inputSize: 3, cacheHit: false, costUnits: 0 },
      },
      createdAt: "2026-07-22T00:00:00.000Z",
    }} />);

    expect(screen.getByText("分区处理").parentElement).toHaveTextContent("1/3");
    expect(screen.getByText("局部事件理解").parentElement).toHaveTextContent("1/1");
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("媒体信息与编码探测完成 · ffprobe");
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("已完成 1/3 个视频时段");
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("识别 1/1 个候选事件");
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

  test("shows event-level progress, collapsed diagnostics, and retry for missing partitions", () => {
    const onRetry = vi.fn();
    render(<VideoAnalysisProgress state="done" assetId="asset-1" startedAt={Date.now() - 1200} onRetry={onRetry} bundle={{
      assetId: "asset-1",
      metadata: { title: "Demo", durationMs: 90_000, source: "local" },
      signals: [{ kind: "sceneChange", startMs: 2_000, endMs: 2_500, score: 0.7 }],
      analysisPartitions: [
        { id: "partition_1", startMs: 0, endMs: 30_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "completed" },
        { id: "partition_2", startMs: 30_000, endMs: 60_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "completed" },
        { id: "partition_3", startMs: 60_000, endMs: 90_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "failed" },
      ],
      eventCandidates: Array.from({ length: 8 }, (_, index) => ({
        id: `candidate_${index}`,
        partitionId: index < 4 ? "partition_1" : "partition_2",
        startMs: index * 1_000,
        peakMs: index * 1_000 + 500,
        endMs: index * 1_000 + 900,
        score: 0.8,
        signalScores: { motion: 0.8 },
        reasons: ["motion"],
        evidenceIds: [`frame_${index}`] as [string, ...string[]],
      })),
      localEventObservations: Array.from({ length: 3 }, (_, index) => ({
        id: `event_${index}`,
        eventCandidateId: `candidate_${index}`,
        partitionId: "partition_1",
        startMs: index * 1_000,
        peakMs: index * 1_000 + 500,
        endMs: index * 1_000 + 900,
        subject: "玩家",
        action: "完成关键操作",
        result: "获得胜利",
        evidenceIds: [`frame_${index}`] as [string, ...string[]],
        frameReferences: [{ timestampMs: index * 1_000 + 500, role: "peak", evidenceIds: [`frame_${index}`] as [string, ...string[]] }],
        confidence: 0.8,
        uncertainty: [],
      })),
      globalUnderstanding: {
        status: "completed",
        theme: "逆风翻盘",
        contentStructure: ["危机", "反击", "胜利"],
        entities: ["玩家"],
        keyEventIds: ["event_0"],
        valueOpportunities: ["结果证明"],
        missingContext: [],
        risks: [],
        evidenceIds: ["frame_0"],
        confidence: 0.8,
      },
      classification: { contentType: "game", confidence: 0.82, reasons: [] },
      riskSignals: [],
      degradedReasons: ["partition_failures"],
      createdAt: "2026-07-20T00:00:00.000Z",
    }} />);

    expect(screen.getByText("分区处理").parentElement).toHaveTextContent("2/3");
    expect(screen.getByText("局部事件理解").parentElement).toHaveTextContent("3/8");
    expect(screen.getByText("全局内容理解").parentElement).toHaveTextContent("逆风翻盘");
    expect(screen.getByRole("log", { name: "分析活动日志" })).toHaveTextContent("识别 3/8 个候选事件");
    expect(screen.getByText("sceneChange").closest("details")).not.toHaveAttribute("open");
    expect(screen.getByRole("alert")).toHaveTextContent("1 个分区分析失败");
    fireEvent.click(screen.getByRole("button", { name: "重试缺失时段" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
