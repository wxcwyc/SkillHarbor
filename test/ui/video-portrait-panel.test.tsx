import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { VideoPortraitPanel } from "../../src/ui/clip/video-portrait-panel";

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function portrait(status: "needs_review" | "needs_confirmation" | "confirmed" = "needs_confirmation") {
  return {
    id: "video_portrait_1",
    version: 1,
    status,
    summary: "视频讲解了关键操作并展示结果。",
    structure: ["问题", "操作", "结果"],
    timelineUnits: [{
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
    }],
    valueMap: [{ dimension: "utility", score: 0.86, evidenceIds: ["evidence_1"] }],
    clipOpportunities: [],
    integrityConstraints: ["保留操作前置条件"],
    risks: ["不要省略安全提示"],
    quality: { score: 0.8, completeness: 0.9, timedEvidenceCoverage: 1 },
    degradedReasons: [],
    generation: { mode: "llm", model: "gpt-test" },
  };
}

describe("VideoPortraitPanel", () => {
  test("generates, edits, confirms, and selects a portrait timeline unit", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ portraits: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ portrait: portrait() }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ portrait: { ...portrait(), summary: "修正后的画像摘要" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ portrait: portrait("confirmed") }), { status: 200 }));
    const onSelectRange = vi.fn();
    const onStatusChange = vi.fn();

    render(<VideoPortraitPanel jobId="job_1" analysisId="analysis_1" onSelectRange={onSelectRange} onStatusChange={onStatusChange} />);
    expect(await screen.findByText("尚未生成视频画像")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "生成视频画像" }));
    expect(await screen.findByDisplayValue("视频讲解了关键操作并展示结果。")).toBeInTheDocument();
    expect(screen.getByText("证明 · 0:02-0:08")).toBeInTheDocument();
    expect(screen.getByText("高光 78")).toBeInTheDocument();
    expect(screen.getByText("证明 90")).toBeInTheDocument();
    expect(screen.getByText("适合：用作操作结果证明")).toBeInTheDocument();
    expect(screen.getByText("不适合：纯情绪开场")).toBeInTheDocument();
    expect(screen.getByText("剪辑：保留操作前提和结果画面")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /关键操作/ }));
    expect(onSelectRange).toHaveBeenCalledWith({ sourceAssetId: "video_asset_1", startMs: 2_000, endMs: 8_000 });

    fireEvent.change(screen.getByLabelText("画像摘要"), { target: { value: "修正后的画像摘要" } });
    fireEvent.click(screen.getByRole("button", { name: "保存修正" }));
    await waitFor(() => expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/video/portraits/video_portrait_1", expect.objectContaining({ method: "PATCH" })));

    fireEvent.click(screen.getByRole("button", { name: "确认视频画像" }));
    expect(await screen.findByText("已确认 v1")).toBeInTheDocument();
    expect(onStatusChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: "confirmed" }));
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
});
