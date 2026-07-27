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
    return Boolean(selectedWorkflow?.campaignReady);
  }

  return (
    <div className={`videoops-job-root${stage === "edit" ? " is-final-edit" : ""}`}>
      <header className="videoops-job-header">
        <div className="videoops-job-heading">
          <p className="videoops-job-kicker">VideoOps</p>
          <h1>视频运营工作台</h1>
        </div>
        <dl className="videoops-job-meta">
          <div><dt>作业</dt><dd>{job.id}</dd></div>
          <div><dt>状态</dt><dd>{job.status}</dd></div>
          <div><dt>目标</dt><dd>{job.objective ?? "待设置"}</dd></div>
          <div><dt>渠道</dt><dd>{job.targetPlatform ?? "待设置"}</dd></div>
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
