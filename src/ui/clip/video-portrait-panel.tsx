"use client";

import React, { useEffect, useState } from "react";

export type VideoPortraitPanelValue = {
  id: string;
  version: number;
  status: "draft" | "needs_review" | "needs_confirmation" | "confirmed" | "stale";
  staleReason?: string;
  summary: string;
  structure: string[];
  timelineUnits: Array<{ id: string; sourceAssetId: string; startMs: number; endMs: number; role: string; summary: string; evidenceIds: string[] }>;
  valueMap: Array<{ dimension: string; score: number }>;
  integrityConstraints: string[];
  risks: string[];
  quality: { score: number; completeness: number; timedEvidenceCoverage: number };
  degradedReasons: string[];
  generation: { mode: "llm" | "deterministic"; model?: string };
};

type Props = {
  jobId?: string;
  analysisId?: string;
  onSelectRange?: (range: { sourceAssetId: string; startMs: number; endMs: number }) => void;
  onStatusChange?: (portrait: VideoPortraitPanelValue | null) => void;
};

function time(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function degradedReasonText(reason: string) {
  if (reason === "partition_failures") return "部分时段分析失败，可重试缺失时段后重新生成画像。";
  if (reason === "missing_transcript") return "未取得有效字幕，画像主要依据画面与补充资料。";
  if (reason === "limited_visual_context") return "画面证据覆盖有限，请重点核对关键事件。";
  if (reason === "global_understanding_needs_review") return "全局内容理解仍需人工核对。";
  return "分析证据存在缺口，请核对后使用。";
}

export function VideoPortraitPanel({ jobId, analysisId, onSelectRange, onStatusChange }: Props) {
  const [portrait, setPortrait] = useState<VideoPortraitPanelValue | null>(null);
  const [summary, setSummary] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function apply(next: VideoPortraitPanelValue | null) {
    setPortrait(next);
    setSummary(next?.summary ?? "");
    onStatusChange?.(next);
  }

  useEffect(() => {
    if (!jobId) {
      apply(null);
      return;
    }
    let cancelled = false;
    void fetch(`/api/video/portraits?jobId=${encodeURIComponent(jobId)}`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("视频画像加载失败")))
      .then((body: { portraits?: VideoPortraitPanelValue[] }) => { if (!cancelled) apply(body.portraits?.[0] ?? null); })
      .catch((reason) => { if (!cancelled) setError(reason instanceof Error ? reason.message : "视频画像加载失败"); });
    return () => { cancelled = true; };
  }, [jobId]);

  async function generate() {
    if (!jobId || !analysisId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/video/portraits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, analysisBundleIds: [analysisId] }),
      });
      const body = await response.json() as { portrait?: VideoPortraitPanelValue; error?: string; message?: string };
      if (!response.ok || !body.portrait) throw new Error(body.message ?? body.error ?? "视频画像生成失败");
      apply(body.portrait);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "视频画像生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function patch(body: Record<string, unknown>) {
    if (!portrait) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/video/portraits/${encodeURIComponent(portrait.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json() as { portrait?: VideoPortraitPanelValue; error?: string };
      if (!response.ok || !payload.portrait) throw new Error(payload.error ?? "视频画像更新失败");
      apply(payload.portrait);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "视频画像更新失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={s.root} aria-label="视频画像">
      <div style={s.heading}>
        <strong>视频画像</strong>
        <span>{portrait ? `${portrait.status === "confirmed" ? "已确认" : portrait.status === "stale" ? "已失效" : portrait.status === "needs_review" ? "证据不足" : "待确认"} v${portrait.version}` : "未生成"}</span>
      </div>
      {!portrait ? (
        <>
          <p style={s.hint}>尚未生成视频画像</p>
          <button type="button" style={s.primary} disabled={busy || !jobId || !analysisId} onClick={() => void generate()}>
            {busy ? "生成中..." : "生成视频画像"}
          </button>
        </>
      ) : (
        <>
          {portrait.status === "stale" ? <p style={s.error}>上游内容已变化：{portrait.staleReason ?? "需要重新生成"}</p> : null}
          {portrait.status === "needs_review" ? <p style={s.error}>当前分析没有形成可由字幕、OCR 或画面证据验证的内容事件，请补充资料并重新分析。</p> : null}
          <textarea aria-label="画像摘要" style={s.textarea} value={summary} disabled={portrait.status === "confirmed" || portrait.status === "stale"} onChange={(event) => setSummary(event.target.value)} />
          <div style={s.actions}>
            <button type="button" style={s.secondary} disabled={busy || portrait.status !== "needs_confirmation" || summary.trim() === portrait.summary} onClick={() => void patch({ summary: summary.trim() })}>保存修正</button>
            <button type="button" style={s.primary} disabled={busy || portrait.status !== "needs_confirmation"} onClick={() => void patch({ action: "confirm" })}>确认视频画像</button>
          </div>
          <div style={s.meta}>
            <span>质量 {Math.round(portrait.quality.score * 100)}%</span>
            <span>{portrait.generation.mode === "llm" ? `AI ${portrait.generation.model ?? ""}` : "确定性降级"}</span>
          </div>
          <div style={s.tags}>{portrait.structure.map((item) => <span key={item}>{item}</span>)}</div>
          <div style={s.units}>
            {portrait.timelineUnits.length === 0 ? <p style={s.hint}>暂无可确认的时间轴事件</p> : portrait.timelineUnits.map((unit) => (
              <button key={unit.id} type="button" style={s.unit} onClick={() => onSelectRange?.({ sourceAssetId: unit.sourceAssetId, startMs: unit.startMs, endMs: unit.endMs })}>
                <span><strong>{unit.summary}</strong><small>{unit.role} · {time(unit.startMs)}-{time(unit.endMs)}</small></span>
                <small>{unit.evidenceIds.length} 条资料</small>
              </button>
            ))}
          </div>
          <div style={s.valueGrid}>{portrait.valueMap.map((item) => <span key={item.dimension}>{item.dimension} {Math.round(item.score * 100)}</span>)}</div>
          {portrait.integrityConstraints.map((item) => <p key={item} style={s.constraint}>完整性：{item}</p>)}
          {portrait.risks.map((item) => <p key={item} style={s.risk}>风险：{item}</p>)}
          {[...new Set(portrait.degradedReasons.map(degradedReasonText))].map((reason) => <p key={reason} style={s.hint}>{reason}</p>)}
        </>
      )}
      {error ? <p style={s.error}>{error}</p> : null}
    </section>
  );
}

