import { createHash } from "node:crypto";

import type { ResolvedLlmConnection } from "../../llm/auth/types";
import { requestProviderStructuredJson } from "../../llm/provider";
import type {
  VideoEventCandidate,
  VideoLocalEventObservation,
  VideoTranscriptSegment,
} from "../analysis-types";
import { resolveVideoOpsLlmConnection } from "../llm-connection";
import { eventFrameReferences, type EventFrameGroup } from "./event-frame-groups";

const PROMPT_VERSION = "local-event-v3";
const cache = new Map<string, VideoLocalEventObservation>();
const ALLOWED_USES = new Set(["hook", "context", "proof", "payoff", "transition"]);

type StructuredLocalEvent = {
  startMs?: number;
  endMs?: number;
  subject?: string;
  action?: string;
  result?: string;
  evidenceIds?: string[];
  confidence?: number;
  uncertainty?: string[];
  eventType?: string;
  valueDimensions?: string[];
  recommendedUses?: string[];
  avoidReasons?: string[];
  contentTags?: string[];
  eventTags?: string[];
  emotionTags?: string[];
  operationalTags?: string[];
  useScores?: Record<string, unknown>;
  bestUse?: string;
  notGoodFor?: string[];
  editHint?: string;
};

type StructuredRequester = (input: any, options: {
  connection: ResolvedLlmConnection;
  systemPrompt: string;
  usageSource: string;
  imageUrls: string[];
}) => Promise<{ ok: boolean; data?: StructuredLocalEvent; error?: string; model?: string }>;

type LocalEventInput = {
  events: Array<{ candidate: VideoEventCandidate; frameGroup: EventFrameGroup }>;
  transcriptSegments: VideoTranscriptSegment[];
};

type LocalEventResult = {
  observations: VideoLocalEventObservation[];
  warnings: string[];
  provider?: string;
  providerVersion?: string;
};

function uniqueStrings(values: unknown, limit: number) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim()))].slice(0, limit);
}

function useScores(value: unknown): VideoLocalEventObservation["useScores"] {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  const keys = ["highlight", "hook", "proof", "payoff", "conversion", "context"] as const;
  if (keys.some((key) => typeof source[key] !== "number" || !Number.isFinite(source[key]))) return undefined;
  return Object.fromEntries(
    keys.map((key) => [key, Number(Math.min(1, Math.max(0, source[key] as number)).toFixed(3))]),
  ) as VideoLocalEventObservation["useScores"];
}

function cleanText(value: unknown, limit: number) {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, limit) : undefined;
}

function hasChineseText(value: string | undefined) {
  return Boolean(value && /[\u3400-\u9fff]/u.test(value));
}

function chineseStrings(values: unknown, limit: number) {
  return uniqueStrings(values, limit).filter(hasChineseText);
}

function overlaps(candidate: VideoEventCandidate, segment: VideoTranscriptSegment) {
  return segment.startMs < candidate.endMs && segment.endMs > candidate.startMs;
}

async function imageDataUrl(image: Blob) {
  const bytes = typeof image.arrayBuffer === "function"
    ? await image.arrayBuffer()
    : await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error ?? new Error("Unable to read event frame"));
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.readAsArrayBuffer(image);
      });
  return `data:${image.type || "image/jpeg"};base64,${Buffer.from(bytes).toString("base64")}`;
}

function cacheKey(input: {
  candidate: VideoEventCandidate;
  frameGroup: EventFrameGroup;
  transcriptSegments: VideoTranscriptSegment[];
  model: string;
}) {
  return createHash("sha1").update(JSON.stringify({
    promptVersion: PROMPT_VERSION,
    model: input.model,
    candidate: input.candidate,
    frameHashes: input.frameGroup.frames.map((frame) => frame.frameHash ?? `${frame.role}:${frame.timestampMs}`),
    transcript: input.transcriptSegments.map(({ id, startMs, endMs, text }) => ({ id, startMs, endMs, text })),
  })).digest("hex");
}

