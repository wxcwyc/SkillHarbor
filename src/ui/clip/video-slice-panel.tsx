"use client";

import React, { useEffect, useRef, useState } from "react";

import {
  SlicePreviewList,
  type MaterializedSlicePreview,
  type SlicePreviewItem,
} from "./slice-preview-list";
import { uploadVideoAsset } from "./upload-video-asset";

export type { MaterializedSlicePreview } from "./slice-preview-list";

export type VideoSlicePanelValue = {
  id: string;
  sourceAssetId: string;
  portraitTimelineUnitIds: string[];
  startMs: number;
  endMs: number;
  role: string;
  semanticSummary: string;
  evidenceIds: string[];
  valueDimensions: string[];
  suggestedUses: string[];
  enabled: boolean;
  qualityScore?: number;
  integrityRisk: { constraints: string[]; riskFlags: string[]; avoidReasons: string[] };
};

type SliceDraft = { startSec: string; endSec: string };
type MaterializationJobValue = {
  id: string;
  sliceSetRevision: string;
  status: "queued" | "running" | "ready" | "failed" | "cancelled";
  slices?: Array<{
    portraitSliceId: string;
    materializedSegmentId?: string;
  }>;
};
type MaterializedSegmentValue = {
  id: string;
  status: "queued" | "resolving" | "fetching" | "normalizing" | "validating" | "ready" | "failed" | "cancelled";
  durationMs?: number;
  playbackUrl?: string;
  thumbnailUrl?: string;
  errorCode?: string;
};
type MaterializationResponse = {
  status?: "required" | "not_required";
  sliceSetRevision?: string;
  job?: MaterializationJobValue;
  segments?: MaterializedSegmentValue[];
  message?: string;
  error?: string;
};

function materializedPreviewForSlice(
  slice: VideoSlicePanelValue,
  job: MaterializationJobValue | null,
  segments: MaterializedSegmentValue[],
): MaterializedSlicePreview | undefined {
  const segmentId = job?.slices?.find((item) => item.portraitSliceId === slice.id)?.materializedSegmentId;
  const segment = segmentId ? segments.find((item) => item.id === segmentId) : undefined;
  if (!segmentId || segment?.status !== "ready" || !segment.playbackUrl || !segment.thumbnailUrl) {
    return undefined;
  }
  return {
    segmentId,
    playbackUrl: segment.playbackUrl,
    thumbnailUrl: segment.thumbnailUrl,
    sourceStartMs: slice.startMs,
    sourceEndMs: slice.endMs,
    durationMs: segment.durationMs ?? Math.max(0, slice.endMs - slice.startMs),
  };
}

function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function formatDraftSeconds(ms: number) {
  return (ms / 1000).toFixed(3).replace(/\.?0+$/, "");
}

function makeDraft(slice: VideoSlicePanelValue): SliceDraft {
  return {
    startSec: formatDraftSeconds(slice.startMs),
    endSec: formatDraftSeconds(slice.endMs),
  };
}