const s: Record<string, React.CSSProperties> = {
  root: { display: "flex", flexDirection: "column", gap: 8, padding: 12, borderTop: "1px solid rgba(255,255,255,0.08)" },
  heading: { display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: "rgba(255,255,255,0.72)" },
  hint: { margin: 0, fontSize: 11, color: "rgba(255,255,255,0.42)", lineHeight: 1.45 },
  textarea: { minHeight: 76, resize: "vertical", borderRadius: 4, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(0,0,0,0.2)", color: "inherit", padding: 8, fontSize: 12, lineHeight: 1.45 },
  actions: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 },
  primary: { minHeight: 30, border: 0, borderRadius: 4, background: "#bf5a36", color: "white", fontWeight: 600, fontSize: 11, cursor: "pointer" },
  secondary: { minHeight: 30, border: "1px solid rgba(255,255,255,0.12)", borderRadius: 4, background: "rgba(255,255,255,0.06)", color: "inherit", fontSize: 11, cursor: "pointer" },
  meta: { display: "flex", justifyContent: "space-between", fontSize: 10, color: "rgba(255,255,255,0.42)" },
  tags: { display: "flex", flexWrap: "wrap", gap: 4, fontSize: 10, color: "rgba(255,255,255,0.6)" },
  units: { display: "grid", gap: 4 },
  unit: { display: "flex", justifyContent: "space-between", gap: 8, textAlign: "left", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 4, background: "rgba(255,255,255,0.035)", color: "inherit", padding: 7, cursor: "pointer" },
  valueGrid: { display: "flex", flexWrap: "wrap", gap: 6, fontSize: 10, color: "rgba(255,255,255,0.52)" },
  constraint: { margin: 0, fontSize: 11, color: "#d4b777" },
  risk: { margin: 0, fontSize: 11, color: "#ef8e82" },
  error: { margin: 0, fontSize: 11, color: "#ef8e82" },
};
