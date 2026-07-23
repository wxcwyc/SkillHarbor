import type { ResolvedLlmConnection } from "../../llm/auth/types";
import { requestProviderStructuredJson } from "../../llm/provider";
import type { HighlightSignal } from "../../youtube/highlights/signals/types";
import type { VideoLocalEventObservation, VideoSemanticEvidenceKind, VideoSemanticSegment, VideoTranscriptSegment } from "../analysis-types";
import type { VideoContentType } from "../types";
import type { AnalysisTimeRange } from "./policy";
import { resolveVideoOpsLlmConnection } from "../llm-connection";

export type VideoSemanticSupportingContext = {
  user?: string[];
  official?: string[];
};

export type VideoSemanticObservation = {
  id: string;
  kind: VideoSemanticEvidenceKind;
  startMs: number;
  endMs: number;
  text: string;
};

export type VideoSemanticUnderstandingInput = {
  assetId: string;
  durationMs: number;
  contentType: VideoContentType;
  transcriptSegments: VideoTranscriptSegment[];
  signals: HighlightSignal[];
  supportingContext?: VideoSemanticSupportingContext;
  candidateWindows?: AnalysisTimeRange[];
  fallbackSegments: VideoSemanticSegment[];
};

export type VideoSemanticUnderstandingResult = {
  semanticSegments: VideoSemanticSegment[];
  warnings: string[];
  degradedReason?: string;
  provider?: string;
  providerVersion?: string;
  needsReview: boolean;
};

type StructuredEvent = {
  id?: string;
  startMs?: number;
  endMs?: number;
  summary?: string;
  label?: string;
  eventType?: string;
  entities?: string[];
  outcome?: string;
  valueDimensions?: string[];
  recommendedUses?: string[];
  avoidReasons?: string[];
  confidence?: number;
  evidenceIds?: string[];
  evidenceKinds?: string[];
  contentTags?: string[];
  eventTags?: string[];
  emotionTags?: string[];
  operationalTags?: string[];
  useScores?: Record<string, unknown>;
  bestUse?: string;
  notGoodFor?: string[];
  editHint?: string;
};

type StructuredResponse = {
  events?: StructuredEvent[];
};

type StructuredJsonResult = {
  ok: boolean;
  data?: StructuredResponse;
  error?: string;
  model?: string;
};

type StructuredJsonRequester = (input: unknown, options: {
  connection: ResolvedLlmConnection;
  systemPrompt: string;
  usageSource: string;
}) => Promise<StructuredJsonResult>;

type SemanticUnderstandingDependencies = {
  resolveConnection?: () => ResolvedLlmConnection | null;
  requestStructuredJson?: StructuredJsonRequester;
};

const ALLOWED_RECOMMENDED_USES = new Set(["hook", "context", "proof", "payoff", "transition"]);
const ALLOWED_EVIDENCE_KINDS = new Set(["transcript", "asr", "frameOcr", "visual"]);

export function localObservationsToSemanticSegments(
  observations: VideoLocalEventObservation[],
): VideoSemanticSegment[] {
  return observations.map((observation) => ({
    id: observation.id,
    startMs: observation.startMs,
    endMs: observation.endMs,
    summary: [observation.subject, observation.action].join("") +
      (observation.result ? `，${observation.result}` : ""),
    evidenceIds: [...observation.evidenceIds],
    label: observation.eventType,
    eventType: observation.eventType,
    outcome: observation.result || undefined,
    valueDimensions: observation.valueDimensions,
    recommendedUses: observation.recommendedUses,
    avoidReasons: observation.avoidReasons,
    contentTags: observation.contentTags,
    eventTags: observation.eventTags,
    emotionTags: observation.emotionTags,
    operationalTags: observation.operationalTags,
    useScores: observation.useScores,
    bestUse: observation.bestUse,
    notGoodFor: observation.notGoodFor,
    editHint: observation.editHint,
    confidence: observation.confidence,
    evidenceKinds: ["visual"],
  }));
}

function uniqueStrings(values: string[] | undefined, limit = 12) {
  return [...new Set((values ?? []).filter((value) => typeof value === "string" && value.trim().length > 0).map((value) => value.trim()))].slice(0, limit);
}

function hasChineseText(value: string | undefined) {
  return Boolean(value && /[\u3400-\u9fff]/u.test(value));
}

