import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { VideoOpsJobWorkspace } from "../../src/ui/clip/video-ops-job-workspace";

vi.mock("../../src/ui/clip/video-editor", () => ({
  VideoEditor: ({ videoId, initialJobId, initialAnalysisId, workflowStage, onWorkflowStateChange }: {
    videoId: string;
    initialJobId?: string;
    initialAnalysisId?: string;
    workflowStage?: string;
    onWorkflowStateChange?: (assetId: string, state: unknown) => void;
  }) => (
    <div>
      <span>editor:{videoId}:{initialJobId}:{initialAnalysisId ?? "none"}</span>
      <span>stage:{workflowStage ?? "unset"}</span>
      <button type="button" onClick={() => onWorkflowStateChange?.(videoId, {
        analysisReady: true,
        entityConfirmed: true,
        portraitConfirmed: true,
        slicesReady: true,
        briefConfirmed: true,
        campaignReady: true,
        bundle: null,
        portrait: null,
        entityLabel: "Valorant",
      })}>report-ready</button>
    </div>
  ),
}));

vi.mock("../../src/ui/clip/upload-video-asset", () => ({
  uploadVideoAsset: (file: File, options: { pendingAssetId?: string; onProgress?: (value: { loaded: number; total: number; percent: number }) => void }) => {
    const form = new FormData();
    form.append("file", file);
    if (options.pendingAssetId) form.append("pendingAssetId", options.pendingAssetId);
    options.onProgress?.({ loaded: file.size, total: file.size, percent: 100 });
    return {
      promise: fetch("/api/video/assets/upload", { method: "POST", body: form }).then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "上传失败");
        return body;
      }),
      abort: vi.fn(),
    };
  },
}));

const originalFetch = global.fetch;

afterEach(() => {
  cleanup();
  global.fetch = originalFetch;
});

function makeJob() {
  return {
    id: "videoops_job_123",
    sourceAssetIds: ["video_asset_1", "video_asset_2"],
    status: "pending" as const,
    objective: undefined,
    targetPlatform: undefined,
    contentType: undefined,
    analysisBundleIds: [],
    clipAssetIds: [],
    planIds: [],
    renderResultIds: [],
    createdAt: "2026-07-16T00:00:00.000Z",
    updatedAt: "2026-07-16T00:00:00.000Z",
  };
}

function makeAssets() {
  return [
    {
      id: "video_asset_1",
      source: "youtube",
      title: "Primary source",
      ingestStatus: "ready",
      metadataStatus: "ready",
      transcriptStatus: "ready",
      mediaStatus: "unavailable",
      needsUpload: false,
      createdAt: "2026-07-16T00:00:00.000Z",
      updatedAt: "2026-07-16T00:00:00.000Z",
    },
    {
      id: "video_asset_2",
      source: "douyin",
      title: "Restricted source",
      ingestStatus: "needs_upload",
      metadataStatus: "unavailable",
      transcriptStatus: "unavailable",
      mediaStatus: "needs_upload",
      needsUpload: true,
      createdAt: "2026-07-16T00:00:00.000Z",
      updatedAt: "2026-07-16T00:00:00.000Z",
    },
  ];
}

