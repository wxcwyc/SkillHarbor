"use client";

import React, { useCallback, useMemo, useState } from "react";

import type { VideoOpsJob } from "../../video/types";
import { VideoEditor, type VideoEditorWorkflowState } from "./video-editor";
import { VideoOpsContextPanel } from "./video-ops-context-panel";
import { VideoOpsPlayerPanel } from "./video-ops-player-panel";
import { VideoOpsProcessPanel, type VideoOpsStage } from "./video-ops-process-panel";

type WorkspaceAsset = {
  id: string;
  source?: string;
  title?: string;
  metadataStatus?: string;
  transcriptStatus?: string;
  mediaStatus?: string;
  needsUpload: boolean;
};

type Props = {
  initialJob: VideoOpsJob;
  initialSourceAssets: WorkspaceAsset[];
  initialAnalysisIds?: Record<string, string>;
  initialStage?: VideoOpsStage;
};

const STAGE_META: Record<VideoOpsStage, { title: string; description: string }> = {
  source_context: { title: "素材与资料", description: "检查源视频并补充可靠上下文" },
  analysis: { title: "内容分析", description: "理解字幕、声音与关键画面" },
  portrait: { title: "视频画像", description: "确认内容价值与可用片段" },
  slices: { title: "内容切片", description: "选择并微调源片段范围" },
  campaign: { title: "运营策略", description: "确定受众、平台与输出方向" },
  edit: { title: "成片编辑", description: "预览方案并完成字幕、配音与音乐" },
  publish: { title: "发布", description: "生成并预览最终成片，确认标题、描述、标签与发布包" },
};

export function VideoOpsJobWorkspace({
  initialJob: job,
  initialSourceAssets: sourceAssets,
  initialAnalysisIds = {},
  initialStage = "source_context",
}: Props) {
  const [selectedAssetId, setSelectedAssetId] = useState(sourceAssets[0]?.id ?? "");
  const [analysisIdsByAsset, setAnalysisIdsByAsset] = useState(initialAnalysisIds);
  const [stage, setStage] = useState<VideoOpsStage>(initialStage);
  const [workflowByAsset, setWorkflowByAsset] = useState<Record<string, VideoEditorWorkflowState>>({});

  const selectedAsset = useMemo(
    () => sourceAssets.find((asset) => asset.id === selectedAssetId) ?? sourceAssets[0] ?? null,
    [selectedAssetId, sourceAssets],
  );
  const selectedWorkflow = selectedAsset ? workflowByAsset[selectedAsset.id] : undefined;
  const stageMeta = STAGE_META[stage];

  const handleWorkflowStateChange = useCallback((assetId: string, state: VideoEditorWorkflowState) => {
    setWorkflowByAsset((current) => ({ ...current, [assetId]: state }));
  }, []);

  function canOpenStage(target: VideoOpsStage) {
    if (!selectedAsset) return target === "source_context";
    if (target === "source_context" || target === "analysis") return true;
    if (target === initialStage) return true;
    const analysisReady = selectedWorkflow?.analysisReady ?? Boolean(analysisIdsByAsset[selectedAsset.id]);
    if (target === "portrait") return analysisReady && Boolean(selectedWorkflow?.entityConfirmed);
    if (target === "slices") return Boolean(selectedWorkflow?.portraitConfirmed);
    if (target === "campaign") return Boolean(selectedWorkflow?.slicesReady);
    if (target === "edit") return Boolean(selectedWorkflow?.campaignReady);
    return Boolean(selectedWorkflow?.campaignReady);
  }

  return (
    <div className={`videoops-job-root is-stage-${stage}`} data-stage={stage}>
      <header className="videoops-job-header">
        <div className="videoops-job-heading">
          <p className="videoops-job-kicker">VideoOps / {stageMeta.title}</p>
          <h1>{stageMeta.title}</h1>
          <p className="videoops-job-description">{stageMeta.description}</p>
        </div>
        <dl className="videoops-job-meta">
          <div><dt>素材</dt><dd>{selectedAsset?.title ?? selectedAsset?.id ?? "待选择"}</dd></div>
          <div><dt>进度</dt><dd>{STAGE_META[stage].title}</dd></div>
          <div className="videoops-job-id"><dt>作业</dt><dd>{job.id}</dd></div>
        </dl>
      </header>

      <div className="videoops-job-workspace">
        <VideoOpsProcessPanel stage={stage} canOpenStage={canOpenStage} onStageChange={setStage} />
        <VideoOpsContextPanel
          assetCount={sourceAssets.length}
          bundle={selectedWorkflow?.bundle ?? null}
          portrait={selectedWorkflow?.portrait ?? null}
          entityLabel={selectedWorkflow?.entityLabel ?? ""}
        />
        <VideoOpsPlayerPanel
          source={selectedAsset}
          sources={sourceAssets}
          onSourceChange={(assetId) => {
            setSelectedAssetId(assetId);
            setStage("source_context");
          }}
        >
          <main className="videoops-stage-workspace" aria-label="阶段工作区">
            {selectedAsset ? (
              <VideoEditor
                key={selectedAsset.id}
                videoId={selectedAsset.id}
                initialGame={job.contentType}
                initialObjective={job.objective}
                initialTargetPlatform={job.targetPlatform}
                initialJobId={job.id}
                initialAnalysisId={analysisIdsByAsset[selectedAsset.id]}
                workflowStage={stage}
                onWorkflowStateChange={handleWorkflowStateChange}
                onWorkflowStageRequest={setStage}
                onAnalysisComplete={(assetId, analysisId) => {
                  setAnalysisIdsByAsset((current) => ({ ...current, [assetId]: analysisId }));
                  setStage("analysis");
                }}
              />
            ) : (
              <div className="videoops-job-empty">当前作业还没有可编辑的来源素材。</div>
            )}
          </main>
        </VideoOpsPlayerPanel>
      </div>
    </div>
  );
}