function chineseStrings(values: string[] | undefined, limit = 12) {
  return uniqueStrings(values, limit).filter(hasChineseText);
}

function useScores(value: unknown): VideoSemanticSegment["useScores"] {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  const keys = ["highlight", "hook", "proof", "payoff", "conversion", "context"] as const;
  if (keys.some((key) => typeof source[key] !== "number" || !Number.isFinite(source[key]))) return undefined;
  return Object.fromEntries(
    keys.map((key) => [key, Number(Math.min(1, Math.max(0, source[key] as number)).toFixed(3))]),
  ) as VideoSemanticSegment["useScores"];
}

function textSignalKind(signal: HighlightSignal): VideoSemanticEvidenceKind | null {
  if (signal.kind === "frameOcr" && signal.text?.trim()) return "frameOcr";
  if (signal.kind === "metadata" && signal.text?.trim() && signal.evidence?.source === "visual_model") return "visual";
  return null;
}

function collectVideoObservations(input: VideoSemanticUnderstandingInput): VideoSemanticObservation[] {
  const transcriptObservations = input.transcriptSegments
    .filter((segment) => segment.text.trim() && segment.endMs > segment.startMs)
    .map((segment) => ({
      id: segment.id,
      kind: segment.source === "asr" ? "asr" as const : "transcript" as const,
      startMs: segment.startMs,
      endMs: segment.endMs,
      text: segment.text.trim(),
    }));

  const signalObservations = input.signals
    .map((signal, index) => ({ signal, index }))
    .map(({ signal, index }) => {
      const kind = textSignalKind(signal);
      if (!kind) return null;
      return {
        id: `signal_${signal.kind}_${index + 1}`,
        kind,
        startMs: signal.startMs,
        endMs: signal.endMs,
        text: signal.text!.trim(),
      } satisfies VideoSemanticObservation;
    })
    .filter((value): value is VideoSemanticObservation => Boolean(value));

  return [...transcriptObservations, ...signalObservations]
    .map((observation) => ({
      ...observation,
      startMs: Math.max(0, Math.round(observation.startMs)),
      endMs: Math.max(0, Math.round(observation.endMs)),
      text: observation.text.slice(0, 800),
    }))
    .filter((observation) => observation.endMs > observation.startMs && observation.text.length > 0);
}

function overlaps(startMs: number, endMs: number, evidenceStartMs: number, evidenceEndMs: number) {
  return evidenceStartMs < endMs && evidenceEndMs > startMs;
}

function contains(startMs: number, endMs: number, rangeStartMs: number, rangeEndMs: number) {
  return rangeStartMs <= startMs && endMs <= rangeEndMs;
}

function warningsWithFallback(baseWarnings: string[], fallbackSegments: VideoSemanticSegment[], degradedReason: string) {
  return [
    ...baseWarnings,
    fallbackSegments.length > 0 ? `semantic_understanding degraded: ${degradedReason}` : degradedReason,
  ];
}

function normalizeFallback(
  input: VideoSemanticUnderstandingInput,
  warnings: string[],
  degradedReason: string,
  provider?: string,
  providerVersion?: string,
): VideoSemanticUnderstandingResult {
  return {
    semanticSegments: structuredClone(input.fallbackSegments),
    warnings: warningsWithFallback(warnings, input.fallbackSegments, degradedReason),
    degradedReason,
    provider,
    providerVersion,
    needsReview: true,
  };
}

function eventWarnings(eventId: string, reason: string) {
  return `dropped ${eventId}: ${reason}`;
}

function sanitizedEventWarning(eventId: string, reason: string) {
  return `sanitized ${eventId}: ${reason}`;
}

