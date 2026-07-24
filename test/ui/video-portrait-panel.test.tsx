import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { VideoPortraitPanel } from "../../src/ui/clip/video-portrait-panel";

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function portrait(status: "needs_review" | "needs_confirmation" | "confirmed" | "stale" = "needs_confirmation") {
  const value = {
    id: "video_portrait_1",
    version: 1,
    status,
    summary: "视频讲解了关键操作并展示结果。",
    structure: ["问题", "操作", "结果"],
    operationalAssessment: {
      suitableUses: ["操作证明", "结果展示"],
      unsuitableUses: ["纯情绪混剪"],
    },
    timelineUnits: [
      {
        id: "unit_1",
        sourceAssetId: "video_asset_1",
        startMs: 2_000,
        endMs: 8_000,
        role: "proof",
        summary: "关键操作",
        evidenceIds: ["evidence_1"],
        contentTags: ["玩法演示"],
        eventTags: ["操作完成"],
        emotionTags: [],
        operationalTags: ["结果证明"],
        useScores: { highlight: 0.78, hook: 0.62, proof: 0.9, payoff: 0.7, conversion: 0.55, context: 0.48 },
        bestUse: "用作操作结果证明",
        notGoodFor: ["纯情绪开场"],
        editHint: "保留操作前提和结果画面",
      },
      {
        id: "unit_2",
        sourceAssetId: "video_asset_1",
        startMs: 12_000,
        endMs: 18_000,
        role: "context",
        summary: "普通赶路",
        evidenceIds: ["evidence_2"],
        contentTags: ["环境展示"],
        eventTags: [],
        emotionTags: [],
        operationalTags: [],
        useScores: { highlight: 0.12, hook: 0.18, proof: 0.2, payoff: 0.1, conversion: 0.08, context: 0.3 },
        bestUse: "作为短暂过渡",
        notGoodFor: ["高能开场"],
        editHint: "非必要时删除",
      },
    ],
    valueMap: [{ dimension: "utility", score: 0.86, evidenceIds: ["evidence_1"] }],
    clipOpportunities: [],
    integrityConstraints: ["保留操作前置条件"],
    risks: ["不要省略安全提示"],
    quality: { score: 0.8, completeness: 0.9, timedEvidenceCoverage: 1 },
    degradedReasons: [],
    generation: { mode: "llm", model: "gpt-test" },
  };
  return {
    ...value,
    selection: {
      recommendedUnitIds: ["unit_1"],
      groups: [],
      reasons: {
        unit_1: "系统推荐：覆盖关键结果。",
        unit_2: "默认代表片段数量已满足，可按需要手动保留。",
      },
      representativeScores: { unit_1: 0.88, unit_2: 0.31 },
    },
  };
}

