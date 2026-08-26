import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { VideoSlicePanel, type VideoSlicePanelValue } from "../../src/ui/clip/video-slice-panel";

const selectedSlice: VideoSlicePanelValue = {
  id: "slice_1",
  sourceAssetId: "asset_1",
  portraitTimelineUnitIds: ["unit_1"],
  startMs: 10_125,
  endMs: 22_875,
  role: "hook",
  semanticSummary: "残局反杀成功",
  evidenceIds: ["visual_1"],
  valueDimensions: ["skill"],
  suggestedUses: ["hook"],
  enabled: true,
  integrityRisk: { constraints: [], riskFlags: [], avoidReasons: [] },
};

const secondSelectedSlice: VideoSlicePanelValue = {
  ...selectedSlice,
  id: "slice_2",
  startMs: 30_000,
  endMs: 40_000,
  semanticSummary: "队友完成收尾",
};

const backupSlice: VideoSlicePanelValue = {
  ...selectedSlice,
  id: "slice_3",
  startMs: 45_000,
  endMs: 51_000,
  semanticSummary: "准备阶段",
  enabled: false,
};

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("VideoSlicePanel", () => {
  test("separates selected and backup slices and expands controls only for the current slice", () => {
    const onSelectRange = vi.fn();
    const onSelectSlice = vi.fn();

    render(
      <VideoSlicePanel
        slices={[selectedSlice, secondSelectedSlice, backupSlice]}
        selectedSliceId="slice_1"
        onSelectRange={onSelectRange}
        onSelectSlice={onSelectSlice}
      />,
    );

    const selectedSection = screen.getByRole("region", { name: "已选片段" });
    expect(within(selectedSection).getByRole("button", { name: /残局反杀成功/ })).toBeInTheDocument();
    expect(within(selectedSection).getByRole("button", { name: /队友完成收尾/ })).toBeInTheDocument();
    expect(within(selectedSection).queryByRole("button", { name: /准备阶段/ })).not.toBeInTheDocument();

    const backupDetails = screen.getByText(/备选片段/).closest("details");
    expect(backupDetails).not.toBeNull();
    expect(backupDetails).not.toHaveAttribute("open");
    expect(within(backupDetails!).getByRole("button", { name: /准备阶段/ })).toBeInTheDocument();

    expect(screen.getByLabelText("残局反杀成功 开始秒")).toBeInTheDocument();
    expect(screen.queryByLabelText("队友完成收尾 开始秒")).not.toBeInTheDocument();

    fireEvent.click(within(selectedSection).getByRole("button", { name: /残局反杀成功/ }));
    expect(onSelectRange).toHaveBeenCalledWith({
      sourceAssetId: "asset_1",
      startMs: 10_125,
      endMs: 22_875,
    });
    expect(onSelectSlice).toHaveBeenCalledWith("slice_1");
  });

  test("orders selected and backup slices by source time", () => {
    render(<VideoSlicePanel slices={[
      { ...backupSlice, id: "backup_late", startMs: 60_000 },
      secondSelectedSlice,
      { ...backupSlice, id: "backup_early", startMs: 5_000 },
      selectedSlice,
    ]} />);

    const selectedButtons = within(screen.getByRole("region", { name: "已选片段" }))
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label"));
    expect(selectedButtons[0]).toContain("残局反杀成功");
    expect(selectedButtons[1]).toContain("队友完成收尾");

    const backupDetails = screen.getByText(/备选片段/).closest("details")!;
    const backupButtons = within(backupDetails)
      .getAllByRole("button")
      .filter((button) => button.classList.contains("videoops-slice-select"))
      .map((button) => button.getAttribute("aria-label"));
    expect(backupButtons[0]).toContain("准备阶段");
  });

  test("adds an expanded backup slice through the existing PATCH API", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({
      slice: { ...backupSlice, enabled: true },
    }), { status: 200 }));
    const onSlicesChange = vi.fn();

    render(<VideoSlicePanel slices={[selectedSlice, backupSlice]} onSlicesChange={onSlicesChange} />);

    const backupDetails = screen.getByText(/备选片段/).closest("details")!;
    fireEvent.click(within(backupDetails).getByText(/备选片段/));
    expect(backupDetails).toHaveAttribute("open");
    fireEvent.click(within(backupDetails).getByRole("button", { name: "加入" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/video/slices", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ id: "slice_3", enabled: true }),
    })));
    await waitFor(() => expect(onSlicesChange).toHaveBeenLastCalledWith([
      selectedSlice,
      { ...backupSlice, enabled: true },
    ]));
  });

  test("continues with the enabled slice count and disables continuation at zero", () => {
    const onContinue = vi.fn();
    const view = render(<VideoSlicePanel slices={[selectedSlice, backupSlice]} onContinue={onContinue} />);

    const continueButton = screen.getByRole("button", { name: "确认 1 个片段，进入运营策略" });
    expect(continueButton).toBeEnabled();
    fireEvent.click(continueButton);
    expect(onContinue).toHaveBeenCalledTimes(1);

    view.rerender(<VideoSlicePanel slices={[backupSlice]} onContinue={onContinue} />);
    expect(screen.getByText("请先从备选片段中加入至少一个片段。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认 0 个片段，进入运营策略" })).toBeDisabled();
  });

  test("materializes online slices before allowing the existing continue action", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({
        slices: [selectedSlice],
        sliceSetRevision: "revision-1",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: "materialization_job_not_found",
      }), { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        status: "required",
        job: {
          id: "materialization-1",
          portraitId: "portrait-1",
          sliceSetRevision: "revision-1",
          status: "ready",
          slices: [],
        },
        segments: [],
      }), { status: 202 }));
    const onContinue = vi.fn();

    render(<VideoSlicePanel
      jobId="job-1"
      portraitId="portrait-1"
      slices={[selectedSlice]}
      requiresMaterialization
      onContinue={onContinue}
    />);

    const prepareButton = screen.getByRole("button", { name: "下载并确认 1 个在线片段" });
    await waitFor(() => expect(prepareButton).toBeEnabled());
    fireEvent.click(prepareButton);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/video/materializations",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          portraitId: "portrait-1",
          expectedSliceSetRevision: "revision-1",
        }),
      }),
    ));
    expect(onContinue).not.toHaveBeenCalled();
    expect(await screen.findByRole("status")).toHaveTextContent("在线片段已准备完成");

    fireEvent.click(screen.getByRole("button", { name: "确认 1 个片段，进入运营策略" }));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  test("invalidates online media readiness after a slice boundary update", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({
        slices: [selectedSlice],
        sliceSetRevision: "revision-1",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "not_found" }), { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        status: "required",
        job: { id: "materialization-1", sliceSetRevision: "revision-1", status: "ready", slices: [] },
      }), { status: 202 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        slice: { ...selectedSlice, startMs: 11_000 },
        sliceSetRevision: "revision-2",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "not_found" }), { status: 404 }));

    render(<VideoSlicePanel
      jobId="job-1"
      portraitId="portrait-1"
      slices={[selectedSlice]}
      selectedSliceId="slice_1"
      requiresMaterialization
    />);
    const prepareButton = screen.getByRole("button", { name: "下载并确认 1 个在线片段" });
    await waitFor(() => expect(prepareButton).toBeEnabled());
    fireEvent.click(prepareButton);
    expect(await screen.findByRole("button", { name: "确认 1 个片段，进入运营策略" })).toBeEnabled();

    fireEvent.change(screen.getByLabelText("残局反杀成功 开始秒"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "保存片段范围" }));

    expect(await screen.findByRole("button", { name: "下载并确认 1 个在线片段" })).toBeEnabled();
  });

  test("creates a new materialization job instead of reusing a failed one", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({
        slices: [selectedSlice],
        sliceSetRevision: "revision-1",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        job: {
          id: "failed-job",
          sliceSetRevision: "revision-1",
          status: "failed",
          slices: [{ portraitSliceId: "slice_1", materializedSegmentId: "segment-failed" }],
        },
        segments: [{ id: "segment-failed", status: "failed", errorCode: "section_fetch_failed" }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        status: "required",
        job: { id: "retry-job", sliceSetRevision: "revision-1", status: "ready" },
      }), { status: 202 }));

    render(<VideoSlicePanel
      jobId="job-1"
      portraitId="portrait-1"
      slices={[selectedSlice]}
      requiresMaterialization
    />);
    const retryButton = await screen.findByRole("button", { name: "重试下载 1 个在线片段" });
    expect(screen.getByRole("button", { name: "上传原文件" })).toBeEnabled();
    expect(screen.getByLabelText("在线片段准备状态")).toHaveTextContent("残局反杀成功：失败");
    await waitFor(() => expect(retryButton).toBeEnabled());
    fireEvent.click(retryButton);

    expect(await screen.findByRole("status")).toHaveTextContent("在线片段已准备完成");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/video/materializations",
      expect.objectContaining({ method: "POST" }),
    );
  });

  test("explains when YouTube cookies are missing or expired", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({
        slices: [selectedSlice],
        sliceSetRevision: "revision-1",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        job: {
          id: "failed-job",
          sliceSetRevision: "revision-1",
          status: "failed",
          slices: [{ portraitSliceId: "slice_1", materializedSegmentId: "segment-failed" }],
        },
        segments: [{
          id: "segment-failed",
          status: "failed",
          errorCode: "youtube_auth_required",
        }],
      }), { status: 200 }));

    render(<VideoSlicePanel
      jobId="job-1"
      portraitId="portrait-1"
      slices={[selectedSlice]}
      requiresMaterialization
    />);

    expect(await screen.findByText("需要配置或更新 YouTube Cookie 后重试。")).toBeInTheDocument();
    expect(screen.getByLabelText("在线片段准备状态"))
      .toHaveTextContent("残局反杀成功：Cookie 缺失或失效");
    expect(screen.getByRole("button", { name: "重试下载 1 个在线片段" })).toBeEnabled();
  });

  test("restores a ready materialization job when the slice page is reopened", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({
        slices: [selectedSlice],
        sliceSetRevision: "revision-restored",
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        job: {
          id: "restored-job",
          sliceSetRevision: "revision-restored",
          status: "ready",
          slices: [{ portraitSliceId: "slice_1", materializedSegmentId: "segment-ready" }],
        },
        segments: [{
          id: "segment-ready",
          status: "ready",
          durationMs: 12_750,
          playbackUrl: "/api/video/materialized-segments/segment-ready",
          thumbnailUrl: "/api/video/slice-thumbnail?segmentId=segment-ready",
        }],
      }), { status: 200 }));
    const onSelectSlice = vi.fn();

    render(<VideoSlicePanel
      jobId="job-1"
      portraitId="portrait-1"
      slices={[selectedSlice]}
      requiresMaterialization
      onSelectSlice={onSelectSlice}
    />);

    expect(await screen.findByRole("status")).toHaveTextContent("在线片段已准备完成");
    expect(screen.getByLabelText("在线片段准备状态")).toHaveTextContent("残局反杀成功：已完成");
    expect(screen.getByRole("presentation")).toHaveAttribute(
      "src",
      "/api/video/slice-thumbnail?segmentId=segment-ready",
    );
    fireEvent.click(screen.getByRole("button", { name: /残局反杀成功/ }));
    expect(onSelectSlice).toHaveBeenCalledWith("slice_1", {
      segmentId: "segment-ready",
      playbackUrl: "/api/video/materialized-segments/segment-ready",
      thumbnailUrl: "/api/video/slice-thumbnail?segmentId=segment-ready",
      sourceStartMs: 10_125,
      sourceEndMs: 22_875,
      durationMs: 12_750,
    });
    expect(screen.getByRole("button", { name: "确认 1 个片段，进入运营策略" })).toBeEnabled();
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/video/materializations",
      expect.objectContaining({ method: "POST" }),
    );
  });

  test("preserves millisecond precision in boundary drafts and PATCHes", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (_input, init) => {
      const body = JSON.parse(init?.body as string);
      return new Response(JSON.stringify({ slice: { ...selectedSlice, ...body } }), { status: 200 });
    });

    render(<VideoSlicePanel slices={[selectedSlice]} selectedSliceId="slice_1" />);

    const startInput = screen.getByLabelText("残局反杀成功 开始秒");
    const endInput = screen.getByLabelText("残局反杀成功 结束秒");
    expect(startInput).toHaveValue(10.125);
    expect(endInput).toHaveValue(22.875);
    expect(startInput).toHaveAttribute("step", "0.001");
    expect(endInput).toHaveAttribute("step", "0.001");

    fireEvent.change(startInput, { target: { value: "10.126" } });
    fireEvent.change(endInput, { target: { value: "22.876" } });
    fireEvent.click(screen.getByRole("button", { name: "保存片段范围" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/video/slices", expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({ id: "slice_1", startMs: 10_126, endMs: 22_876 }),
    })));
  });

  test("blocks invalid boundary drafts before calling the API", () => {
    render(<VideoSlicePanel slices={[selectedSlice]} selectedSliceId="slice_1" />);

    fireEvent.change(screen.getByLabelText("残局反杀成功 开始秒"), { target: { value: "23" } });
    fireEvent.change(screen.getByLabelText("残局反杀成功 结束秒"), { target: { value: "22" } });

    expect(screen.getByRole("button", { name: "保存片段范围" })).toBeDisabled();
    expect(fetch).not.toHaveBeenCalled();
  });

  test("shows a loading state while restoring slices", () => {
    vi.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
    render(<VideoSlicePanel jobId="job_1" portraitId="portrait_1" />);

    expect(screen.getByText("正在加载内容切片...")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成内容切片" })).not.toBeInTheDocument();
  });

  test("shows the generation state when no slices exist", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ slices: [] }), { status: 200 }));
    render(<VideoSlicePanel jobId="job_1" portraitId="portrait_1" />);

    expect(await screen.findByRole("button", { name: "生成内容切片" })).toBeEnabled();
    expect(screen.getByText("尚未生成内容切片")).toBeInTheDocument();
  });

  test("shows an explicit restore error", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("{}", { status: 500 }));
    render(<VideoSlicePanel jobId="job_1" portraitId="portrait_1" />);

    expect(await screen.findByRole("alert")).toHaveTextContent("内容切片加载失败");
  });

  test("clears slices from the previous portrait when the next restore fails", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ slices: [selectedSlice] }), { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 500 }));

    const view = render(<VideoSlicePanel jobId="job_a" portraitId="portrait_a" />);
    expect(await screen.findByRole("button", { name: /残局反杀成功/ })).toBeInTheDocument();

    view.rerender(<VideoSlicePanel jobId="job_b" portraitId="portrait_b" />);

    expect(await screen.findByRole("alert")).toHaveTextContent("内容切片加载失败");
    expect(screen.queryByRole("button", { name: /残局反杀成功/ })).not.toBeInTheDocument();
  });
});
