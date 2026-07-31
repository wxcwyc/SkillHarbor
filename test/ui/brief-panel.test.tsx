import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { BriefPanel } from "../../src/ui/clip/brief-panel";

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const suggested = {
  id: "brief_1", jobId: "job_1", version: 1, videoPortraitId: "portrait_1", videoPortraitVersion: 1,
  status: "needs_confirmation", audience: "Valorant玩家", objective: "growth", targetPlatforms: ["douyin"],
  outputLanguage: "zh-CN" as const,
  outputCount: 1, durationRangeMs: { min: 15_000, max: 45_000 }, focusPoints: ["skill", "emotion"],
  reuseMode: "same_source", maxCrossOutputOverlap: 0.65, requiredExpressions: [], forbiddenExpressions: [],
  tone: "紧凑可信", operationStrategy: "先给出具体看点，再自然引导关注。", cta: "关注获取复盘", strategySource: "system_suggested",
};

describe("BriefPanel", () => {
  test("does not reselect an insight cancelled while a refreshed match is loading", async () => {
    let resolveRefresh!: (response: Response) => void;
    const refreshed = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });
    const match = {
      id: "insight_1",
      finding: "开场表现更稳定。",
      recommendation: "下一条新视频更早说明玩法价值。",
      variablesToChange: [{
        variable: "narration",
        currentObservation: "价值出现较晚。",
        nextVideoChange: "开场先说明玩法价值。",
      }],
      evidencePublicationIds: ["publication_1"],
      confidence: 0.8,
      confidenceExplanation: "同范围样本充足。",
      limitations: [],
    };
    vi.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/api/video/briefs?")) {
        return new Response(JSON.stringify({ briefs: [] }), { status: 200 });
      }
      if (url === "/api/youtube/connections") {
        return new Response(JSON.stringify({
          connections: [{
            id: "connection_1",
            channelTitle: "测试频道",
            status: "active",
          }],
        }), { status: 200 });
      }
      if (url.includes("objective=conversion")) return refreshed;
      if (url.includes("/api/video/strategy-insights/matches?")) {
        return new Response(JSON.stringify({ matches: [match] }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });

    render(
      <BriefPanel
        jobId="job_1"
        portrait={{ id: "portrait_1", version: 1, status: "confirmed" }}
        objective="growth"
        targetPlatform="youtube"
      />,
    );

    const checkbox = await screen.findByRole("checkbox", {
      name: /下一条新视频更早说明玩法价值/,
    });
    fireEvent.change(screen.getByLabelText("运营目标"), {
      target: { value: "conversion" },
    });
    fireEvent.click(checkbox);
    expect(checkbox).not.toBeChecked();
    resolveRefresh(new Response(JSON.stringify({ matches: [match] }), {
      status: 200,
    }));

    await waitFor(() => expect(screen.getByRole("checkbox", {
      name: /下一条新视频更早说明玩法价值/,
    })).not.toBeChecked());
  });

  test("shows matched accepted insights and sends only explicitly selected ids", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/video/briefs?")) {
        return new Response(JSON.stringify({ briefs: [] }), { status: 200 });
      }
      if (url === "/api/youtube/connections") {
        return new Response(JSON.stringify({
          connections: [{
            id: "connection_1",
            channelId: "channel_1",
            channelTitle: "测试频道",
            scopes: [],
            status: "active",
            hasRefreshToken: true,
            lastValidatedAt: null,
            createdAt: "2026-07-30T00:00:00.000Z",
            updatedAt: "2026-07-30T00:00:00.000Z",
          }],
        }), { status: 200 });
      }
      if (url.includes("/api/video/strategy-insights/matches?")) {
        return new Response(JSON.stringify({
          matches: [{
            id: "insight_1",
            finding: "开场订阅转化高于同范围基线。",
            recommendation: "下一条新视频更早说明玩法价值。",
            variablesToChange: [{
              variable: "narration",
              currentObservation: "价值出现较晚。",
              nextVideoChange: "开场先说明玩法价值。",
            }],
            evidencePublicationIds: ["publication_1"],
            confidence: 0.8,
            confidenceExplanation: "同范围样本充足。",
            limitations: ["相关性不代表因果关系。"],
          }, {
            id: "insight_2",
            finding: "较短时长的完播表现更稳定。",
            recommendation: "下一条新视频测试更紧凑的时长。",
            variablesToChange: [{
              variable: "duration",
              currentObservation: "当前时长偏长。",
              nextVideoChange: "测试 20 至 30 秒。",
            }],
            evidencePublicationIds: ["publication_2"],
            confidence: 0.7,
            confidenceExplanation: "样本量有限。",
            limitations: [],
          }],
        }), { status: 200 });
      }
      if (url === "/api/video/briefs" && init?.method === "POST") {
        return new Response(JSON.stringify({
          brief: {
            ...suggested,
            targetPlatforms: ["youtube"],
            strategyConnectionId: "connection_1",
            strategyFormat: "short-vertical",
            appliedStrategyInsightIds: ["insight_1"],
            strategyLearningSummary: "解说表达：开场先说明玩法价值。",
          },
        }), { status: 201 });
      }
      return new Response(null, { status: 404 });
    });

    render(
      <BriefPanel
        jobId="job_1"
        portrait={{ id: "portrait_1", version: 1, status: "confirmed" }}
        objective="growth"
        targetPlatform="youtube"
      />,
    );

    expect(await screen.findByText("历史策略建议")).toBeInTheDocument();
    const first = screen.getByRole("checkbox", { name: /下一条新视频更早说明玩法价值/ });
    const second = screen.getByRole("checkbox", { name: /下一条新视频测试更紧凑的时长/ });
    expect(first).toBeChecked();
    expect(second).toBeChecked();
    fireEvent.click(second);
    fireEvent.click(screen.getByRole("button", { name: "根据画像生成策略" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/video/briefs",
      expect.objectContaining({ method: "POST" }),
    ));
    const createCall = fetchMock.mock.calls.find(
      ([url, options]) => String(url) === "/api/video/briefs" && options?.method === "POST",
    );
    const body = JSON.parse(createCall?.[1]?.body as string);
    expect(body).toMatchObject({
      strategyConnectionId: "connection_1",
      strategyFormat: "short-vertical",
      strategyInsightIds: ["insight_1"],
    });
  });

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
    fireEvent.change(screen.getByLabelText("输出语言"), { target: { value: "en-US" } });
    fireEvent.change(screen.getByLabelText("账号定位"), { target: { value: "持续提供竞技游戏复盘" } });
    fireEvent.change(screen.getByLabelText("渠道运营策略"), { target: { value: "先讲清玩法价值，再引导关注。" } });
    fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const updateBody = JSON.parse(fetchMock.mock.calls[2]?.[1]?.body as string);
    expect(updateBody.operationStrategy).toBe("先讲清玩法价值，再引导关注。");
    expect(updateBody.accountPositioning).toBe("持续提供竞技游戏复盘");
    expect(updateBody.outputLanguage).toBe("en-US");
    fireEvent.click(screen.getByRole("button", { name: "确认策略并生成剪辑方案" }));

    await waitFor(() => expect(onStatusChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: "confirmed", outputCount: 2 })));
    expect(onGeneratePlan).toHaveBeenCalledWith(expect.objectContaining({ status: "confirmed", outputCount: 2 }));
    const createBody = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string);
    expect(createBody).toEqual({
      jobId: "job_1",
      videoPortraitId: "portrait_1",
      objective: "growth",
      targetPlatforms: ["douyin"],
      outputLanguage: "zh-CN",
    });
  });

  test("updates the suggested strategy and CTA when the objective changes", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ briefs: [suggested] }), { status: 200 }),
    );

    render(
      <BriefPanel
        jobId="job_1"
        portrait={{ id: "portrait_1", version: 1, status: "confirmed" }}
        objective="growth"
        targetPlatform="douyin"
      />,
    );

    fireEvent.change(await screen.findByLabelText("运营目标"), { target: { value: "conversion" } });

    expect((screen.getByLabelText("渠道运营策略") as HTMLTextAreaElement).value).toContain("降低目标用户的购买疑虑");
    expect(screen.getByLabelText("行动引导")).toHaveValue("符合这些需求的，可以进入商品页查看当前规格和价格");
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
    expect(screen.getByRole("button", { name: "过程推进" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "背景建立" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "结果或收尾" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "场景切换" })).toBeInTheDocument();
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

  test("creates an editable new version before changing a confirmed strategy", async () => {
    const confirmed = { ...suggested, status: "confirmed" as const };
    const editableCopy = { ...suggested, id: "brief_2", version: 2, status: "needs_confirmation" as const };
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify({ briefs: [confirmed] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ brief: editableCopy }), { status: 201 }));

    render(
      <BriefPanel
        jobId="job_1"
        portrait={{ id: "portrait_1", version: 1, status: "confirmed" }}
        objective="growth"
        targetPlatform="douyin"
        onGeneratePlan={vi.fn()}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "修改策略" }));

    expect(await screen.findByDisplayValue("先给出具体看点，再自然引导关注。")).toBeEnabled();
    expect(screen.getByRole("button", { name: "确认策略并生成剪辑方案" })).toBeEnabled();
  });
});