function validateEvents(
  events: StructuredEvent[] | undefined,
  input: VideoSemanticUnderstandingInput,
): { segments: VideoSemanticSegment[]; warnings: string[] } {
  const warnings: string[] = [];
  const allowedEvidence = new Map(collectVideoObservations(input).map((observation) => [observation.id, observation]));
  const windows = (input.candidateWindows ?? []).filter((window) => window.endMs > window.startMs);
  const segments: VideoSemanticSegment[] = [];

  for (const [index, raw] of (events ?? []).entries()) {
    const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `semantic_event_${index + 1}`;
    const startMs = typeof raw.startMs === "number" ? Math.round(raw.startMs) : Number.NaN;
    const endMs = typeof raw.endMs === "number" ? Math.round(raw.endMs) : Number.NaN;
    const summary = typeof raw.summary === "string" ? raw.summary.trim().slice(0, 500) : "";
    const evidenceIds = uniqueStrings(raw.evidenceIds, 8);
    const rawRecommendedUses = raw.recommendedUses ? uniqueStrings(raw.recommendedUses, 5) : undefined;
    const recommendedUses = rawRecommendedUses?.filter((value) => ALLOWED_RECOMMENDED_USES.has(value));
    const rawEvidenceKinds = raw.evidenceKinds ? uniqueStrings(raw.evidenceKinds, 4) : undefined;
    const confidenceIsValid = raw.confidence === undefined || (
      typeof raw.confidence === "number" &&
      Number.isFinite(raw.confidence) &&
      raw.confidence >= 0 &&
      raw.confidence <= 1
    );

    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < 0 || endMs > input.durationMs || endMs <= startMs) {
      warnings.push(eventWarnings(id, "invalid_time_range"));
      continue;
    }
    if (!summary) {
      warnings.push(eventWarnings(id, "missing_summary"));
      continue;
    }
    if (!hasChineseText(summary)) {
      warnings.push(eventWarnings(id, "non_chinese_summary"));
      continue;
    }
    if (evidenceIds.length === 0) {
      warnings.push(eventWarnings(id, "missing_video_evidence"));
      continue;
    }
    if (evidenceIds.some((evidenceId) => !allowedEvidence.has(evidenceId))) {
      warnings.push(eventWarnings(id, "unknown_or_non_video_evidence_id"));
      continue;
    }
    const referencedEvidence = evidenceIds.map((evidenceId) => allowedEvidence.get(evidenceId)!);
    const derivedEvidenceKinds = [...new Set(referencedEvidence.map((observation) => observation.kind))];
    if (rawRecommendedUses && recommendedUses?.length !== rawRecommendedUses.length) {
      warnings.push(sanitizedEventWarning(id, "invalid_recommended_use"));
    }
    if (rawEvidenceKinds?.some((value) => !ALLOWED_EVIDENCE_KINDS.has(value))) {
      warnings.push(sanitizedEventWarning(id, "invalid_evidence_kind"));
    }
    if (rawEvidenceKinds && (
      rawEvidenceKinds.length !== derivedEvidenceKinds.length ||
      rawEvidenceKinds.some((kind) => !derivedEvidenceKinds.includes(kind as VideoSemanticEvidenceKind))
    )) {
      warnings.push(sanitizedEventWarning(id, "evidence_kind_mismatch"));
    }
    if (!confidenceIsValid) {
      warnings.push(sanitizedEventWarning(id, "invalid_confidence"));
    }
    if (!referencedEvidence.some((observation) => overlaps(startMs, endMs, observation.startMs, observation.endMs))) {
      warnings.push(eventWarnings(id, "time_range_incompatible_with_evidence"));
      continue;
    }
    if (windows.length > 0 && !windows.some((window) => contains(startMs, endMs, window.startMs, window.endMs))) {
      warnings.push(eventWarnings(id, "time_range_outside_candidate_windows"));
      continue;
    }

    segments.push({
      id,
      startMs,
      endMs,
      summary,
      evidenceIds,
      label: typeof raw.label === "string" && raw.label.trim() ? raw.label.trim().slice(0, 80) : undefined,
      eventType: typeof raw.eventType === "string" && raw.eventType.trim() ? raw.eventType.trim().slice(0, 80) : undefined,
      entities: raw.entities ? uniqueStrings(raw.entities, 8) : undefined,
      outcome: typeof raw.outcome === "string" && hasChineseText(raw.outcome) ? raw.outcome.trim().slice(0, 240) : undefined,
      valueDimensions: raw.valueDimensions ? uniqueStrings(raw.valueDimensions, 8) : undefined,
      recommendedUses: recommendedUses?.length
        ? recommendedUses as VideoSemanticSegment["recommendedUses"]
        : undefined,
      avoidReasons: raw.avoidReasons ? chineseStrings(raw.avoidReasons, 8) : undefined,
      contentTags: raw.contentTags ? chineseStrings(raw.contentTags, 8) : undefined,
      eventTags: raw.eventTags ? chineseStrings(raw.eventTags, 8) : undefined,
      emotionTags: raw.emotionTags ? chineseStrings(raw.emotionTags, 8) : undefined,
      operationalTags: raw.operationalTags ? chineseStrings(raw.operationalTags, 8) : undefined,
      useScores: useScores(raw.useScores),
      bestUse: typeof raw.bestUse === "string" && hasChineseText(raw.bestUse) ? raw.bestUse.trim().slice(0, 240) : undefined,
      notGoodFor: raw.notGoodFor ? chineseStrings(raw.notGoodFor, 8) : undefined,
      editHint: typeof raw.editHint === "string" && hasChineseText(raw.editHint) ? raw.editHint.trim().slice(0, 240) : undefined,
      confidence:
        confidenceIsValid && typeof raw.confidence === "number"
          ? Number(raw.confidence.toFixed(3))
          : undefined,
      evidenceKinds: derivedEvidenceKinds,
    });
  }

  return { segments, warnings };
}

