import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { VideoSlicePanel } from "../../src/ui/clip/video-slice-panel";

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => vi.unstubAllGlobals());

describe("VideoSlicePanel", () => {
  test("restores, selects, toggles, and adjusts semantic slices", async () => {
    const slice = { id: "slice_1", sourceAssetId: "asset_1", portraitTimelineUnitIds: ["unit_1"], startMs: 10_000, endMs: 22_000, role: "hook", semanticSummary: "残局反杀成功", evidenceIds: ["visual_1"], valueDimensions: ["skill"], suggestedUses: ["hook"], enabled: true, integrityRisk: { constraints: [], riskFlags: [], avoidReasons: [] } };
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      if (!init) return new Response(JSON.stringify({ slices: [slice] }), { status: 200 });
      if (init.method === "PATCH") {
        const body = JSON.parse(init.body as string);
        return new Response(JSON.stringify({ slice: { ...slice, ...body } }), { status: 200 });
      }
      return new Response("{}", { status: 500 });
    });
    const onSelectRange = vi.fn();
    const onReadyChange = vi.fn();
    const onSlicesChange = vi.fn();
    const view = render(<VideoSlicePanel jobId="job_1" portraitId="portrait_1" onSelectRange={onSelectRange} onReadyChange={onReadyChange} onSlicesChange={onSlicesChange} />);

    const item = await screen.findByRole("button", { name: /残局反杀成功/ });
    expect(screen.queryByText(/sceneChange|silenceBreak|speechActivity/)).not.toBeInTheDocument();
    fireEvent.click(item);
    expect(onSelectRange).toHaveBeenCalledWith({ sourceAssetId: "asset_1", startMs: 10_000, endMs: 22_000 });
    expect(onReadyChange).toHaveBeenCalledWith(true);
    expect(onSlicesChange).toHaveBeenLastCalledWith([slice]);

    view.rerender(
      <VideoSlicePanel
        jobId="job_1"
        portraitId="portrait_1"
        slices={[{ ...slice, startMs: 12_000, endMs: 20_000 }]}
        onSelectRange={onSelectRange}
        onReadyChange={onReadyChange}
        onSlicesChange={onSlicesChange}
      />,
    );
    expect(screen.getByLabelText("残局反杀成功 开始秒")).toHaveValue(12);
    expect(screen.getByLabelText("残局反杀成功 结束秒")).toHaveValue(20);

    fireEvent.click(screen.getByRole("button", { name: "停用片段" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/video/slices", expect.objectContaining({ method: "PATCH" })));
    await waitFor(() => expect(onReadyChange).toHaveBeenLastCalledWith(false));
    expect(onSlicesChange).toHaveBeenLastCalledWith([{ ...slice, id: "slice_1", enabled: false }]);
    fireEvent.change(screen.getByLabelText("残局反杀成功 开始秒"), { target: { value: "11" } });
    fireEvent.change(screen.getByLabelText("残局反杀成功 结束秒"), { target: { value: "21" } });
    fireEvent.click(screen.getByRole("button", { name: "保存片段范围" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/video/slices", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ id: "slice_1", startMs: 11_000, endMs: 21_000 }),
    })));
  });
});