export function VideoSlicePanel(props: {
  jobId?: string;
  portraitId?: string;
  slices?: VideoSlicePanelValue[];
  loading?: boolean;
  loadError?: string | null;
  selectedSliceId?: string;
  onSelectRange?: (range: { sourceAssetId: string; startMs: number; endMs: number }) => void;
  onSelectSlice?: (sliceId: string, preview?: MaterializedSlicePreview) => void;
  onContinue?: () => void;
  onReadyChange?: (ready: boolean) => void;
  onSlicesChange?: (slices: VideoSlicePanelValue[]) => void;
  onMaterializedPreviewsChange?: (previews: Record<string, MaterializedSlicePreview>) => void;
  onSourceUploaded?: () => void;
  requiresMaterialization?: boolean;
}) {
  const [slices, setSlices] = useState<VideoSlicePanelValue[]>(props.slices ?? []);
  const [drafts, setDrafts] = useState<Record<string, SliceDraft>>(
    Object.fromEntries((props.slices ?? []).map((slice) => [slice.id, makeDraft(slice)])),
  );
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(
    props.slices === undefined && Boolean(props.jobId && props.portraitId),
  );
  const [error, setError] = useState<string | null>(null);
  const [sliceSetRevision, setSliceSetRevision] = useState<string | null>(null);
  const [materializationJob, setMaterializationJob] = useState<MaterializationJobValue | null>(null);
  const [materializedSegments, setMaterializedSegments] = useState<MaterializedSegmentValue[]>([]);
  const [materializationRestored, setMaterializationRestored] = useState(false);
  const [pollAttempt, setPollAttempt] = useState(0);
  const [uploadingSource, setUploadingSource] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const slicesProvidedRef = useRef(props.slices !== undefined);

  function setLocalSlices(next: VideoSlicePanelValue[]) {
    setSlices(next);
    setDrafts(Object.fromEntries(next.map((slice) => [slice.id, makeDraft(slice)])));
  }

  function apply(next: VideoSlicePanelValue[]) {
    setLocalSlices(next);
    props.onSlicesChange?.(next);
  }

  const materializationReady = !props.requiresMaterialization || (
    materializationJob?.status === "ready"
    && materializationJob.sliceSetRevision === sliceSetRevision
  );

  useEffect(() => {
    props.onReadyChange?.(
      slices.some((slice) => slice.enabled !== false) && materializationReady,
    );
  }, [materializationReady, props.onReadyChange, slices]);

  useEffect(() => {
    props.onMaterializedPreviewsChange?.(Object.fromEntries(
      slices.flatMap((slice) => {
        const preview = materializedPreviewForSlice(slice, materializationJob, materializedSegments);
        return preview ? [[slice.id, preview]] : [];
      }),
    ));
  }, [materializationJob, materializedSegments, props.onMaterializedPreviewsChange, slices]);

  useEffect(() => {
    if (props.slices === undefined) return;
    setLocalSlices(props.slices);
    setLoading(false);
  }, [props.slices]);

  useEffect(() => {
    if (slicesProvidedRef.current && !props.requiresMaterialization) return;
    if (!props.jobId || !props.portraitId) {
      apply([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    if (!slicesProvidedRef.current) {
      setSlices([]);
      setDrafts({});
      setLoading(true);
    }
    setError(null);
    void fetch(`/api/video/slices?jobId=${encodeURIComponent(props.jobId)}&portraitId=${encodeURIComponent(props.portraitId)}`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("内容切片加载失败")))
      .then((body: { slices?: VideoSlicePanelValue[]; sliceSetRevision?: string }) => {
        if (!cancelled) {
          apply(body.slices ?? []);
          setSliceSetRevision(body.sliceSetRevision ?? null);
        }
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "内容切片加载失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.jobId, props.portraitId, props.requiresMaterialization]);

  useEffect(() => {
    if (!props.requiresMaterialization || !props.portraitId || !sliceSetRevision) return;
    let cancelled = false;
    setMaterializationRestored(false);
    const query = new URLSearchParams({
      portraitId: props.portraitId,
      sliceSetRevision,
    });
    void fetch(`/api/video/materializations?${query.toString()}`)
      .then(async (response) => {
        if (response.status === 404) return null;
        if (!response.ok) throw new Error("在线片段状态恢复失败");
        return response.json() as Promise<MaterializationResponse>;
      })
      .then((body) => {
        if (cancelled) return;
        setMaterializationJob(body?.job ?? null);
        setMaterializedSegments(body?.segments ?? []);
        setMaterializationRestored(true);
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : "在线片段状态恢复失败");
          setMaterializationRestored(true);
        }
      });
    return () => { cancelled = true; };
  }, [props.portraitId, props.requiresMaterialization, sliceSetRevision]);

  async function generate() {
    if (!props.jobId || !props.portraitId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/video/slices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: props.jobId, videoPortraitId: props.portraitId }),
      });
      const body = await response.json() as {
        slices?: VideoSlicePanelValue[];
        sliceSetRevision?: string;
        message?: string;
        error?: string;
      };
      if (!response.ok || !body.slices) throw new Error(body.message ?? body.error ?? "内容切片生成失败");
      apply(body.slices);
      setSliceSetRevision(body.sliceSetRevision ?? null);
      setMaterializationJob(null);
      setMaterializedSegments([]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "内容切片生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function patchSlice(id: string, update: { enabled?: boolean; startMs?: number; endMs?: number }) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/video/slices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...update }),
      });
      const body = await response.json() as {
        slice?: VideoSlicePanelValue;
        sliceSetRevision?: string;
        message?: string;
        error?: string;
      };
      if (!response.ok || !body.slice) throw new Error(body.message ?? body.error ?? "内容切片更新失败");
      apply(slices.map((slice) => slice.id === id ? body.slice! : slice));
      setSliceSetRevision(body.sliceSetRevision ?? null);
      setMaterializationJob(null);
      setMaterializedSegments([]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "内容切片更新失败");
    } finally {
      setBusy(false);
    }
  }

  async function prepareOnlineSegments() {
    if (!props.portraitId || !sliceSetRevision) return;
    setBusy(true);
    setError(null);
    try {
      if (materializationJob && ["queued", "running", "ready"].includes(materializationJob.status)) {
        return;
      }

      const response = await fetch("/api/video/materializations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          portraitId: props.portraitId,
          expectedSliceSetRevision: sliceSetRevision,
        }),
      });
      const body = await response.json() as MaterializationResponse;
      if (!response.ok || (body.status !== "not_required" && !body.job)) {
        throw new Error(body.message ?? body.error ?? "在线片段准备失败");
      }
      if (body.status === "not_required") {
        props.onContinue?.();
        return;
      }
      setMaterializationJob(body.job!);
      setMaterializedSegments(body.segments ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "在线片段准备失败");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!materializationJob || !["queued", "running"].includes(materializationJob.status)) return;
    let cancelled = false;
    const timeout = window.setTimeout(() => {
      void fetch(`/api/video/materializations?materializationJobId=${encodeURIComponent(materializationJob.id)}`)
        .then(async (response) => response.ok
          ? response.json()
          : Promise.reject(new Error("在线片段状态查询失败")))
        .then((body: MaterializationResponse) => {
          if (!cancelled && body.job) {
            setError(null);
            setMaterializationJob(body.job);
            setMaterializedSegments(body.segments ?? []);
          } else if (!cancelled) {
            throw new Error("在线片段状态查询失败");
          }
        })
        .catch((reason) => {
          if (!cancelled) {
            setError(reason instanceof Error ? reason.message : "在线片段状态查询失败");
            setPollAttempt((current) => current + 1);
          }
        });
    }, 1000);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [materializationJob, pollAttempt]);

  async function uploadSourceFile(file: File) {
    const sourceAssetIds = [...new Set(slices.map((slice) => slice.sourceAssetId))];
    if (sourceAssetIds.length !== 1) {
      setError("当前切片包含多个源素材，无法替换原文件");
      return;
    }
    setUploadingSource(true);
    setUploadProgress(0);
    setError(null);
    try {
      const upload = uploadVideoAsset(file, {
        replacementAssetId: sourceAssetIds[0],
        onProgress: (progress) => setUploadProgress(progress.percent),
      });
      await upload.promise;
      setMaterializationJob(null);
      setMaterializedSegments([]);
      props.onSourceUploaded?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "原文件上传失败");
    } finally {
      setUploadingSource(false);
    }
  }

  function selectSlice(slice: VideoSlicePanelValue, preview?: MaterializedSlicePreview) {
    props.onSelectRange?.({
      sourceAssetId: slice.sourceAssetId,
      startMs: slice.startMs,
      endMs: slice.endMs,
    });
    if (preview) props.onSelectSlice?.(slice.id, preview);
    else props.onSelectSlice?.(slice.id);
  }

  function renderSliceActions(slice: VideoSlicePanelValue, backup: boolean) {
    const isCurrent = props.selectedSliceId === slice.id;
    const draft = drafts[slice.id] ?? makeDraft(slice);
    const draftStartMs = Math.round(Number(draft.startSec) * 1000);
    const draftEndMs = Math.round(Number(draft.endSec) * 1000);
    const validDraft = Number.isFinite(draftStartMs)
      && Number.isFinite(draftEndMs)
      && draftStartMs >= 0
      && draftEndMs > draftStartMs;

    return (
      <>
        {backup ? (
          <button
            type="button"
            className="videoops-slice-add"
            disabled={busy}
            onClick={() => void patchSlice(slice.id, { enabled: true })}
          >
            加入
          </button>
        ) : null}
        {isCurrent && !backup ? (
          <div className="videoops-slice-range">
            <label>
              开始
              <input
                aria-label={`${slice.semanticSummary} 开始秒`}
                type="number"
                min="0"
                step="0.001"
                value={draft.startSec}
                onChange={(event) => setDrafts((current) => ({
                  ...current,
                  [slice.id]: { ...draft, startSec: event.target.value },
                }))}
              />
            </label>
            <label>
              结束
              <input
                aria-label={`${slice.semanticSummary} 结束秒`}
                type="number"
                min="0"
                step="0.001"
                value={draft.endSec}
                onChange={(event) => setDrafts((current) => ({
                  ...current,
                  [slice.id]: { ...draft, endSec: event.target.value },
                }))}
              />
            </label>
            <button
              type="button"
              disabled={busy || !validDraft}
              onClick={() => void patchSlice(slice.id, {
                startMs: draftStartMs,
                endMs: draftEndMs,
              })}
            >
              保存片段范围
            </button>
            <button type="button" disabled={busy} onClick={() => void patchSlice(slice.id, { enabled: false })}>
              移至备选
            </button>
          </div>
        ) : null}
      </>
    );
  }

  const orderedSlices = [...slices].sort((left, right) =>
    left.startMs - right.startMs || left.endMs - right.endMs || left.id.localeCompare(right.id)
  );
  const selectedSlices = orderedSlices.filter((slice) => slice.enabled !== false);
  const backupSlices = orderedSlices.filter((slice) => slice.enabled === false);
  const visibleLoading = props.loading ?? loading;
  const visibleError = props.loadError ?? error;
  const hasRestoreError = visibleError !== null && slices.length === 0;
  const segmentById = new Map(materializedSegments.map((segment) => [segment.id, segment]));
  const jobSliceById = new Map((materializationJob?.slices ?? []).map((slice) => [slice.portraitSliceId, slice]));
  const youtubeAuthRequired = materializedSegments.some((segment) => (
    segment.status === "failed" && segment.errorCode === "youtube_auth_required"
  ));
  const materializationStatusLabel = (slice: VideoSlicePanelValue) => {
    const segmentId = jobSliceById.get(slice.id)?.materializedSegmentId;
    const segment = segmentId ? segmentById.get(segmentId) : undefined;
    const status = segment?.status;
    if (status === "resolving") return "解析源地址";
    if (status === "fetching") return "下载中";
    if (status === "normalizing") return "精裁中";
    if (status === "validating") return "校验中";
    if (status === "ready") return "已完成";
    if (status === "failed" && segment?.errorCode === "youtube_auth_required") {
      return "Cookie 缺失或失效";
    }
    if (status === "failed") return "失败";
    if (status === "cancelled") return "已取消";
    return "排队中";
  };
  const previewItem = (slice: VideoSlicePanelValue): SlicePreviewItem => {
    const segmentId = jobSliceById.get(slice.id)?.materializedSegmentId;
    const materializedPreview = materializedPreviewForSlice(slice, materializationJob, materializedSegments);
    return {
      ...slice,
      ...(materializedPreview ? {
        thumbnailUrl: materializedPreview.thumbnailUrl,
        materializedPreview,
      } : {}),
      ...(segmentId ? { materializationStatusLabel: materializationStatusLabel(slice) } : {}),
    };
  };

  return (
    <section className="videoops-slice-panel" aria-label="内容切片">
      <header>
        <div>
          <span>画像驱动</span>
          <strong>源片段选择</strong>
          <p>确认要进入创作的片段，并检查每段的开始和结束位置。</p>
        </div>
        <b>{selectedSlices.length}/{slices.length}</b>
      </header>

      {visibleLoading ? (
        <div className="videoops-slice-empty" role="status">正在加载内容切片...</div>
      ) : hasRestoreError ? (
        <p className="videoops-slice-error" role="alert">{visibleError}</p>
      ) : slices.length === 0 ? (
        <div className="videoops-slice-empty">
          <strong>尚未生成内容切片</strong>
          <p>画像确认后，生成与运营目标无关的内容切片。后续可针对不同平台重复排序。</p>
          <button
            type="button"
            className="videoops-primary-action"
            disabled={busy || !props.portraitId}
            onClick={() => void generate()}
          >
            {busy ? "生成中..." : "生成内容切片"}
          </button>
        </div>
      ) : (
        <div className="videoops-slice-list">
          <section className="videoops-slice-selected" aria-label="已选片段">
            <h3>已选片段 <span>{selectedSlices.length}</span></h3>
            {selectedSlices.length === 0 ? (
              <p>当前没有已选片段。</p>
            ) : (
              <SlicePreviewList
                items={selectedSlices.map(previewItem)}
                selectedId={props.selectedSliceId}
                onSelect={(item) => {
                  const slice = selectedSlices.find((candidate) => candidate.id === item.id);
                  if (slice) selectSlice(slice, item.materializedPreview);
                }}
                renderActions={(item) => {
                  const slice = selectedSlices.find((candidate) => candidate.id === item.id);
                  return slice ? renderSliceActions(slice, false) : null;
                }}
              />
            )}
          </section>

          <details
            className="videoops-slice-backups"
            open={backupSlices.some((slice) => slice.id === props.selectedSliceId) || undefined}
          >
            <summary>备选片段 <span>{backupSlices.length}</span></summary>
            {backupSlices.length === 0 ? (
              <p>当前没有备选片段。</p>
            ) : (
              <SlicePreviewList
                items={backupSlices.map(previewItem)}
                selectedId={props.selectedSliceId}
                itemClassName={() => "is-disabled"}
                onSelect={(item) => {
                  const slice = backupSlices.find((candidate) => candidate.id === item.id);
                  if (slice) selectSlice(slice, item.materializedPreview);
                }}
                renderActions={(item) => {
                  const slice = backupSlices.find((candidate) => candidate.id === item.id);
                  return slice ? renderSliceActions(slice, true) : null;
                }}
              />
            )}
          </details>
        </div>
      )}

      {!hasRestoreError && visibleError ? <p className="videoops-slice-error" role="alert">{visibleError}</p> : null}
      {!visibleLoading && slices.length > 0 ? (
        <footer className="videoops-slice-footer">
          <p>
            {selectedSlices.length > 0
              ? `已选片段总时长约 ${formatTime(selectedSlices.reduce((sum, slice) => sum + slice.endMs - slice.startMs, 0))}`
              : "请先从备选片段中加入至少一个片段。"}
          </p>
          {props.requiresMaterialization && materializationJob?.status === "ready" && materializationReady ? (
            <p role="status">在线片段已准备完成</p>
          ) : null}
          {props.requiresMaterialization && ["queued", "running"].includes(materializationJob?.status ?? "") ? (
            <p role="status">正在准备在线片段，请稍候...</p>
          ) : null}
          {props.requiresMaterialization && ["failed", "cancelled"].includes(materializationJob?.status ?? "") ? (
            <div>
              <p role="alert">
                {youtubeAuthRequired
                  ? "需要配置或更新 YouTube Cookie 后重试。"
                  : "在线片段准备失败，请重试或上传原文件。"}
              </p>
              <button type="button" disabled={uploadingSource} onClick={() => uploadInputRef.current?.click()}>
                {uploadingSource ? `上传中 ${uploadProgress}%` : "上传原文件"}
              </button>
              <input
                ref={uploadInputRef}
                type="file"
                accept="video/*"
                aria-label="选择原视频文件"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void uploadSourceFile(file);
                  event.target.value = "";
                }}
              />
            </div>
          ) : null}
          {props.requiresMaterialization && materializationJob ? (
            <ul aria-label="在线片段准备状态">
              {selectedSlices.map((slice) => (
                <li key={slice.id}>{slice.semanticSummary}：{materializationStatusLabel(slice)}</li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            className="videoops-primary-action"
            disabled={busy || selectedSlices.length === 0 || (
              props.requiresMaterialization === true
              && (!materializationRestored || ["queued", "running"].includes(materializationJob?.status ?? ""))
            )}
            onClick={materializationReady ? props.onContinue : () => void prepareOnlineSegments()}
          >
            {materializationReady
              ? `确认 ${selectedSlices.length} 个片段，进入运营策略`
              : ["queued", "running"].includes(materializationJob?.status ?? "")
                ? `正在准备 ${selectedSlices.length} 个在线片段...`
                : materializationJob && ["failed", "cancelled"].includes(materializationJob.status)
                  ? `重试下载 ${selectedSlices.length} 个在线片段`
                  : `下载并确认 ${selectedSlices.length} 个在线片段`}
          </button>
        </footer>
      ) : null}
    </section>
  );
}