function validateObservation(input: {
  raw: StructuredLocalEvent;
  candidate: VideoEventCandidate;
  frameGroup: EventFrameGroup;
  transcriptSegments: VideoTranscriptSegment[];
}): VideoLocalEventObservation | null {
  const { raw, candidate, frameGroup } = input;
  const startMs = typeof raw.startMs === "number" ? Math.round(raw.startMs) : Number.NaN;
  const endMs = typeof raw.endMs === "number" ? Math.round(raw.endMs) : Number.NaN;
  const evidenceIds = uniqueStrings(raw.evidenceIds, 16);
  const allowedEvidenceIds = new Set([
    ...candidate.evidenceIds,
    ...frameGroup.frames.flatMap((frame) => frame.evidenceIds),
    ...input.transcriptSegments.map((segment) => segment.id),
  ]);
  const confidence = typeof raw.confidence === "number" && Number.isFinite(raw.confidence)
    ? Math.min(1, Math.max(0, raw.confidence))
    : 0;
  if (
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    startMs < candidate.startMs ||
    endMs > candidate.endMs ||
    endMs <= startMs ||
    evidenceIds.length === 0 ||
    evidenceIds.some((id) => !allowedEvidenceIds.has(id))
  ) return null;

  const subject = cleanText(raw.subject, 120) ?? "";
  const action = cleanText(raw.action, 240) ?? "";
  const result = cleanText(raw.result, 240) ?? "";
  if (!subject || !action || !result || !hasChineseText(`${subject}${action}${result}`)) return null;
  const recommendedUses = uniqueStrings(raw.recommendedUses, 5).filter((value) => ALLOWED_USES.has(value));
  return {
    id: `local_${candidate.id}`,
    eventCandidateId: candidate.id,
    partitionId: candidate.partitionId,
    startMs,
    peakMs: candidate.peakMs,
    endMs,
    subject,
    action,
    result,
    evidenceIds: evidenceIds as [string, ...string[]],
    frameReferences: eventFrameReferences(frameGroup),
    confidence: Number(confidence.toFixed(3)),
    uncertainty: chineseStrings(raw.uncertainty, 8),
    eventType: typeof raw.eventType === "string" && raw.eventType.trim() ? raw.eventType.trim().slice(0, 80) : undefined,
    valueDimensions: uniqueStrings(raw.valueDimensions, 8),
    recommendedUses: recommendedUses.length
      ? recommendedUses as VideoLocalEventObservation["recommendedUses"]
      : undefined,
    avoidReasons: chineseStrings(raw.avoidReasons, 8),
    contentTags: chineseStrings(raw.contentTags, 8),
    eventTags: chineseStrings(raw.eventTags, 8),
    emotionTags: chineseStrings(raw.emotionTags, 8),
    operationalTags: chineseStrings(raw.operationalTags, 8),
    useScores: useScores(raw.useScores),
    bestUse: hasChineseText(cleanText(raw.bestUse, 240)) ? cleanText(raw.bestUse, 240) : undefined,
    notGoodFor: chineseStrings(raw.notGoodFor, 8),
    editHint: hasChineseText(cleanText(raw.editHint, 240)) ? cleanText(raw.editHint, 240) : undefined,
  };
}

export function createLocalEventUnderstandingService(dependencies: {
  resolveConnection?: () => ResolvedLlmConnection | null;
  requestStructuredJson?: StructuredRequester;
} = {}) {
  const requestStructuredJson: StructuredRequester = dependencies.requestStructuredJson ??
    ((input, options) => requestProviderStructuredJson<StructuredLocalEvent>(input, options));

  return async (input: LocalEventInput): Promise<LocalEventResult> => {
    const connection = dependencies.resolveConnection?.() ?? resolveVideoOpsLlmConnection();
    if (!connection || connection.state !== "connected") {
      return { observations: [], warnings: ["local_event_llm_not_configured"] };
    }
    const observations: VideoLocalEventObservation[] = [];
    const warnings: string[] = [];

    for (const item of input.events) {
      if (item.frameGroup.candidateId !== item.candidate.id || item.frameGroup.frames.length === 0) {
        warnings.push(`${item.candidate.id}: invalid_frame_group`);
        continue;
      }
      const transcriptSegments = input.transcriptSegments.filter((segment) => overlaps(item.candidate, segment));
      const key = cacheKey({ ...item, transcriptSegments, model: connection.model });
      const cached = cache.get(key);
      if (cached) {
        observations.push(structuredClone(cached));
        continue;
      }
      const frameReferences = eventFrameReferences(item.frameGroup);
      const result = await requestStructuredJson({
        promptVersion: PROMPT_VERSION,
        candidate: {
          id: item.candidate.id,
          startMs: item.candidate.startMs,
          peakMs: item.candidate.peakMs,
          endMs: item.candidate.endMs,
          candidateSignals: item.candidate.signalScores,
          evidenceIds: item.candidate.evidenceIds,
        },
        frameReferences,
        transcriptEvidence: transcriptSegments.map(({ id, startMs, endMs, text, source }) => ({
          id, startMs, endMs, text: text.slice(0, 800), source,
        })),
      }, {
        connection,
        systemPrompt: [
          "只分析这一组按时间排序的局部视频事件帧。",
          "区分事件前、动作和结果。候选信号只是召回提示，不是事实。",
          "只能引用输入提供的证据 ID，事件时间必须位于候选区间内。",
          "明确标注不确定性，不得推断画面中未出现的动作。",
          "所有面向用户的自然语言字段必须使用简体中文；专有名词可保留原文。",
          "根据可验证内容给出内容、事件、情绪、运营标签，以及高光、开场、证明、收束、转化、上下文六维 0 到 1 评分。",
          "返回 JSON {startMs,endMs,subject,action,result,evidenceIds,confidence,uncertainty,eventType,valueDimensions,recommendedUses,avoidReasons,contentTags,eventTags,emotionTags,operationalTags,useScores,bestUse,notGoodFor,editHint}。",
        ].join("\n"),
        usageSource: "llm.video_local_event_understanding",
        imageUrls: await Promise.all(item.frameGroup.frames.map((frame) => imageDataUrl(frame.image))),
      });
      if (!result.ok || !result.data) {
        warnings.push(`${item.candidate.id}: ${result.error ?? "local_event_llm_failed"}`);
        continue;
      }
      const observation = validateObservation({
        raw: result.data,
        candidate: item.candidate,
        frameGroup: item.frameGroup,
        transcriptSegments,
      });
      if (!observation) {
        warnings.push(`${item.candidate.id}: invalid_local_event_output`);
        continue;
      }
      cache.set(key, structuredClone(observation));
      observations.push(observation);
    }
    return {
      observations,
      warnings,
      provider: observations.length ? "openai" : undefined,
      providerVersion: observations.length ? connection.model : undefined,
    };
  };
}

export function __resetLocalEventUnderstandingCacheForTests() {
  cache.clear();
}
