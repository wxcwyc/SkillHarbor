"use client";

import React, { useEffect, useState } from "react";

import { SlicePreviewList } from "./slice-preview-list";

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
  onSelectSlice?: (sliceId: string) => void;
  onContinue?: () => void;
  onReadyChange?: (ready: boolean) => void;
  onSlicesChange?: (slices: VideoSlicePanelValue[]) => void;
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

  function setLocalSlices(next: VideoSlicePanelValue[]) {
    setSlices(next);
    setDrafts(Object.fromEntries(next.map((slice) => [slice.id, makeDraft(slice)])));
  }

  function apply(next: VideoSlicePanelValue[]) {
    setLocalSlices(next);
    props.onReadyChange?.(next.some((slice) => slice.enabled !== false));
    props.onSlicesChange?.(next);
  }

  useEffect(() => {
    if (props.slices === undefined) return;
    setLocalSlices(props.slices);
    setLoading(false);
  }, [props.slices]);

  useEffect(() => {
    if (props.slices !== undefined) return;
    if (!props.jobId || !props.portraitId) {
      apply([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setSlices([]);
    setDrafts({});
    setLoading(true);
    setError(null);
    void fetch(`/api/video/slices?jobId=${encodeURIComponent(props.jobId)}&portraitId=${encodeURIComponent(props.portraitId)}`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("内容切片加载失败")))
      .then((body: { slices?: VideoSlicePanelValue[] }) => {
        if (!cancelled) apply(body.slices ?? []);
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
  }, [props.jobId, props.portraitId, props.slices]);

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
      const body = await response.json() as { slices?: VideoSlicePanelValue[]; message?: string; error?: string };
      if (!response.ok || !body.slices) throw new Error(body.message ?? body.error ?? "内容切片生成失败");
      apply(body.slices);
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
      const body = await response.json() as { slice?: VideoSlicePanelValue; message?: string; error?: string };
      if (!response.ok || !body.slice) throw new Error(body.message ?? body.error ?? "内容切片更新失败");
      apply(slices.map((slice) => slice.id === id ? body.slice! : slice));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "内容切片更新失败");
    } finally {
      setBusy(false);
    }
  }

  function selectSlice(slice: VideoSlicePanelValue) {
    props.onSelectRange?.({
      sourceAssetId: slice.sourceAssetId,
      startMs: slice.startMs,
      endMs: slice.endMs,
    });
    props.onSelectSlice?.(slice.id);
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
                items={selectedSlices}
                selectedId={props.selectedSliceId}
                onSelect={(item) => {
                  const slice = selectedSlices.find((candidate) => candidate.id === item.id);
                  if (slice) selectSlice(slice);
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
                items={backupSlices}
                selectedId={props.selectedSliceId}
                itemClassName={() => "is-disabled"}
                onSelect={(item) => {
                  const slice = backupSlices.find((candidate) => candidate.id === item.id);
                  if (slice) selectSlice(slice);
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
          <button
            type="button"
            className="videoops-primary-action"
            disabled={busy || selectedSlices.length === 0}
            onClick={props.onContinue}
          >
            确认 {selectedSlices.length} 个片段，进入运营策略
          </button>
        </footer>
      ) : null}
    </section>
  );
}