describe("VideoOpsJobWorkspace", () => {
  test("mounts the restored staged workspace and lets navigation control the editor stage", () => {
    render(
      <VideoOpsJobWorkspace
        initialJob={makeJob()}
        initialSourceAssets={makeAssets()}
        initialAnalysisIds={{ video_asset_1: "analysis_1" }}
      />,
    );

    expect(screen.getByRole("navigation", { name: "处理流程" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "任务资料" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "视频预览" })).toBeInTheDocument();
    expect(screen.getByRole("main", { name: "阶段工作区" })).toBeInTheDocument();
    expect(screen.getByText("stage:source_context")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "视频画像" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "内容分析" }));

    expect(screen.getByText("stage:analysis")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "report-ready" }));
    expect(screen.getByRole("button", { name: "视频画像" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "内容切片" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "运营策略" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "剪辑输出" })).toBeEnabled();
  });

  test("shows truthful per-source statuses and lets the user switch the active editor source", () => {
    render(
      <VideoOpsJobWorkspace
        initialJob={makeJob()}
        initialSourceAssets={makeAssets()}
        initialAnalysisIds={{ video_asset_1: "analysis_1", video_asset_2: "analysis_2" }}
      />,
    );

    expect(screen.getByText("editor:video_asset_1:videoops_job_123:analysis_1")).toBeInTheDocument();
    expect(screen.getByText("元数据：ready")).toBeInTheDocument();
    expect(screen.getByText("字幕：ready")).toBeInTheDocument();
    expect(screen.getByText("媒体：needs_upload")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Restricted source/ }));

    expect(screen.getByText("editor:video_asset_2:videoops_job_123:analysis_2")).toBeInTheDocument();
  });

  test("ingests a new URL and attaches the resulting asset to the current job", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          asset: {
            id: "video_asset_3",
            source: "bilibili",
            title: "New source",
            ingestStatus: "ready",
            metadataStatus: "ready",
            transcriptStatus: "unavailable",
            mediaStatus: "unavailable",
            needsUpload: false,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          job: {
            ...makeJob(),
            sourceAssetIds: ["video_asset_1", "video_asset_2", "video_asset_3"],
          },
          sourceAssets: [...makeAssets(), {
            id: "video_asset_3",
            source: "bilibili",
            title: "New source",
            ingestStatus: "ready",
            metadataStatus: "ready",
            transcriptStatus: "unavailable",
            mediaStatus: "unavailable",
            needsUpload: false,
            createdAt: "2026-07-16T00:00:00.000Z",
            updatedAt: "2026-07-16T00:00:00.000Z",
          }],
        }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<VideoOpsJobWorkspace initialJob={makeJob()} initialSourceAssets={makeAssets()} />);

    fireEvent.change(screen.getByPlaceholderText(/YouTube/), {
      target: { value: "https://www.bilibili.com/video/BV1xx411c7mD" },
    });
    fireEvent.click(screen.getByRole("button", { name: "添加链接" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/video/ingest",
        expect.objectContaining({ method: "POST" }),
      );
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/video/jobs/videoops_job_123/sources",
      expect.objectContaining({ method: "POST" }),
    );
    await waitFor(() => {
      expect(screen.getByText("editor:video_asset_3:videoops_job_123:none")).toBeInTheDocument();
    });
  });

  test("keeps a pending ingest asset through upload and attaches the completed source", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          asset: {
            id: "video_asset_pending",
            source: "douyin",
            title: "Pending upload",
            ingestStatus: "needs_upload",
            metadataStatus: "unavailable",
            transcriptStatus: "unavailable",
            mediaStatus: "needs_upload",
            needsUpload: true,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          videoId: "local:uploaded",
          assetId: "video_asset_pending",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          job: {
            ...makeJob(),
            sourceAssetIds: ["video_asset_1", "video_asset_2", "video_asset_pending"],
          },
          sourceAssets: [...makeAssets(), {
            id: "video_asset_pending",
            source: "local",
            title: "Pending upload",
            ingestStatus: "ready",
            metadataStatus: "ready",
            transcriptStatus: "unavailable",
            mediaStatus: "ready",
            needsUpload: false,
            createdAt: "2026-07-16T00:00:00.000Z",
            updatedAt: "2026-07-16T00:00:00.000Z",
          }],
        }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<VideoOpsJobWorkspace initialJob={makeJob()} initialSourceAssets={makeAssets()} />);

    fireEvent.change(screen.getByPlaceholderText(/YouTube/), {
      target: { value: "https://v.douyin.com/abc123/" },
    });
    fireEvent.click(screen.getByRole("button", { name: "添加链接" }));
    expect(await screen.findByText(/上传原视频/)).toBeInTheDocument();

    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, {
      target: {
        files: [new File(["video"], "douyin.mp4", { type: "video/mp4" })],
      },
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/video/assets/upload",
        expect.objectContaining({ method: "POST" }),
      );
    });
    const uploadForm = fetchMock.mock.calls[1]?.[1]?.body as FormData;
    expect(uploadForm.get("pendingAssetId")).toBe("video_asset_pending");
    await waitFor(() => {
      expect(screen.getByText("editor:video_asset_pending:videoops_job_123:none")).toBeInTheDocument();
    });
  });

  test("shows URL request failures without an unhandled rejection", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("network unavailable")) as unknown as typeof fetch;

    render(<VideoOpsJobWorkspace initialJob={makeJob()} initialSourceAssets={makeAssets()} />);

    fireEvent.change(screen.getByPlaceholderText(/YouTube/), {
      target: { value: "https://www.youtube.com/watch?v=broken" },
    });
    fireEvent.click(screen.getByRole("button", { name: "添加链接" }));

    expect(await screen.findByText("network unavailable")).toBeInTheDocument();
  });

  test("does not bind an upload to a stale pending URL asset", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          asset: {
            id: "video_asset_stale",
            source: "douyin",
            needsUpload: true,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ assetId: "video_asset_fresh" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          job: { ...makeJob(), sourceAssetIds: ["video_asset_1", "video_asset_2", "video_asset_fresh"] },
          sourceAssets: [...makeAssets(), { id: "video_asset_fresh", source: "local", needsUpload: false }],
        }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<VideoOpsJobWorkspace initialJob={makeJob()} initialSourceAssets={makeAssets()} />);
    const urlInput = screen.getByPlaceholderText(/YouTube/);

    fireEvent.change(urlInput, { target: { value: "https://v.douyin.com/old/" } });
    fireEvent.click(screen.getByRole("button", { name: "添加链接" }));
    expect(await screen.findByText(/上传原视频/)).toBeInTheDocument();

    fireEvent.change(urlInput, { target: { value: "https://v.douyin.com/new/" } });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, {
      target: { files: [new File(["video"], "fresh.mp4", { type: "video/mp4" })] },
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const uploadForm = fetchMock.mock.calls[1]?.[1]?.body as FormData;
    expect(uploadForm.has("pendingAssetId")).toBe(false);
  });
});
