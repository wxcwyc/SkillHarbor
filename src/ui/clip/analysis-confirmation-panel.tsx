"use client";

import React, { useEffect, useState } from "react";
import type { VideoAnalysisBundle } from "../../video/types";

type Classification = {
  contentType: string;
  confidence: number;
  objective?: string;
  reasons: string[];
  selectedProfileId?: string;
};

type Candidate = {
  candidateId: string;
  label: string;
  entityType: string;
  confidence: number;
  sourceKinds: string[];
};

type Confirmation = {
  entity: { label: string };
  reuseScope: "asset" | "entity";
};

type Payload = {
  classification: Classification;
  candidates: Candidate[];
  information?: {
    summary: string;
    transcriptSegments: number;
    meaningfulTranscriptSegments: number;
    visualCandidates: number;
    validatedVisualEvents: number;
    keyEvents: number;
    supportingContext: number;
    entityReferenceSources: number;
    llmModel?: string;
    needsReview?: boolean;
    degradedReason?: string;
  };
  confirmation?: Confirmation | null;
  confirmationNeedsReview?: boolean;
};

const CONTENT_TYPES = ["game", "short_drama", "knowledge", "seeding", "local_life", "tutorial", "product_review", "interview", "vlog", "unknown"];
const ENTITY_TYPES = ["game", "product", "person", "place", "series", "topic", "brand"];
const CONTENT_TYPE_LABELS: Record<string, string> = {
  game: "游戏",
  short_drama: "短剧",
  knowledge: "知识",
  seeding: "种草",
  local_life: "本地生活",
  tutorial: "教程",
  product_review: "产品测评",
  interview: "访谈",
  vlog: "生活记录",
  unknown: "其他",
};
const ENTITY_TYPE_LABELS: Record<string, string> = {
  game: "游戏",
  product: "产品",
  person: "人物",
  place: "地点",
  series: "系列",
  topic: "主题",
  brand: "品牌",
};
const SOURCE_KIND_LABELS: Record<string, string> = {
  title: "标题",
  platform_metadata: "平台信息",
  transcript: "字幕",
  ocr: "画面文字",
  visual_summary: "画面理解",
  supporting_context: "补充资料",
};

function entityTypeForContentType(contentType: string) {
  if (contentType === "game") return "game";
  if (contentType === "seeding" || contentType === "product_review") return "product";
  if (contentType === "local_life") return "place";
  if (contentType === "interview") return "person";
  return "topic";
}

function isCompleteEvent(event: NonNullable<VideoAnalysisBundle["localEventObservations"]>[number]) {
  return Boolean(event.subject.trim() && event.action.trim() && event.result.trim());
}

