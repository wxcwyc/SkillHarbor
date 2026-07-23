"use client";

import React, { useEffect, useState } from "react";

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

function formatTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function VideoSlicePanel(props: {
  jobId?: string;
  portraitId?: string;
  slices?: VideoSlicePanelValue[];
  onSelectRange?: (range: { sourceAssetId: string; startMs: number; endMs: number }) => void;
  onReadyChange?: (ready: boolean) => void;
  onSlicesChange?: (slices: VideoSlicePanelValue[]) => void;
}) {
  const [slices, setSlices] = useState<VideoSlicePanelValue[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { startSec: string; endSec: string }>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function setLocalSlices(next: VideoSlicePanelValue[]) {
    setSlices(next);
    setDrafts(Object.fromEntries(next.map((slice) => [slice.id, { startSec: String(slice.startMs / 1000), endSec: String(slice.endMs / 1000) }])));
  }

  function apply(next: VideoSlicePanelValue[]) {
    setLocalSlices(next);
    props.onReadyChange?.(next.some((slice) => slice.enabled !== false));
    props.onSlicesChange?.(next);
  }

  useEffect(() => {
    if (props.slices) setLocalSlices(props.slices);
  }, [props.slices]);

  useEffect(() => {
    if (!props.jobId || !props.portraitId) {
      apply([]);
      return;
    }
    let cancelled = false;
    void fetch(`/api/video/slices?jobId=${encodeURIComponent(props.jobId)}&portraitId=${encodeURIComponent(props.portraitId)}`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("内容切片加载失败")))
      .then((body: { slices?: VideoSlicePanelValue[] }) => { if (!cancelled) apply(body.slices ?? []); })
      .catch((reason) => { if (!cancelled) setError(reason instanceof Error ? reason.message : "内容切片加载失败"); });
    return () => { cancelled = true; };
  }, [props.jobId, props.portraitId]);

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

  return (
    <section className="videoops-slice-panel" aria-label="内容切片">
      <header>
        <div><span>画像驱动</span><strong>内容切片</strong></div>
        <b>{slices.filter((slice) => slice.enabled !== false).length}/{slices.length}</b>
      </header>
      {slices.length === 0 ? (
        <div className="videoops-slice-empty">
          <p>画像确认后，生成与运营目标无关的内容切片。后续可针对不同平台重复排序。</p>
          <button type="button" className="videoops-primary-action" disabled={busy || !props.portraitId} onClick={() => void generate()}>{busy ? "生成中..." : "生成内容切片"}</button>
        </div>
      ) : (
        <div className="videoops-slice-list">
          {slices.map((slice) => {
            const draft = drafts[slice.id] ?? { startSec: String(slice.startMs / 1000), endSec: String(slice.endMs / 1000) };
            return (
              <article key={slice.id} className={slice.enabled === false ? "is-disabled" : ""}>
                <button type="button" className="videoops-slice-select" aria-label={`${slice.semanticSummary} ${formatTime(slice.startMs)}-${formatTime(slice.endMs)}`} onClick={() => props.onSelectRange?.({ sourceAssetId: slice.sourceAssetId, startMs: slice.startMs, endMs: slice.endMs })}>
                  <strong>{slice.semanticSummary}</strong>
                  <span>{slice.role} · {formatTime(slice.startMs)}-{formatTime(slice.endMs)}</span>
                </button>
                <div className="videoops-slice-tags">{slice.valueDimensions.map((value) => <span key={value}>{value}</span>)}</div>
                <div className="videoops-slice-range">
                  <label>开始<input aria-label={`${slice.semanticSummary} 开始秒`} type="number" min="0" step="0.1" value={draft.startSec} onChange={(event) => setDrafts((current) => ({ ...current, [slice.id]: { ...draft, startSec: event.target.value } }))} /></label>
                  <label>结束<input aria-label={`${slice.semanticSummary} 结束秒`} type="number" min="0" step="0.1" value={draft.endSec} onChange={(event) => setDrafts((current) => ({ ...current, [slice.id]: { ...draft, endSec: event.target.value } }))} /></label>
                  <button type="button" disabled={busy} onClick={() => void patchSlice(slice.id, { startMs: Math.round(Number(draft.startSec) * 1000), endMs: Math.round(Number(draft.endSec) * 1000) })}>保存片段范围</button>
                  <button type="button" disabled={busy} onClick={() => void patchSlice(slice.id, { enabled: slice.enabled === false })}>{slice.enabled === false ? "启用片段" : "停用片段"}</button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {error ? <p className="videoops-slice-error">{error}</p> : null}
    </section>
  );
}
