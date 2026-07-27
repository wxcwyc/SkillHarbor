import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { VideoOpsJobWorkspace } from "../../src/ui/clip/video-ops-job-workspace";

vi.mock("../../src/ui/clip/video-editor", () => ({
  VideoEditor: ({ videoId, initialJobId, initialAnalysisId, workflowStage, onWorkflowStateChange, onWorkflowStageRequest }: {
    videoId: string;
    initialJobId?: string;
    initialAnalysisId?: string;
    workflowStage?: string;
    onWorkflowStateChange?: (assetId: string, state: unknown) => void;
    onWorkflowStageRequest?: (stage: string) => void;
  }) => (
    <div>
      <span>editor:{videoId}:{initialJobId}:{initialAnalysisId ?? "none"}</span>
      <span>stage:{workflowStage ?? "unset"}</span>
      <button type="button" onClick={() => onWorkflowStageRequest?.("analysis")}>start-analysis</button>
      <button type="button" onClick={() => onWorkflowStageRequest?.("portrait")}>confirm-info</button>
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
      <button type="button" onClick={() => onWorkflowStateChange?.(videoId, {
        analysisReady: true,
        entityConfirmed: true,
        portraitConfirmed: true,
        slicesReady: true,
        briefConfirmed: true,
        campaignReady: false,
        bundle: null,
        portrait: null,
        entityLabel: "Valorant",
      })}>report-empty-output</button>
    </div>
  ),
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
    expect(screen.queryByPlaceholderText(/YouTube/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "上传文件" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "来源素材" })).not.toBeInTheDocument();
    expect(screen.getByRole("main", { name: "阶段工作区" })).toBeInTheDocument();
    expect(screen.getByText("stage:source_context")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "视频画像" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "内容分析" }));

    expect(screen.getByText("stage:analysis")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "report-ready" }));
    expect(screen.getByRole("button", { name: "视频画像" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "内容切片" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "运营策略" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "成片编辑" })).toBeEnabled();
  });

  test("keeps final editing locked when a campaign has no editable output", () => {
    render(
      <VideoOpsJobWorkspace
        initialJob={makeJob()}
        initialSourceAssets={makeAssets()}
        initialAnalysisIds={{ video_asset_1: "analysis_1" }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "report-empty-output" }));

    expect(screen.getByRole("button", { name: "运营策略" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "成片编辑" })).toBeDisabled();
  });

  test("restores an existing output directly into final editing", () => {
    const { container } = render(
      <VideoOpsJobWorkspace
        initialJob={makeJob()}
        initialSourceAssets={makeAssets()}
        initialAnalysisIds={{ video_asset_1: "analysis_1" }}
        initialStage="edit"
      />,
    );

    expect(screen.getByText("stage:edit")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "成片编辑" })).toHaveClass("is-active");
    expect(container.querySelector(".videoops-job-root")).toHaveClass("is-final-edit");

    fireEvent.click(screen.getByRole("button", { name: "素材与资料" }));
    expect(container.querySelector(".videoops-job-root")).not.toHaveClass("is-final-edit");
  });

  test("shows truthful per-source statuses and lets the user switch the active editor source", () => {
    render(
      <VideoOpsJobWorkspace
        initialJob={makeJob()}
        initialSourceAssets={makeAssets()}
        initialAnalysisIds={{ video_asset_1: "analysis_1", video_asset_2: "analysis_2" }}
      />,
    );

    const preview = screen.getByRole("region", { name: "视频预览" });
    expect(within(preview).getAllByText("Primary source")).toHaveLength(2);
    expect(within(preview).getByText("YouTube")).toBeInTheDocument();
    expect(within(preview).getByText("字幕可用")).toBeInTheDocument();
    expect(within(preview).getByText("媒体不可用")).toBeInTheDocument();
    expect(screen.getByText("editor:video_asset_1:videoops_job_123:analysis_1")).toBeInTheDocument();

    fireEvent.change(within(preview).getByRole("combobox", { name: "源视频素材" }), {
      target: { value: "video_asset_2" },
    });

    expect(screen.getByText("editor:video_asset_2:videoops_job_123:analysis_2")).toBeInTheDocument();
    expect(screen.getByText("stage:source_context")).toBeInTheDocument();
  });

  test("moves to analysis immediately and to portrait after video information confirmation", () => {
    render(
      <VideoOpsJobWorkspace
        initialJob={makeJob()}
        initialSourceAssets={makeAssets()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "start-analysis" }));
    expect(screen.getByText("stage:analysis")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "report-ready" }));
    fireEvent.click(screen.getByRole("button", { name: "confirm-info" }));
    expect(screen.getByText("stage:portrait")).toBeInTheDocument();
  });
});