export function AnalysisConfirmationPanel({
  analysisId,
  analysisBundle,
  onConfirmationChange,
  onConfirmed,
}: {
  analysisId?: string;
  analysisBundle?: VideoAnalysisBundle | null;
  onConfirmationChange?: (confirmation: Confirmation | null) => void;
  onConfirmed?: (confirmation: Confirmation) => void;
}) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [contentType, setContentType] = useState("unknown");
  const [candidateId, setCandidateId] = useState("");
  const [entityType, setEntityType] = useState("topic");
  const [label, setLabel] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPayload(null);
    setConfirmation(null);
    onConfirmationChange?.(null);
    setError(null);
    if (!analysisId) return;
    let cancelled = false;
    void fetch(`/api/video/analyses/${encodeURIComponent(analysisId)}/confirmation`)
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("分析确认信息加载失败")))
      .then((body: Payload) => {
        if (cancelled) return;
        const first = body.candidates[0];
        setPayload(body);
        setContentType(body.classification.contentType);
        setCandidateId(first?.candidateId ?? "");
        setEntityType(first?.entityType ?? entityTypeForContentType(body.classification.contentType));
        setLabel(first?.label ?? "");
        setConfirmation(body.confirmation ?? null);
        onConfirmationChange?.(body.confirmation ?? null);
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "分析确认信息加载失败");
      });
    return () => { cancelled = true; };
  }, [analysisId, onConfirmationChange]);

  function selectCandidate(id: string) {
    const candidate = payload?.candidates.find((item) => item.candidateId === id);
    setCandidateId(id);
    if (candidate) {
      setLabel(candidate.label);
      setEntityType(candidate.entityType);
    }
  }

  async function confirm() {
    if (!analysisId || !payload || !label.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/video/analyses/${encodeURIComponent(analysisId)}/confirmation`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classification: { ...payload.classification, contentType },
          entity: { candidateId: candidateId || undefined, label: label.trim(), entityType },
        }),
      });
      const body = await response.json() as { confirmation?: Confirmation; error?: string };
      if (!response.ok || !body.confirmation) throw new Error(body.error ?? "确认失败");
      setConfirmation(body.confirmation);
      onConfirmationChange?.(body.confirmation);
      onConfirmed?.(body.confirmation);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "确认失败");
    } finally {
      setBusy(false);
    }
  }

  const globalUnderstanding = analysisBundle?.globalUnderstanding;
  const localEvents = (analysisBundle?.localEventObservations ?? []).filter(isCompleteEvent);
  const orderedEvents = globalUnderstanding
    ? globalUnderstanding.keyEventIds
      .map((id) => localEvents.find((event) => event.id === id))
      .filter((event): event is NonNullable<typeof event> => Boolean(event))
    : localEvents;
  const representativeEvents = orderedEvents
    .filter((event) => event.confidence >= 0.7)
    .slice(0, 5);
  const missingRanges = analysisBundle?.analysisPartitions?.filter((partition) => partition.status === "failed") ?? [];

  return (
    <section style={s.root} aria-label="分析确认">
      <div style={s.heading}>
        <strong>视频信息</strong>
        <span>{confirmation ? `已确认 ${confirmation.entity.label}` : analysisId ? "待确认" : "待分析"}</span>
      </div>
      {!analysisId ? <p style={s.hint}>系统将结合视频证据、补充资料与可信来源生成内容信息，完成后请核对并修正。</p> : null}
      {payload ? (
        <>
          {payload.information ? (
            <div style={s.information}>
              {payload.information.summary.trim() !== globalUnderstanding?.theme.trim()
                ? <p>{payload.information.summary}</p>
                : null}
              <small>
                {payload.information.llmModel ? `LLM ${payload.information.llmModel}` : "LLM 未记录"}
                {` · 字幕片段 ${payload.information.transcriptSegments} 段 · 有效语义 ${payload.information.meaningfulTranscriptSegments} 段`}
                {` · 视觉候选 ${payload.information.visualCandidates} 个 · 有效事件 ${payload.information.validatedVisualEvents} 个 · 代表事件 ${payload.information.keyEvents} 个 · 分析资料 ${payload.information.supportingContext} 条 · 实体参考 ${payload.information.entityReferenceSources} 条`}
              </small>
              {payload.information.needsReview ? (
                <span style={s.reviewWarning}>
                  部分结果需要人工复核{payload.information.degradedReason ? `：${payload.information.degradedReason}` : ""}
                </span>
              ) : null}
              {payload.confirmationNeedsReview ? (
                <span style={s.reviewWarning}>历史对象名称包含无效内容，请重新选择或填写后确认。</span>
              ) : null}
            </div>
          ) : null}
          {globalUnderstanding ? (
            <section style={s.understanding} aria-label="事件理解结果">
              <div style={s.understandingHeading}>
                <div><small>视频主题</small><strong>{globalUnderstanding.theme}</strong></div>
                <span>事实识别可信度 {Math.round(globalUnderstanding.confidence * 100)}%</span>
              </div>
              <div style={s.structure}>{globalUnderstanding.contentStructure.map((item) => <span key={item}>{item}</span>)}</div>
              {globalUnderstanding.valueOpportunities.length > 0 ? (
                <div style={s.valueSummary}>
                  <small>素材价值</small>
                  <span>{globalUnderstanding.valueOpportunities.map((item) => <strong key={item}>{item}</strong>)}</span>
                </div>
              ) : null}
              <small style={s.sectionLabel}>代表事件</small>
              <div style={s.events}>
                {representativeEvents.map((event) => (
                  <article key={event.id} style={s.event}>
                    <div style={s.eventHeading}><strong>{event.subject} · {event.action}</strong><time>{formatTime(event.startMs)}-{formatTime(event.endMs)}</time></div>
                    <p>结果：{event.result}</p>
                    <small>
                      画面帧 {event.frameReferences.length} · 证据 {event.evidenceIds.length} 条 · 识别可信度 {Math.round(event.confidence * 100)}%
                      {event.confidence < 0.75 ? " · 待核对" : ""}
                    </small>
                    {event.uncertainty.length > 0 ? <p style={s.uncertainty}>待核对：{event.uncertainty.join("；")}</p> : null}
                  </article>
                ))}
              </div>
              {globalUnderstanding.missingContext.length > 0 ? <p style={s.missing}>上下文待补充：{globalUnderstanding.missingContext.join("；")}</p> : null}
              {missingRanges.map((partition) => <p key={partition.id} style={s.missing}>缺失时段 {formatTime(partition.startMs)}-{formatTime(partition.endMs)}</p>)}
            </section>
          ) : null}
          <label style={s.field}>内容类型（可修正）
            <select
              aria-label="内容分类"
              style={s.control}
              value={contentType}
              onChange={(event) => {
                const nextContentType = event.target.value;
                setContentType(nextContentType);
                setCandidateId("");
                setEntityType(entityTypeForContentType(nextContentType));
              }}
            >
              {CONTENT_TYPES.map((value) => <option key={value} value={value}>{CONTENT_TYPE_LABELS[value] ?? value}</option>)}
            </select>
          </label>
          <div style={s.reasons}>
            {payload.classification.reasons.map((reason) => <span key={reason}>{reason}</span>)}
          </div>
          {payload.candidates.length > 0 ? (
            <div style={s.candidates}>
              {payload.candidates.map((candidate) => (
                <label key={candidate.candidateId} style={s.candidate}>
                  <input type="radio" name={`entity-${analysisId}`} checked={candidateId === candidate.candidateId} onChange={() => selectCandidate(candidate.candidateId)} />
                  <span>
                    <strong>{candidate.label}</strong>
                    <small>
                      {candidate.sourceKinds.every((kind) => kind === "supporting_context")
                        ? `资料候选 · ${Math.round(candidate.confidence * 100)}% · 来源：补充资料，画面尚未独立验证`
                        : `${Math.round(candidate.confidence * 100)}% · ${candidate.sourceKinds.map((kind) => SOURCE_KIND_LABELS[kind] ?? kind).join(" + ")}`}
                    </small>
                  </span>
                </label>
              ))}
            </div>
          ) : null}
          <label style={s.field}>识别对象（可修正）
            <input aria-label="对象名称" style={s.control} value={label} onChange={(event) => { setLabel(event.target.value); setCandidateId(""); }} placeholder="游戏、产品、人物、地点或主题" />
          </label>
          <label style={s.field}>对象类型（可修正）
            <select aria-label="对象类型" style={s.control} value={entityType} onChange={(event) => { setEntityType(event.target.value); setCandidateId(""); }}>
              {ENTITY_TYPES.map((value) => <option key={value} value={value}>{ENTITY_TYPE_LABELS[value] ?? value}</option>)}
            </select>
          </label>
          <button type="button" style={s.button} disabled={busy || !label.trim()} onClick={() => void confirm()}>
            {busy ? "确认中..." : "确认视频信息"}
          </button>
        </>
      ) : null}
      {error ? <p style={s.error}>{error}</p> : null}
    </section>
  );
}

function formatTime(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const s: Record<string, React.CSSProperties> = {
  root: { display: "flex", flexDirection: "column", gap: 8, padding: 12, borderTop: "1px solid rgba(255,255,255,0.08)" },
  heading: { display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, color: "rgba(255,255,255,0.7)" },
  hint: { margin: 0, fontSize: 11, color: "rgba(255,255,255,0.42)", lineHeight: 1.45 },
  information: { display: "grid", gap: 5, padding: 9, border: "1px solid rgba(255,255,255,0.1)", borderRadius: 4, background: "rgba(255,255,255,0.035)", color: "rgba(255,255,255,0.78)", fontSize: 12, lineHeight: 1.55 },
  understanding: { display: "grid", gap: 8, padding: "4px 0 8px", borderBottom: "1px solid rgba(255,255,255,0.08)" },
  understandingHeading: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, color: "rgba(255,255,255,0.8)" },
  sectionLabel: { color: "rgba(255,255,255,0.52)", fontSize: 10 },
  structure: { display: "flex", flexWrap: "wrap", gap: 5, fontSize: 10, color: "rgba(255,255,255,0.55)" },
  valueSummary: { display: "grid", gap: 4, fontSize: 10, color: "rgba(255,255,255,0.52)" },
  events: { display: "grid", gap: 6 },
  event: { display: "grid", gap: 3, padding: "7px 0 7px 9px", borderLeft: "2px solid rgba(75,196,212,0.6)", fontSize: 11, color: "rgba(255,255,255,0.66)" },
  eventHeading: { display: "flex", justifyContent: "space-between", gap: 8, color: "rgba(255,255,255,0.84)" },
  uncertainty: { margin: 0, color: "#e8aa72" },
  missing: { margin: 0, color: "#e8aa72", fontSize: 11 },
  reviewWarning: { color: "#e8aa72", fontSize: 11 },
  field: { display: "grid", gap: 4, fontSize: 11, color: "rgba(255,255,255,0.48)" },
  control: { width: "100%", minWidth: 0, height: 30, borderRadius: 4, border: "1px solid rgba(255,255,255,0.12)", background: "#201814", color: "inherit", padding: "0 8px", fontSize: 12 },
  reasons: { display: "grid", gap: 3, fontSize: 11, color: "rgba(255,255,255,0.5)" },
  candidates: { display: "grid", gap: 4 },
  candidate: { display: "flex", gap: 7, alignItems: "flex-start", padding: 6, border: "1px solid rgba(255,255,255,0.08)", borderRadius: 4, cursor: "pointer" },
  button: { height: 30, border: 0, borderRadius: 4, background: "#bf5a36", color: "white", fontWeight: 600, cursor: "pointer" },
  error: { margin: 0, color: "#ef8e82", fontSize: 11 },
};
