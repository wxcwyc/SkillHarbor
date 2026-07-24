"use client";

import React, { useEffect, useState } from "react";
import type { VideoSlicePanelValue } from "./video-slice-panel";

export type VideoPortraitPanelValue = {
  id: string;
  version: number;
  status: "draft" | "needs_review" | "needs_confirmation" | "confirmed" | "stale";
  staleReason?: string;
  summary: string;
  structure: string[];
  operationalAssessment?: {
    suitableUses: string[];
    unsuitableUses: string[];
  };
  selection?: {
    recommendedUnitIds: string[];
    groups: Array<{ id: string; unitIds: string[]; recommendedUnitId: string }>;
    reasons: Record<string, string>;
    representativeScores: Record<string, number>;
  };
  timelineUnits: Array<{
    id: string;
    sourceAssetId: string;
    startMs: number;
    endMs: number;
    role: string;
    summary: string;
    evidenceIds: string[];
    contentTags: string[];
    eventTags: string[];
    emotionTags: string[];
    operationalTags: string[];
    useScores: { highlight: number; hook: number; proof: number; payoff: number; conversion: number; context: number };
    bestUse?: string;
    notGoodFor: string[];
    editHint?: string;
  }>;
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
  onSlicesCreated?: (slices: VideoSlicePanelValue[]) => void;
  onRequestStage?: (stage: "slices") => void;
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

function staleReasonText(reason?: string) {
  if (reason === "confirmation_changed") return "已确认的视频信息发生变化，需要重新生成画像。";
  if (reason === "analysis_changed") return "视频分析结果发生变化，需要重新生成画像。";
  if (reason === "evidence_changed") return "补充资料发生变化，需要重新生成画像。";
  if (reason === "entity_changed") return "识别对象资料发生变化，需要重新生成画像。";
  return "上游内容发生变化，需要重新生成画像。";
}

function roleText(role: string) {
  const labels: Record<string, string> = {
    setup: "铺垫",
    context: "背景",
    hook: "开场",
    proof: "证明",
    action: "过程",
    conflict: "冲突",
    turning_point: "转折",
    payoff: "收束",
    result: "结果",
    transition: "转场",
    step: "步骤",
    content: "内容",
  };
  return labels[role] ?? role;
}

function dimensionText(dimension: string) {
  const labels: Record<string, string> = {
    highlight: "高光",
    hook: "开场",
    proof: "证明",
    payoff: "收束",
    conversion: "转化",
    context: "背景",
    skill: "操作",
    emotion: "情绪",
    utility: "实用",
    environment: "环境",
  };
  return labels[dimension] ?? dimension;
}

type CandidateTier = "core" | "supporting" | "optional";

function candidateTier(unit: VideoPortraitPanelValue["timelineUnits"][number]): CandidateTier {
  const primaryScore = Math.max(
    unit.useScores.highlight,
    unit.useScores.hook,
    unit.useScores.proof,
    unit.useScores.payoff,
    unit.useScores.conversion,
  );
  if (primaryScore >= 0.7) return "core";
  if (primaryScore >= 0.4 || unit.useScores.context >= 0.55) return "supporting";
  return "optional";
}

function tierText(tier: CandidateTier) {
  if (tier === "core") return "核心候选";
  if (tier === "supporting") return "辅助候选";
  return "备选";
}

function defaultSelectedUnitIds(value: VideoPortraitPanelValue | null) {
  if (value?.selection) {
    const available = new Set(value.timelineUnits.map((unit) => unit.id));
    return value.selection.recommendedUnitIds.filter((id) => available.has(id));
  }
  return value?.timelineUnits
    .filter((unit) => candidateTier(unit) !== "optional")
    .map((unit) => unit.id) ?? [];
}

export function VideoPortraitPanel({
  jobId,
  analysisId,
  onSelectRange,
  onStatusChange,
  onSlicesCreated,
  onRequestStage,
}: Props) {
  const [portrait, setPortrait] = useState<VideoPortraitPanelValue | null>(null);
  const [summary, setSummary] = useState("");
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function apply(next: VideoPortraitPanelValue | null, resetSelection = false) {
    setPortrait(next);
    setSummary(next?.summary ?? "");
    if (resetSelection) setSelectedUnitIds(defaultSelectedUnitIds(next));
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
      .then(async (body: { portraits?: VideoPortraitPanelValue[] }) => {
        const next = body.portraits?.[0] ?? null;
        if (cancelled) return;
        apply(next, true);
        if (next?.status !== "confirmed") return;
        try {
          const response = await fetch(
            `/api/video/slices?jobId=${encodeURIComponent(jobId)}&portraitId=${encodeURIComponent(next.id)}`,
          );
          if (!response.ok) return;
          const payload = await response.json() as { slices?: VideoSlicePanelValue[] };
          if (cancelled || !payload.slices?.length) return;
          setSelectedUnitIds([
            ...new Set(
              payload.slices
                .filter((slice) => slice.enabled !== false)
                .flatMap((slice) => slice.portraitTimelineUnitIds),
            ),
          ]);
        } catch {
          // Default scoring remains usable when persisted slice choices cannot be restored.
        }
      })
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
      apply(body.portrait, true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "视频画像生成失败");
    } finally {
      setBusy(false);
    }
  }

  async function requestPortraitPatch(current: VideoPortraitPanelValue, body: Record<string, unknown>) {
    const response = await fetch(`/api/video/portraits/${encodeURIComponent(current.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await response.json() as { portrait?: VideoPortraitPanelValue; error?: string };
    if (!response.ok || !payload.portrait) throw new Error(payload.error ?? "视频画像更新失败");
    apply(payload.portrait);
    return payload.portrait;
  }

  async function patch(body: Record<string, unknown>) {
    if (!portrait) return;
    setBusy(true);
    setError(null);
    try {
      await requestPortraitPatch(portrait, body);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "视频画像更新失败");
    } finally {
      setBusy(false);
    }
  }

  async function saveSelectionAndContinue() {
    if (!portrait || !jobId || selectedUnitIds.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      let current = portrait;
      if (current.status === "needs_confirmation" && summary.trim() !== current.summary) {
        current = await requestPortraitPatch(current, { summary: summary.trim() });
      }
      if (current.status === "needs_confirmation") {
        current = await requestPortraitPatch(current, { action: "confirm" });
      }
      if (current.status !== "confirmed") throw new Error("请先补足证据并确认视频画像");

      const response = await fetch("/api/video/slices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId, videoPortraitId: current.id }),
      });
      const payload = await response.json() as { slices?: VideoSlicePanelValue[]; error?: string; message?: string };
      if (!response.ok || !payload.slices) throw new Error(payload.message ?? payload.error ?? "内容切片生成失败");

      const selected = new Set(selectedUnitIds);
      const nextSlices: VideoSlicePanelValue[] = [];
      for (const slice of payload.slices) {
        const enabled = slice.portraitTimelineUnitIds.some((id) => selected.has(id));
        if (slice.enabled === enabled) {
          nextSlices.push(slice);
          continue;
        }
        const patchResponse = await fetch("/api/video/slices", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: slice.id, enabled }),
        });
        const patchPayload = await patchResponse.json() as { slice?: VideoSlicePanelValue; error?: string; message?: string };
        if (!patchResponse.ok || !patchPayload.slice) throw new Error(patchPayload.message ?? patchPayload.error ?? "切片选择保存失败");
        nextSlices.push(patchPayload.slice);
      }
      onSlicesCreated?.(nextSlices);
      onRequestStage?.("slices");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "切片选择保存失败");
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
          {portrait.status === "stale" ? (
            <>
              <p style={s.error}>{staleReasonText(portrait.staleReason)}</p>
              <button type="button" style={s.primary} disabled={busy || !jobId || !analysisId} onClick={() => void generate()}>
                {busy ? "重新生成中..." : "重新生成视频画像"}
              </button>
            </>
          ) : null}
          {portrait.status === "needs_review" ? <p style={s.error}>当前分析没有形成可由字幕、OCR 或画面证据验证的内容事件，请补充资料并重新分析。</p> : null}
          <textarea aria-label="画像摘要" style={s.textarea} value={summary} disabled={portrait.status === "confirmed" || portrait.status === "stale"} onChange={(event) => setSummary(event.target.value)} />
          <div style={s.actions}>
            {portrait.status === "needs_confirmation" ? (
              <button type="button" style={s.secondary} disabled={busy || summary.trim() === portrait.summary} onClick={() => void patch({ summary: summary.trim() })}>保存修正</button>
            ) : <span />}
            <span style={s.selectionCount}>
              已选 {selectedUnitIds.length}/{portrait.timelineUnits.length}
              {portrait.selection ? ` · 系统推荐 ${portrait.selection.recommendedUnitIds.length}` : ""}
            </span>
          </div>
          <div style={s.meta}>
            <span>质量 {Math.round(portrait.quality.score * 100)}%</span>
            <span>{portrait.generation.mode === "llm" ? `AI ${portrait.generation.model ?? ""}` : "确定性降级"}</span>
          </div>
          {portrait.operationalAssessment?.suitableUses.length ? (
            <div style={s.assessment}>
              <small>整段素材适合</small>
              <span style={s.assessmentUses}>{portrait.operationalAssessment.suitableUses.map((item) => <strong key={item}>{item}</strong>)}</span>
              {portrait.operationalAssessment.unsuitableUses.length
                ? <small>不适合：{portrait.operationalAssessment.unsuitableUses.join("、")}</small>
                : null}
            </div>
          ) : null}
          <div style={s.tags}>{portrait.structure.map((item) => <span key={item}>{item}</span>)}</div>
          <div style={s.units}>
            {portrait.timelineUnits.length === 0 ? <p style={s.hint}>暂无可确认的时间轴事件</p> : portrait.timelineUnits.map((unit) => {
              const tier = candidateTier(unit);
              const selected = selectedUnitIds.includes(unit.id);
              const recommended = portrait.selection?.recommendedUnitIds.includes(unit.id) ?? false;
              const representativeScore = portrait.selection?.representativeScores[unit.id];
              const primaryScore = Math.max(
                unit.useScores.highlight,
                unit.useScores.hook,
                unit.useScores.proof,
                unit.useScores.payoff,
                unit.useScores.conversion,
              );
              const tags = [...new Set([...unit.contentTags, ...unit.eventTags, ...unit.emotionTags, ...unit.operationalTags])];
              return (
                <article key={unit.id} style={{ ...s.unit, ...(selected ? s.unitSelected : {}) }}>
                  <label style={s.unitSelect}>
                    <input
                      type="checkbox"
                      aria-label={`保留 ${unit.summary}`}
                      checked={selected}
                      onChange={(event) => setSelectedUnitIds((current) =>
                        event.target.checked
                          ? [...current, unit.id]
                          : current.filter((id) => id !== unit.id)
                      )}
                    />
                    <span style={s.unitTitle}>
                      <strong>{unit.summary}</strong>
                      <small>{roleText(unit.role)} · {time(unit.startMs)}-{time(unit.endMs)}</small>
                    </span>
                  </label>
                  <span style={s.unitMeta}>
                    {recommended ? <small style={s.tierCore}>系统推荐</small> : null}
                    <small style={tier === "core" ? s.tierCore : tier === "supporting" ? s.tierSupporting : s.tierOptional}>{tierText(tier)}</small>
                    {representativeScore !== undefined ? <small>代表分 {Math.round(representativeScore * 100)}</small> : null}
                    <small>用途分 {Math.round(primaryScore * 100)}</small>
                    <small>{unit.evidenceIds.length} 条证据</small>
                    <button type="button" style={s.previewButton} aria-label={`预览 ${unit.summary}`} onClick={() => onSelectRange?.({ sourceAssetId: unit.sourceAssetId, startMs: unit.startMs, endMs: unit.endMs })}>预览</button>
                  </span>
                  {portrait.selection?.reasons[unit.id] ? (
                    <small style={recommended ? s.selectionRecommended : s.selectionReason}>
                      {portrait.selection.reasons[unit.id]}
                    </small>
                  ) : null}
                  {unit.bestUse ? <small style={s.bestUse}>适合：{unit.bestUse}</small> : null}
                  <details style={s.details}>
                    <summary>查看评分与剪辑建议</summary>
                    <span style={s.scoreRow}>
                      {(["highlight", "hook", "proof", "payoff", "conversion", "context"] as const).map((key) => (
                        <small key={key}>{dimensionText(key)} {Math.round(unit.useScores[key] * 100)}</small>
                      ))}
                    </span>
                    {tags.length ? <span style={s.unitTags}>{tags.map((tag) => <small key={tag}>{tag}</small>)}</span> : null}
                    {unit.notGoodFor.length ? <small style={s.notGoodFor}>不适合：{unit.notGoodFor.join("、")}</small> : null}
                    {unit.editHint ? <small style={s.editHint}>剪辑：{unit.editHint}</small> : null}
                  </details>
                </article>
              );
            })}
          </div>
          {portrait.timelineUnits.length ? (
            <button
              type="button"
              style={s.primary}
              disabled={busy || selectedUnitIds.length === 0 || portrait.status === "needs_review" || portrait.status === "stale"}
              onClick={() => void saveSelectionAndContinue()}
            >
              {busy ? "保存中..." : "保存选择并进入切片"}
            </button>
          ) : null}
          <div style={s.valueGrid}>{portrait.valueMap.map((item) => <span key={item.dimension}>{dimensionText(item.dimension)} {Math.round(item.score * 100)}</span>)}</div>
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
  selectionCount: { display: "flex", alignItems: "center", justifyContent: "flex-end", fontSize: 11, color: "rgba(255,255,255,0.56)" },
  primary: { minHeight: 30, border: 0, borderRadius: 4, background: "#bf5a36", color: "white", fontWeight: 600, fontSize: 11, cursor: "pointer" },
  secondary: { minHeight: 30, border: "1px solid rgba(255,255,255,0.12)", borderRadius: 4, background: "rgba(255,255,255,0.06)", color: "inherit", fontSize: 11, cursor: "pointer" },
  meta: { display: "flex", justifyContent: "space-between", fontSize: 10, color: "rgba(255,255,255,0.42)" },
  assessment: { display: "grid", gap: 5, padding: 8, borderLeft: "2px solid rgba(75,196,212,0.6)", background: "rgba(75,196,212,0.05)", fontSize: 10, color: "rgba(255,255,255,0.58)" },
  assessmentUses: { display: "flex", flexWrap: "wrap", gap: 6, color: "rgba(255,255,255,0.82)" },
  tags: { display: "flex", flexWrap: "wrap", gap: 4, fontSize: 10, color: "rgba(255,255,255,0.6)" },
  units: { display: "grid", gap: 4 },
  unit: { display: "grid", gap: 7, width: "100%", textAlign: "left", border: "1px solid rgba(255,255,255,0.09)", borderRadius: 4, background: "rgba(255,255,255,0.035)", color: "inherit", padding: 9 },
  unitSelected: { borderColor: "rgba(191,90,54,0.62)", background: "rgba(191,90,54,0.08)" },
  unitSelect: { display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" },
  unitTitle: { display: "grid", gap: 3, minWidth: 0 },
  unitMeta: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, color: "rgba(255,255,255,0.52)" },
  tierCore: { color: "#a9d8b8" },
  tierSupporting: { color: "#d8c38d" },
  tierOptional: { color: "rgba(255,255,255,0.42)" },
  previewButton: { marginLeft: "auto", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 4, background: "transparent", color: "inherit", padding: "3px 8px", cursor: "pointer", fontSize: 10 },
  details: { display: "grid", gap: 7, color: "rgba(255,255,255,0.48)", fontSize: 10 },
  scoreRow: { display: "grid", gridTemplateColumns: "repeat(6, minmax(0, 1fr))", gap: 4, color: "rgba(255,255,255,0.58)", fontSize: 9 },
  unitTags: { display: "flex", flexWrap: "wrap", gap: 4 },
  bestUse: { color: "#9fd5b3", lineHeight: 1.4 },
  selectionRecommended: { color: "#9fd5b3", lineHeight: 1.4 },
  selectionReason: { color: "rgba(255,255,255,0.46)", lineHeight: 1.4 },
  notGoodFor: { color: "#e7a69d", lineHeight: 1.4 },
  editHint: { color: "#d8c38d", lineHeight: 1.4 },
  valueGrid: { display: "flex", flexWrap: "wrap", gap: 6, fontSize: 10, color: "rgba(255,255,255,0.52)" },
  constraint: { margin: 0, fontSize: 11, color: "#d4b777" },
  risk: { margin: 0, fontSize: 11, color: "#ef8e82" },
  error: { margin: 0, fontSize: 11, color: "#ef8e82" },
};
