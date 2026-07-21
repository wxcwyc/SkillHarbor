"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { VideoOpsJob } from "../../video/types";
import { VideoEditor, type VideoEditorWorkflowState } from "./video-editor";
import { uploadVideoAsset } from "./upload-video-asset";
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
};

type UploadState = "idle" | "uploading" | "error";

type AttachResponse = {
  job?: VideoOpsJob;
  sourceAssets?: WorkspaceAsset[];
  error?: string;
};

type IngestResponse = {
  asset?: WorkspaceAsset;
  error?: string;
};

export function VideoOpsJobWorkspace({ initialJob, initialSourceAssets, initialAnalysisIds = {} }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortUploadRef = useRef<(() => void) | null>(null);
  const [job, setJob] = useState(initialJob);
  const [sourceAssets, setSourceAssets] = useState(initialSourceAssets);
  const [selectedAssetId, setSelectedAssetId] = useState(initialSourceAssets[0]?.id ?? "");
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [isAddingUrl, setIsAddingUrl] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [pendingUploadAsset, setPendingUploadAsset] = useState<WorkspaceAsset | null>(null);
  const [analysisIdsByAsset, setAnalysisIdsByAsset] = useState(initialAnalysisIds);
  const [stage, setStage] = useState<VideoOpsStage>("source_context");
  const [workflowByAsset, setWorkflowByAsset] = useState<Record<string, VideoEditorWorkflowState>>({});

  useEffect(() => () => abortUploadRef.current?.(), []);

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
    const analysisReady = selectedWorkflow?.analysisReady ?? Boolean(analysisIdsByAsset[selectedAsset.id]);
    if (target === "portrait") return analysisReady && Boolean(selectedWorkflow?.entityConfirmed);
    if (target === "slices") return Boolean(selectedWorkflow?.portraitConfirmed);
    if (target === "campaign") return Boolean(selectedWorkflow?.slicesReady);
    return Boolean(selectedWorkflow?.campaignReady);
  }

  async function attachAsset(assetId: string) {
    const response = await fetch(`/api/video/jobs/${encodeURIComponent(job.id)}/sources`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assetId }),
    });
    const body = await response.json() as AttachResponse;

    if (!response.ok || !body.job || !body.sourceAssets) {
      throw new Error(body.error ?? "Failed to attach source asset");
    }

    setJob(body.job);
    setSourceAssets(body.sourceAssets);
    setSelectedAssetId(assetId);
  }

  async function handleAddUrl() {
    setUrlError(null);
    setIsAddingUrl(true);

    try {
      const response = await fetch("/api/video/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const body = await response.json() as IngestResponse;

      if (!response.ok || !body.asset) {
        throw new Error(body.error ?? "无法识别的视频链接，请检查后重试");
      }

      if (body.asset.needsUpload) {
        setPendingUploadAsset(body.asset);
        return;
      }

      await attachAsset(body.asset.id);
      setPendingUploadAsset(null);
      setUrl("");
    } catch (error) {
      setUrlError(error instanceof Error ? error.message : "无法添加视频链接");
    } finally {
      setIsAddingUrl(false);
    }
  }

  async function handleFile(file: File) {
    if (!file.type.startsWith("video/")) {
      setUploadError("请上传视频文件（MP4、MKV、MOV 等）");
      return;
    }

    setUploadState("uploading");
    setUploadError(null);
    setUploadProgress(0);
    setUploadFile(file);

    try {
      const upload = uploadVideoAsset(file, {
        pendingAssetId: pendingUploadAsset?.needsUpload ? pendingUploadAsset.id : undefined,
        onProgress: ({ percent }) => setUploadProgress(percent),
      });
      abortUploadRef.current = upload.abort;
      const body = await upload.promise;
      if (!body.assetId) throw new Error(body.error ?? "上传成功但未返回视频资产");

      await attachAsset(body.assetId);
      setPendingUploadAsset(null);
      setUploadState("idle");
    } catch (error) {
      setUploadState("error");
      setUploadError(error instanceof Error ? error.message : "上传失败");
    } finally {
      abortUploadRef.current = null;
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  return (
    <div className="videoops-job-root">
      <header className="videoops-job-header">
        <div>
          <div style={s.kicker}>VideoOps Job</div>
          <h1 style={s.title}>多源剪辑工作台</h1>
        </div>
        <div style={s.meta}>
          <span>作业：{job.id}</span>
          <span>状态：{job.status}</span>
          <span>目标：{job.objective ?? "待设置"}</span>
          <span>渠道：{job.targetPlatform ?? "待设置"}</span>
        </div>
      </header>

      <section className="videoops-job-add-panel">
        <div className="videoops-job-add-row">
          <input
            type="text"
            placeholder="粘贴 YouTube / B站 / TikTok / 抖音 / 小红书 视频链接"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value);
              setUrlError(null);
              setPendingUploadAsset(null);
            }}
            style={s.input}
          />
          <button style={s.primaryButton} onClick={() => void handleAddUrl()} disabled={!url.trim() || isAddingUrl}>
            {isAddingUrl ? "添加中..." : "添加链接"}
          </button>
          <button style={s.secondaryButton} onClick={() => fileInputRef.current?.click()} disabled={uploadState === "uploading"}>
            上传文件
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*"
            style={{ display: "none" }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void handleFile(file);
              }
            }}
          />
        </div>
        {urlError ? <p style={s.error}>{urlError}</p> : null}
        {pendingUploadAsset ? <p style={s.hint}>已识别为 {pendingUploadAsset.source}，请上传原视频继续完成该来源素材。</p> : null}
        {uploadState === "uploading" ? (
          <div style={s.uploadStatus}>
            <div style={s.uploadStatusHeader}>
              <span>{uploadFile?.name ?? "本地视频"}</span>
              <strong>{uploadProgress}%</strong>
            </div>
            <div role="progressbar" aria-label="追加视频上传进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploadProgress} style={s.uploadTrack}>
              <span style={{ ...s.uploadTrackValue, width: `${uploadProgress}%` }} />
            </div>
          </div>
        ) : null}
        {uploadError ? <p style={s.error}>{uploadError}</p> : null}
      </section>

      <div className="videoops-job-source-layout">
        <aside style={s.sidebar}>
          <h2 style={s.sectionTitle}>来源素材</h2>
          <div style={s.assetList}>
            {sourceAssets.map((asset) => (
              <button
                key={asset.id}
                type="button"
                style={{
                  ...s.assetCard,
                  ...(selectedAsset?.id === asset.id ? s.assetCardActive : {}),
                }}
                onClick={() => {
                  setSelectedAssetId(asset.id);
                  setStage("source_context");
                }}
              >
                <strong>{asset.title ?? asset.id}</strong>
                <span>{asset.id}</span>
                <span>{asset.source}</span>
                <span>元数据：{asset.metadataStatus ?? "unknown"}</span>
                <span>字幕：{asset.transcriptStatus ?? "unknown"}</span>
                <span>媒体：{asset.mediaStatus ?? "unknown"}</span>
              </button>
            ))}
          </div>
        </aside>

      </div>

      <div className="videoops-job-workspace">
        <header className="videoops-workspace-toolbar">
          <div><p className="videoops-panel-label">VideoOps</p><strong>视频运营工作台</strong></div>
          <span>{selectedAsset?.title ?? selectedAsset?.id ?? "等待来源"}</span>
        </header>
        <VideoOpsProcessPanel stage={stage} canOpenStage={canOpenStage} onStageChange={setStage} />
        <VideoOpsContextPanel
          assetCount={sourceAssets.length}
          bundle={selectedWorkflow?.bundle ?? null}
          portrait={selectedWorkflow?.portrait ?? null}
          entityLabel={selectedWorkflow?.entityLabel ?? ""}
        />
        <VideoOpsPlayerPanel>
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
                onAnalysisComplete={(assetId, analysisId) => {
                  setAnalysisIdsByAsset((current) => ({ ...current, [assetId]: analysisId }));
                  setStage("analysis");
                }}
              />
            ) : (
              <div style={s.emptyState}>当前作业还没有可编辑的来源素材。</div>
            )}
          </main>
        </VideoOpsPlayerPanel>
      </div>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  kicker: {
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.08em",
    color: "var(--accent)",
    marginBottom: 8,
  },
  title: {
    margin: 0,
    fontSize: 30,
  },
  meta: {
    display: "grid",
    gap: 6,
    minWidth: 220,
    fontSize: 13,
  },
  input: {
    flex: "1 1 420px",
    minHeight: 44,
    padding: "0 14px",
    borderRadius: 6,
    border: "1px solid var(--line)",
    background: "var(--surface)",
    color: "var(--ink)",
    fontFamily: "inherit",
  },
  primaryButton: {
    minHeight: 44,
    padding: "0 18px",
    border: "none",
    borderRadius: 6,
    background: "var(--accent)",
    color: "#fff",
    fontWeight: 700,
    fontFamily: "inherit",
    cursor: "pointer",
  },
  secondaryButton: {
    minHeight: 44,
    padding: "0 18px",
    borderRadius: 6,
    border: "1px solid var(--line)",
    background: "var(--surface)",
    color: "var(--ink)",
    fontWeight: 600,
    fontFamily: "inherit",
    cursor: "pointer",
  },
  hint: {
    margin: 0,
    fontSize: 13,
    color: "var(--muted)",
  },
  error: {
    margin: 0,
    fontSize: 13,
    color: "#b42318",
  },
  uploadStatus: {
    display: "grid",
    gap: 7,
    maxWidth: 680,
  },
  uploadStatusHeader: {
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    color: "var(--muted)",
    fontSize: 12,
  },
  uploadTrack: {
    height: 6,
    overflow: "hidden",
    borderRadius: 3,
    background: "rgba(22,17,15,0.1)",
  },
  uploadTrackValue: {
    display: "block",
    height: "100%",
    borderRadius: 3,
    background: "var(--signal)",
    transition: "width 160ms ease",
  },
  sidebar: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    minWidth: 0,
  },
  sectionTitle: {
    margin: 0,
    fontSize: 18,
  },
  assetList: {
    display: "flex",
    gap: 10,
    minWidth: 0,
    overflowX: "auto",
  },
  assetCard: {
    display: "grid",
    gap: 4,
    minWidth: 190,
    padding: 14,
    textAlign: "left",
    borderRadius: 6,
    border: "1px solid var(--line)",
    background: "var(--surface-strong)",
    color: "var(--ink)",
    cursor: "pointer",
    fontFamily: "inherit",
  },
  assetCardActive: {
    boxShadow: "0 0 0 2px rgba(191,90,54,0.18)",
  },
  editorPanel: {
    minWidth: 0,
  },
  emptyState: {
    padding: 24,
    borderRadius: 6,
    border: "1px dashed var(--line)",
    color: "var(--muted)",
  },
};