describe("VideoPortraitPanel", () => {
  test("generates, edits, selects candidates, and enters the slice stage", async () => {
    const fetchMock = vi.mocked(fetch);
    const generatedSlices = [
      { id: "slice_1", portraitTimelineUnitIds: ["unit_1"], enabled: true },
      { id: "slice_2", portraitTimelineUnitIds: ["unit_2"], enabled: true },
    ];
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ portraits: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ portrait: portrait() }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ portrait: { ...portrait(), summary: "修正后的画像摘要" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ portrait: portrait("confirmed") }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ slices: generatedSlices }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ slice: { ...generatedSlices[1], enabled: false } }), { status: 200 }));
    const onSelectRange = vi.fn();
    const onStatusChange = vi.fn();
    const onSlicesCreated = vi.fn();
    const onRequestStage = vi.fn();

    render(
      <VideoPortraitPanel
        jobId="job_1"
        analysisId="analysis_1"
        onSelectRange={onSelectRange}
        onStatusChange={onStatusChange}
        onSlicesCreated={onSlicesCreated}
        onRequestStage={onRequestStage}
      />,
    );
    expect(await screen.findByText("尚未生成视频画像")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "生成视频画像" }));
    expect(await screen.findByDisplayValue("视频讲解了关键操作并展示结果。")).toBeInTheDocument();
    expect(screen.getByText("证明 · 0:02-0:08")).toBeInTheDocument();
    expect(screen.getByText("操作证明")).toBeInTheDocument();
    expect(screen.getByText(/不适合：纯情绪混剪/)).toBeInTheDocument();
    expect(screen.getByText("核心候选")).toBeInTheDocument();
    expect(screen.getByText("备选")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "保留 关键操作" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "保留 普通赶路" })).not.toBeChecked();
    expect(screen.getByText("系统推荐：覆盖关键结果。")).toBeInTheDocument();
    expect(screen.getByText("默认代表片段数量已满足，可按需要手动保留。")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "预览 关键操作" }));
    expect(onSelectRange).toHaveBeenCalledWith({ sourceAssetId: "video_asset_1", startMs: 2_000, endMs: 8_000 });

    fireEvent.change(screen.getByLabelText("画像摘要"), { target: { value: "修正后的画像摘要" } });
    fireEvent.click(screen.getByRole("button", { name: "保存修正" }));
    await waitFor(() => expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/video/portraits/video_portrait_1", expect.objectContaining({ method: "PATCH" })));

    fireEvent.click(screen.getByRole("button", { name: "保存选择并进入切片" }));
    await waitFor(() => expect(fetchMock).toHaveBeenNthCalledWith(5, "/api/video/slices", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ jobId: "job_1", videoPortraitId: "video_portrait_1" }),
    })));
    await waitFor(() => expect(fetchMock).toHaveBeenNthCalledWith(6, "/api/video/slices", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ id: "slice_2", enabled: false }),
    })));
    expect(onStatusChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: "confirmed" }));
    expect(onSlicesCreated).toHaveBeenCalledWith([
      generatedSlices[0],
      { ...generatedSlices[1], enabled: false },
    ]);
    expect(onRequestStage).toHaveBeenCalledWith("slices");
  });

  test("explains degraded analysis without exposing internal reason codes", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      portraits: [{ ...portrait("needs_review"), timelineUnits: [], degradedReasons: ["partition_failures", "missing_transcript"] }],
    }), { status: 200 }));

    render(<VideoPortraitPanel jobId="job_1" analysisId="analysis_1" />);

    expect(await screen.findByText("部分时段分析失败，可重试缺失时段后重新生成画像。")).toBeInTheDocument();
    expect(screen.getByText("未取得有效字幕，画像主要依据画面与补充资料。")).toBeInTheDocument();
    expect(screen.getByText("暂无可确认的时间轴事件")).toBeInTheDocument();
    expect(screen.queryByText(/partition_failures|missing_transcript/)).not.toBeInTheDocument();
  });

  test("restores persisted slice choices when reopening a confirmed portrait", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify({ portraits: [portrait("confirmed")] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ slices: [
        { id: "slice_1", portraitTimelineUnitIds: ["unit_1"], enabled: false },
        { id: "slice_2", portraitTimelineUnitIds: ["unit_2"], enabled: true },
      ] }), { status: 200 }));

    render(<VideoPortraitPanel jobId="job_1" analysisId="analysis_1" />);

    expect(await screen.findByText("已确认 v1")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("checkbox", { name: "保留 关键操作" })).not.toBeChecked();
      expect(screen.getByRole("checkbox", { name: "保留 普通赶路" })).toBeChecked();
    });
  });

  test("explains and regenerates a stale portrait from the current analysis", async () => {
    const stalePortrait = {
      ...portrait("stale"),
      staleReason: "confirmation_changed",
      summary: "旧画像摘要",
    };
    const regeneratedPortrait = {
      ...portrait(),
      id: "video_portrait_2",
      version: 2,
      summary: "基于最新确认信息生成的画像",
    };
    const fetchMock = vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify({ portraits: [stalePortrait] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ portrait: regeneratedPortrait }), { status: 201 }));

    render(<VideoPortraitPanel jobId="job_1" analysisId="analysis_2" />);

    expect(await screen.findByText("已确认的视频信息发生变化，需要重新生成画像。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "保存修正" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "重新生成视频画像" }));

    expect(await screen.findByDisplayValue("基于最新确认信息生成的画像")).toBeInTheDocument();
    expect(screen.getByText("待确认 v2")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(2, "/api/video/portraits", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ jobId: "job_1", analysisBundleIds: ["analysis_2"] }),
    }));
  });
});