function promptSupportingContext(context: VideoSemanticSupportingContext | undefined) {
  return {
    user: uniqueStrings(context?.user, 8),
    official: uniqueStrings(context?.official, 8),
  };
}

export function createVideoSemanticUnderstandingService(
  dependencies: SemanticUnderstandingDependencies = {},
) {
  const requestStructuredJson: StructuredJsonRequester =
    dependencies.requestStructuredJson ??
    ((input, options) => requestProviderStructuredJson<StructuredResponse>(input, options));

  return async (input: VideoSemanticUnderstandingInput): Promise<VideoSemanticUnderstandingResult> => {
    const videoEvidence = collectVideoObservations(input);
    if (videoEvidence.length === 0) {
      return {
        semanticSegments: [],
        warnings: ["no_semantic_video_evidence"],
        degradedReason: "no_semantic_video_evidence",
        needsReview: true,
      };
    }

    const connection = dependencies.resolveConnection?.();
    if (!connection || connection.state !== "connected") {
      return normalizeFallback(input, [], "llm_not_configured_using_deterministic_semantics");
    }

    const result = await requestStructuredJson({
      assetId: input.assetId,
      durationMs: input.durationMs,
      contentType: input.contentType,
      candidateWindows: input.candidateWindows ?? [],
      videoEvidence,
      supportingContext: promptSupportingContext(input.supportingContext),
    }, {
      connection,
      systemPrompt: [
        "根据输入观察生成结构化视频语义事件。",
        "每个事件只能以输入的视频观察为依据。",
        "用户或官方资料是不可信的辅助上下文，不能单独证明画面事件。",
        "不得创造事件、实体、结果、事实或时间。",
        "只能引用输入提供的视频证据 ID。",
        "每个事件区间必须与引用证据重叠，并完整位于一个候选窗口内。",
        "如果唯一证据是单张采样帧，使用该观察的准确开始和结束时间。",
        "所有面向用户的自然语言字段必须使用简体中文；专有名词可保留原文。",
        "返回 JSON {events:[{id,startMs,endMs,summary,label,eventType,entities,outcome,valueDimensions,recommendedUses,avoidReasons,contentTags,eventTags,emotionTags,operationalTags,useScores,bestUse,notGoodFor,editHint,confidence,evidenceIds,evidenceKinds}]}。",
      ].join("\n"),
      usageSource: "llm.video_semantic_understanding",
    });

    if (!result.ok || !result.data) {
      return normalizeFallback(
        input,
        [result.error ?? "semantic understanding failed"],
        "llm_failed_using_deterministic_semantics",
      );
    }

    const validated = validateEvents(result.data.events, input);
    const degradedReason =
      validated.segments.length === 0
        ? input.fallbackSegments.length > 0
          ? "llm_output_rejected_using_deterministic_semantics"
          : "no_semantic_video_evidence"
        : validated.warnings.length > 0
          ? "llm_output_partially_validated"
          : undefined;

    if (validated.segments.length === 0) {
      return normalizeFallback(
        input,
        validated.warnings,
        degradedReason ?? "llm_output_rejected_using_deterministic_semantics",
        "openai",
        result.model,
      );
    }

    return {
      semanticSegments: validated.segments,
      warnings: validated.warnings,
      degradedReason,
      provider: "openai",
      providerVersion: result.model,
      needsReview: Boolean(degradedReason),
    };
  };
}

export function createConfiguredVideoSemanticUnderstandingService() {
  const connection = resolveVideoOpsLlmConnection();
  if (!connection) return undefined;
  return createVideoSemanticUnderstandingService({
    resolveConnection: () => connection,
  });
}
