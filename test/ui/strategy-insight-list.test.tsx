import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StrategyInsightList } from "../../src/ui/clip/strategy-insight-list";

const insights = [
  {
    id: "insight-accept",
    evaluationId: "evaluation-1",
    scope: {
      connectionId: "connection-1",
      platform: "youtube",
      objective: "growth",
      contentType: "game",
      entityId: "entity-1",
      entityName: "颂钟长鸣",
      format: "short-vertical",
      audience: "中世纪生存游戏玩家",
    },
    finding: "具体玩法价值出现较早时，订阅转化率相对同范围基线更高。",
    recommendation: "下一条新视频继续测试更早说明玩法价值。",
    variablesToChange: [
      {
        variable: "narration",
        currentObservation: "当前口播较晚进入玩法价值。",
        nextVideoChange: "下一条新视频在开场先说明玩法价值。",
      },
      {
        variable: "title_angle",
        currentObservation: "标题强调了具体玩法。",
        nextVideoChange: "下一条新视频继续测试具体玩法标题。",
      },
    ],
    supportingPublicationIds: [
      "publication-1",
      "baseline-1",
      "baseline-2",
    ],
    confidence: 0.55,
    confidenceExplanation: "只有三个可比基线样本。",
    limitations: ["低样本趋势不能证明因果。"],
    status: "proposed",
    acceptedAt: null,
    createdAt: "2026-07-31T08:00:00.000Z",
    updatedAt: "2026-07-31T08:00:00.000Z",
  },
  {
    id: "insight-reject",
    evaluationId: "evaluation-2",
    scope: {
      connectionId: "connection-1",
      platform: "youtube",
      objective: "growth",
      contentType: "game",
      entityId: null,
      entityName: null,
      format: "short-vertical",
      audience: "游戏实机受众",
    },
    finding: "发布时间与互动率同时变化。",
    recommendation: "下一条新视频测试不同发布时间。",
    variablesToChange: [
      {
        variable: "publish_time",
        currentObservation: "当前发布时间样本有限。",
        nextVideoChange: "下一条新视频测试另一个发布时间。",
      },
    ],
    supportingPublicationIds: ["publication-2"],
    confidence: 0.8,
    confidenceExplanation: "五个可比样本支持该趋势。",
    limitations: [],
    status: "proposed",
    acceptedAt: null,
    createdAt: "2026-07-31T09:00:00.000Z",
    updatedAt: "2026-07-31T09:00:00.000Z",
  },
];

function json(value: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(value), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}

describe("StrategyInsightList", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/video/strategy-insights?")) {
          return json({ insights });
        }
        if (
          url ===
            "/api/video/strategy-insights/insight-accept/accept" &&
          init?.method === "POST"
        ) {
          return json({
            insight: {
              ...insights[0],
              status: "accepted",
              acceptedAt: "2026-07-31T10:00:00.000Z",
            },
          });
        }
        if (
          url ===
            "/api/video/strategy-insights/insight-reject/reject" &&
          init?.method === "POST"
        ) {
          return json({
            insight: {
              ...insights[1],
              status: "rejected",
            },
          });
        }
        return json({ error: "not found" }, 404);
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows scope, evidence, confidence, limitations, and bounded variables", async () => {
    render(<StrategyInsightList />);

    expect(
      await screen.findByText(
        "具体玩法价值出现较早时，订阅转化率相对同范围基线更高。",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("颂钟长鸣")).toBeInTheDocument();
    expect(screen.getByText("中世纪生存游戏玩家")).toBeInTheDocument();
    expect(screen.getByText("55%")).toBeInTheDocument();
    expect(screen.getByText("低样本趋势不能证明因果。")).toBeInTheDocument();
    expect(screen.getByText("publication-1")).toBeInTheDocument();
    expect(screen.getByText("口播结构")).toBeInTheDocument();
    expect(screen.getByText("标题角度")).toBeInTheDocument();
    expect(
      screen.getByText("接受后只会用于匹配的未来新视频，不会修改或重发旧视频。"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /适用范围/ })).not.toBeInTheDocument();
  });

  it("persists accept and reject decisions and removes conflicting actions", async () => {
    render(<StrategyInsightList />);
    await screen.findByText(
      "具体玩法价值出现较早时，订阅转化率相对同范围基线更高。",
    );

    fireEvent.click(
      screen.getByRole("button", { name: "接受洞察 insight-accept" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "拒绝洞察 insight-reject" }),
    );

    await waitFor(() => {
      expect(screen.getByText("已接受")).toBeInTheDocument();
      expect(screen.getByText("已拒绝")).toBeInTheDocument();
    });
    expect(
      screen.queryByRole("button", { name: "拒绝洞察 insight-accept" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "接受洞察 insight-reject" }),
    ).not.toBeInTheDocument();
  });

  it("reloads the persisted terminal state after a concurrent review conflict", async () => {
    let listCalls = 0;
    vi.mocked(fetch).mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("/api/video/strategy-insights?")) {
          listCalls += 1;
          return json({
            insights:
              listCalls === 1
                ? [insights[0]]
                : [{ ...insights[0], status: "accepted" }],
          });
        }
        if (
          url ===
            "/api/video/strategy-insights/insight-accept/accept" &&
          init?.method === "POST"
        ) {
          return json({ code: "INSIGHT_ALREADY_REVIEWED" }, 409);
        }
        return json({ error: "not found" }, 404);
      },
    );

    render(<StrategyInsightList />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "接受洞察 insight-accept",
      }),
    );

    await waitFor(() => expect(listCalls).toBe(2));
    expect(
      screen.queryByRole("button", { name: "接受洞察 insight-accept" }),
    ).not.toBeInTheDocument();
  });
});
