import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { BriefPanel } from "../../src/ui/clip/brief-panel";

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const suggested = {
  id: "brief_1", jobId: "job_1", version: 1, videoPortraitId: "portrait_1", videoPortraitVersion: 1,
  status: "needs_confirmation", audience: "Valorant玩家", objective: "growth", targetPlatforms: ["douyin"],
  outputCount: 1, durationRangeMs: { min: 15_000, max: 45_000 }, focusPoints: ["skill", "emotion"],
  reuseMode: "same_source", maxCrossOutputOverlap: 0.65, requiredExpressions: [], forbiddenExpressions: [],
  tone: "紧凑可信", cta: "关注获取复盘", strategySource: "system_suggested",
};

describe("BriefPanel", () => {
  test("previews selected source slices and selects one for playback", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ briefs: [suggested] }), { status: 200 }),
    );
    const onSelectSlice = vi.fn();
    const slice = {
      id: "slice_1",
      sourceAssetId: "asset_1",
      startMs: 12_000,
      endMs: 24_000,
      role: "action",
      semanticSummary: "穿过城门进入广场",
      valueDimensions: ["transition"],
      suggestedUses: ["process"],
    };

    render(
      <BriefPanel
        jobId="job_1"
        portrait={{ id: "portrait_1", version: 1, status: "confirmed" }}
        objective="growth"
        targetPlatform="douyin"
        slices={[slice]}
        selectedSliceId="slice_1"
        onSelectSlice={onSelectSlice}
      />,
    );

    expect(await screen.findByText("本次使用素材")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /穿过城门进入广场/ }));
    expect(onSelectSlice).toHaveBeenCalledWith(slice);
  });

  test("creates, edits and confirms an operating brief", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ briefs: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ brief: suggested }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ brief: { ...suggested, outputCount: 2, strategySource: "user_provided" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ brief: { ...suggested, outputCount: 2, strategySource: "user_provided", status: "confirmed" } }), { status: 200 }));
    const onStatusChange = vi.fn();
    const onGeneratePlan = vi.fn();

    render(<BriefPanel jobId="job_1" portrait={{ id: "portrait_1", version: 1, status: "confirmed" }} objective="growth" targetPlatform="douyin" onStatusChange={onStatusChange} onGeneratePlan={onGeneratePlan} />);
    fireEvent.click(await screen.findByRole("button", { name: "根据画像生成策略" }));
    expect(await screen.findByDisplayValue("Valorant玩家")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("输出数量"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    fireEvent.click(screen.getByRole("button", { name: "确认策略并生成剪辑方案" }));

    await waitFor(() => expect(onStatusChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: "confirmed", outputCount: 2 })));
    expect(onGeneratePlan).toHaveBeenCalledWith(expect.objectContaining({ status: "confirmed", outputCount: 2 }));
    const createBody = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string);
    expect(createBody).toEqual({ jobId: "job_1", videoPortraitId: "portrait_1", objective: "growth", targetPlatforms: ["douyin"] });
  });

  test("presents Chinese strategy labels and blocks an infeasible output combination", async () => {
    const explorationBrief = {
      ...suggested,
      audience: "颂钟长鸣玩家及关注世界探索、场景氛围内容的受众",
      outputCount: 3 as const,
      focusPoints: ["action", "setup", "payoff", "transition"],
      strategySource: "user_provided" as const,
    };
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ briefs: [explorationBrief] }), { status: 200 }),
    );

    render(
      <BriefPanel
        jobId="job_1"
        portrait={{ id: "portrait_1", version: 1, status: "confirmed" }}
        objective="growth"
        targetPlatform="douyin"
        selectedSliceCount={1}
        selectedDurationMs={10_000}
        onGeneratePlan={vi.fn()}
      />,
    );

    await screen.findByDisplayValue("颂钟长鸣玩家及关注世界探索、场景氛围内容的受众");
    expect(screen.getAllByText("涨粉引流").length).toBeGreaterThan(0);
    expect(screen.getAllByText("抖音").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "关键过程" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "内容建立" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "结果呈现" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "空间转换" })).toBeInTheDocument();
    expect(screen.queryByText("action")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("当前 1 个片段约 10 秒");
    expect(screen.getByRole("button", { name: "确认策略并生成剪辑方案" })).toBeDisabled();
  });

  test("preserves a legacy non-social platform while editing", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({
        briefs: [{ ...suggested, targetPlatforms: ["local"], strategySource: "user_provided" }],
      }), { status: 200 }),
    );

    render(
      <BriefPanel
        jobId="job_1"
        portrait={{ id: "portrait_1", version: 1, status: "confirmed" }}
        objective="growth"
        targetPlatform="local"
      />,
    );

    expect(await screen.findByLabelText("目标平台")).toHaveValue("local");
    expect(screen.getByRole("option", { name: "本地输出" })).toBeInTheDocument();
  });

  test("allows a backend-valid brief with no explicit focus points to be confirmed", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({
        briefs: [{ ...suggested, focusPoints: [], strategySource: "user_provided" }],
      }), { status: 200 }),
    );

    render(
      <BriefPanel
        jobId="job_1"
        portrait={{ id: "portrait_1", version: 1, status: "confirmed" }}
        objective="growth"
        targetPlatform="douyin"
        onGeneratePlan={vi.fn()}
      />,
    );

    expect(await screen.findByRole("button", { name: "确认策略并生成剪辑方案" })).toBeEnabled();
  });

  test("generates an edit plan from an already confirmed strategy", async () => {
    const confirmed = { ...suggested, status: "confirmed" as const };
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ briefs: [confirmed] }), { status: 200 }),
    );
    const onGeneratePlan = vi.fn();

    render(
      <BriefPanel
        jobId="job_1"
        portrait={{ id: "portrait_1", version: 1, status: "confirmed" }}
        objective="growth"
        targetPlatform="douyin"
        onGeneratePlan={onGeneratePlan}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "生成剪辑方案" }));
    expect(onGeneratePlan).toHaveBeenCalledWith(confirmed);
  });
});
