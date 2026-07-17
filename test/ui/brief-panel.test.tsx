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
  test("creates, edits and confirms an operating brief", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ briefs: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ brief: suggested }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ brief: { ...suggested, outputCount: 2, strategySource: "user_provided" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ brief: { ...suggested, outputCount: 2, strategySource: "user_provided", status: "confirmed" } }), { status: 200 }));
    const onStatusChange = vi.fn();

    render(<BriefPanel jobId="job_1" portrait={{ id: "portrait_1", version: 1, status: "confirmed" }} objective="growth" targetPlatform="douyin" onStatusChange={onStatusChange} />);
    fireEvent.click(await screen.findByRole("button", { name: "生成策略建议" }));
    expect(await screen.findByDisplayValue("Valorant玩家")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("输出数量"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "保存策略" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    fireEvent.click(screen.getByRole("button", { name: "确认运营策略" }));

    await waitFor(() => expect(onStatusChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: "confirmed", outputCount: 2 })));
    const createBody = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string);
    expect(createBody).toEqual({ jobId: "job_1", videoPortraitId: "portrait_1", objective: "growth", targetPlatforms: ["douyin"] });
  });
});
