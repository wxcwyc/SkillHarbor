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

const PROMPT_VERSION = "local-event-v5";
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

function trimFieldText(value: string, limit: number) {
  const cleaned = value.trim().replace(/[。；;]+$/u, "").trim();
  return cleaned ? cleaned.slice(0, limit) : "";
}

function normalizeSubject(value: unknown) {
  const text = cleanText(value, 240) ?? "";
  return trimFieldText(text.replace(/^(?:主体|subject)\s*[：:]\s*/iu, ""), 120);
}

function normalizeAction(value: unknown) {
  const source = cleanText(value, 640) ?? "";
  if (!source) return "";
  let action = source;
  const actionMarker = /(?:^|[；;。])\s*(?:动作中|事件中|动作过程)\s*[：，,:]?\s*/u.exec(action);
  if (actionMarker) {
    action = action.slice(actionMarker.index + actionMarker[0].length);
  } else {
    action = action
      .replace(/^(?:动作|action)\s*[：:]\s*/iu, "")
      .replace(/^(?:事件前|动作前)\s*[：，,:][^；;。]*[；;。]\s*/u, "");
  }
  const resultMarkerIndex = action.search(/[；;。]\s*(?:结果|事件后|动作后)\s*[：，,:]?/u);
  if (resultMarkerIndex >= 0) action = action.slice(0, resultMarkerIndex);
  return trimFieldText(action, 240);
}

function normalizeResult(value: unknown) {
  const text = cleanText(value, 480) ?? "";
  return trimFieldText(
    text.replace(/^(?:结果|事件后|动作后|result)\s*[：，,:]?\s*/iu, ""),
    240,
  );
}

function comparableText(value: string) {
  return value.toLocaleLowerCase().replace(/[\s，。！？!?、:：;；'"“”‘’()[\]{}_-]+/gu, "");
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

  const subject = normalizeSubject(raw.subject);
  const action = normalizeAction(raw.action);
  const result = normalizeResult(raw.result);
  if (
    !subject ||
    !action ||
    !result ||
    comparableText(action) === comparableText(result) ||
    !hasChineseText(`${subject}${action}${result}`)
  ) return null;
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
          "subject 只能填写事件主体，不得包含动作、结果或分析过程。",
          "action 只能描述核心动作，不得包含动作前的铺垫、动作后的结果，也不得重复 result。",
          "result 只能描述动作后可验证的状态变化；若没有明确结果，应简洁说明未见明确结果。",
          "subject、action、result 不得包含“事件前”“动作中”“结果”等分析阶段模板词。",
          "contentTags 只描述内容对象、场景或品类；eventTags 只描述已发生的动作或结果；emotionTags 只描述证据支持的观感。",
          "operationalTags 只描述素材可能的剪辑用途，不是运营目标，也不能作为事件事实。",
          "标签使用具体、可复用的短语，避免“关键过程”“内容建立”“空间转换”等脱离内容的抽象阶段词。",
          "根据可验证内容给出高光、开场、证明、收束、转化、上下文六维 0 到 1 评分。",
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
