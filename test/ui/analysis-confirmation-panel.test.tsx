import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { AnalysisConfirmationPanel } from "../../src/ui/clip/analysis-confirmation-panel";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AnalysisConfirmationPanel", () => {
  test("shows classification reasons and confirms a selected entity candidate", async () => {
    const fetchMock = vi.mocked(fetch);
    const onConfirmationChange = vi.fn();
    const onConfirmed = vi.fn();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      analysisId: "analysis_1",
      classification: {
        contentType: "game",
        confidence: 0.86,
        objective: "growth",
        reasons: ["标题和画面出现 Valorant"],
        selectedProfileId: "game",
      },
      candidates: [{
        candidateId: "candidate:valorant",
        label: "Valorant",
        entityType: "game",
        confidence: 0.91,
        sourceKinds: ["title", "ocr"],
        evidence: [{ kind: "title", text: "Valorant ranked match", weight: 4 }],
      }],
      information: {
        summary: "残局反杀与结果展示",
        transcriptSegments: 4,
        meaningfulTranscriptSegments: 3,
        visualCandidates: 6,
        validatedVisualEvents: 1,
        keyEvents: 1,
        supportingContext: 1,
        entityReferenceSources: 1,
        llmModel: "gpt-5.4",
        needsReview: true,
        degradedReason: "llm_output_partially_validated",
      },
      confirmation: null,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      confirmation: { entity: { label: "Valorant" }, reuseScope: "entity" },
      entityProfile: { canonicalName: "Valorant" },
    }), { status: 200, headers: { "content-type": "application/json" } }));

    render(<AnalysisConfirmationPanel analysisId="analysis_1" onConfirmationChange={onConfirmationChange} onConfirmed={onConfirmed} analysisBundle={{
      assetId: "video_asset_1",
      metadata: { title: "Valorant", durationMs: 60_000, source: "local" },
      signals: [{ kind: "sceneChange", startMs: 10_000, endMs: 11_000, score: 0.8 }],
      analysisPartitions: [
        { id: "partition_1", startMs: 0, endMs: 30_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "completed" },
        { id: "partition_2", startMs: 30_000, endMs: 60_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "failed" },
      ],
      localEventObservations: [{
        id: "event_1",
        eventCandidateId: "candidate_1",
        partitionId: "partition_1",
        startMs: 10_000,
        peakMs: 12_000,
        endMs: 15_000,
        subject: "玩家",
        action: "在低血量时连续反击",
        result: "完成三连击杀",
        evidenceIds: ["frame_1", "transcript_1"],
        frameReferences: [{ timestampMs: 12_000, role: "peak", evidenceIds: ["frame_1"] }],
        confidence: 0.72,
        uncertainty: ["无法确认对手段位"],
      }],
      globalUnderstanding: {
        status: "needs_review",
        theme: "残局反杀与结果展示",
        contentStructure: ["危机", "反击", "结果"],
        entities: ["玩家"],
        keyEventIds: ["event_1"],
        climaxEventId: "event_1",
        ending: "三连击杀结果",
        valueOpportunities: ["高冲突开场"],
        missingContext: ["对局模式未知"],
        risks: [],
        evidenceIds: ["frame_1", "transcript_1"],
        confidence: 0.82,
      },
      classification: { contentType: "game", confidence: 0.86, reasons: ["标题和画面出现 Valorant"] },
      riskSignals: [],
      createdAt: "2026-07-22T00:00:00.000Z",
    }} />);

    expect(await screen.findByText("标题和画面出现 Valorant")).toBeInTheDocument();
    expect(screen.getAllByText("残局反杀与结果展示")).toHaveLength(1);
    expect(screen.getByText(/LLM gpt-5.4/)).toBeInTheDocument();
    expect(screen.getByText(/字幕片段 4 段/)).toBeInTheDocument();
    expect(screen.getByText(/有效语义 3 段/)).toBeInTheDocument();
    expect(screen.getByText(/视觉候选 6 个/)).toBeInTheDocument();
    expect(screen.getByText(/有效事件 1 个/)).toBeInTheDocument();
    expect(screen.getByText(/分析资料 1 条/)).toBeInTheDocument();
    expect(screen.getByText(/实体参考 1 条/)).toBeInTheDocument();
    expect(screen.getByText(/部分结果需要人工复核/)).toBeInTheDocument();
    expect(screen.getByText(/标题.*画面文字/)).toBeInTheDocument();
    expect(screen.getByText("代表事件")).toBeInTheDocument();
    expect(screen.getByText("事实识别可信度 82%")).toBeInTheDocument();
    expect(screen.getByText(/识别可信度 72% · 待核对/)).toBeInTheDocument();
    expect(screen.getByText("高冲突开场")).toBeInTheDocument();
    expect(screen.getByText(/在低血量时连续反击/)).toBeInTheDocument();
    expect(screen.getByText("结果：完成三连击杀")).toBeInTheDocument();
    expect(screen.getByText(/无法确认对手段位/)).toBeInTheDocument();
    expect(screen.getByText(/画面帧 1/)).toBeInTheDocument();
    expect(screen.getByText(/缺失时段 0:30-1:00/)).toBeInTheDocument();
    expect(onConfirmed).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认视频信息" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenLastCalledWith(
        "/api/video/analyses/analysis_1/confirmation",
        expect.objectContaining({ method: "PATCH" }),
      );
    });
    const body = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string);
    expect(body.entity).toEqual(expect.objectContaining({
      candidateId: "candidate:valorant",
      label: "Valorant",
      entityType: "game",
    }));
    expect(await screen.findByText("已确认 Valorant")).toBeInTheDocument();
    expect(onConfirmed).toHaveBeenCalledWith(expect.objectContaining({
      entity: { label: "Valorant" },
    }));
  });

  test("restores an existing confirmation without treating it as a new user confirmation", async () => {
    const onConfirmationChange = vi.fn();
    const onConfirmed = vi.fn();
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      analysisId: "analysis_existing",
      classification: {
        contentType: "game",
        confidence: 0.9,
        reasons: ["已确认游戏内容"],
      },
      candidates: [{
        candidateId: "candidate:bellwright",
        label: "颂钟长鸣",
        entityType: "game",
        confidence: 0.9,
        sourceKinds: ["supporting_context"],
      }],
      confirmation: {
        entity: { label: "颂钟长鸣" },
        reuseScope: "entity",
      },
    }), { status: 200, headers: { "content-type": "application/json" } }));

    render(
      <AnalysisConfirmationPanel
        analysisId="analysis_existing"
        onConfirmationChange={onConfirmationChange}
        onConfirmed={onConfirmed}
      />,
    );

    expect(await screen.findByText("已确认 颂钟长鸣")).toBeInTheDocument();
    expect(onConfirmationChange).toHaveBeenLastCalledWith(expect.objectContaining({
      entity: { label: "颂钟长鸣" },
    }));
    expect(onConfirmed).not.toHaveBeenCalled();
  });

  test("derives the entity type when the user corrects the content type", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify({
        analysisId: "analysis_2",
        classification: {
          contentType: "unknown",
          confidence: 0.4,
          objective: "growth",
          reasons: ["证据不足"],
          selectedProfileId: "generic",
        },
        candidates: [],
        confirmation: null,
      }), { status: 200, headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        confirmation: { entity: { label: "王者荣耀" }, reuseScope: "asset" },
        entityProfile: { canonicalName: "王者荣耀" },
      }), { status: 200, headers: { "content-type": "application/json" } }));

    render(<AnalysisConfirmationPanel analysisId="analysis_2" />);
    const name = await screen.findByLabelText("对象名称");
    fireEvent.change(screen.getByLabelText("内容分类"), { target: { value: "game" } });
    expect(screen.getByLabelText("对象类型")).toHaveValue("game");
    fireEvent.change(name, { target: { value: "王者荣耀" } });
    fireEvent.click(screen.getByRole("button", { name: "确认视频信息" }));

    expect(await screen.findByText("已确认 王者荣耀")).toBeInTheDocument();
  });

  test("prefills a supporting-source candidate without confirming it", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      analysisId: "analysis_3",
      classification: {
        contentType: "game",
        confidence: 0.8,
        reasons: ["游戏画面"],
      },
      candidates: [{
        candidateId: "candidate:bellwright",
        label: "Bellwright",
        entityType: "game",
        confidence: 0.74,
        sourceKinds: ["supporting_context"],
      }],
      confirmation: null,
    }), { status: 200, headers: { "content-type": "application/json" } }));

    render(<AnalysisConfirmationPanel analysisId="analysis_3" />);

    expect(await screen.findByText("Bellwright")).toBeInTheDocument();
    expect(screen.getByLabelText("对象名称")).toHaveValue("Bellwright");
    expect(screen.getByLabelText("对象类型")).toHaveValue("game");
    expect(screen.getByRole("radio")).toBeChecked();
    expect(screen.getByText("待确认")).toBeInTheDocument();
    expect(screen.getByText(/资料候选/)).toBeInTheDocument();
    expect(screen.getByText(/画面尚未独立验证/)).toBeInTheDocument();
  });

  test("derives the initial entity type when no candidate is available", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      analysisId: "analysis_4",
      classification: {
        contentType: "game",
        confidence: 0.78,
        reasons: ["视频证据命中关键词：游戏角色"],
      },
      candidates: [],
      confirmation: null,
    }), { status: 200, headers: { "content-type": "application/json" } }));

    render(<AnalysisConfirmationPanel analysisId="analysis_4" />);

    expect(await screen.findByLabelText("对象类型")).toHaveValue("game");
    expect(screen.getByLabelText("对象名称")).toHaveValue("");
    expect(screen.getByRole("button", { name: "确认视频信息" })).toBeDisabled();
  });
});
