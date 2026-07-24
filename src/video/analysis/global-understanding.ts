import type { ResolvedLlmConnection } from "../../llm/auth/types";
import { requestProviderStructuredJson } from "../../llm/provider";
import type { VideoGlobalUnderstanding, VideoLocalEventObservation, VideoTranscriptSegment } from "../analysis-types";
import { resolveVideoOpsLlmConnection } from "../llm-connection";

type SupportingContext = { user?: string[]; official?: string[] };
type GlobalInput = {
  events: VideoLocalEventObservation[];
  transcriptExcerpts: VideoTranscriptSegment[];
  supportingContext?: SupportingContext;
};
type GlobalResult = {
  events: VideoLocalEventObservation[];
  understanding?: VideoGlobalUnderstanding;
  warnings: string[];
  provider?: string;
  providerVersion?: string;
};
type Requester = (input: any, options: {
  connection: ResolvedLlmConnection;
  systemPrompt: string;
  usageSource: string;
}) => Promise<{ ok: boolean; data?: any; error?: string; model?: string }>;

const MIN_REPRESENTATIVE_CONFIDENCE = 0.7;
const MAX_REPRESENTATIVE_EVENTS = 5;

function strings(value: unknown, limit = 16) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim()))].slice(0, limit);
}

function hasChineseText(value: string | undefined) {
  return Boolean(value && /[\u3400-\u9fff]/u.test(value));
}

function chineseStrings(value: unknown, limit = 16) {
  return strings(value, limit).filter(hasChineseText);
}

function eventPayload(event: VideoLocalEventObservation) {
  return {
    id: event.id,
    partitionId: event.partitionId,
    startMs: event.startMs,
    peakMs: event.peakMs,
    endMs: event.endMs,
    subject: event.subject,
    action: event.action,
    result: event.result,
    evidenceIds: event.evidenceIds,
    confidence: event.confidence,
    uncertainty: event.uncertainty,
    eventType: event.eventType,
    valueDimensions: event.valueDimensions,
    recommendedUses: event.recommendedUses,
    avoidReasons: event.avoidReasons,
    contentTags: event.contentTags,
    eventTags: event.eventTags,
    emotionTags: event.emotionTags,
    operationalTags: event.operationalTags,
    useScores: event.useScores,
    bestUse: event.bestUse,
    notGoodFor: event.notGoodFor,
    editHint: event.editHint,
  };
}

function needsReview(events: VideoLocalEventObservation[]): VideoGlobalUnderstanding | undefined {
  const representativeEvents = events
    .filter((event) => event.confidence >= MIN_REPRESENTATIVE_CONFIDENCE)
    .slice(0, MAX_REPRESENTATIVE_EVENTS);
  if (representativeEvents.length === 0) return undefined;
  return {
    status: "needs_review",
    theme: "",
    contentStructure: [],
    entities: [],
    keyEventIds: representativeEvents.map((event) => event.id) as [string, ...string[]],
    valueOpportunities: [],
    missingContext: ["global_understanding_unavailable"],
    risks: [],
    evidenceIds: [...new Set(representativeEvents.flatMap((event) => event.evidenceIds))] as [string, ...string[]],
    confidence: 0,
  };
}

function validateGlobal(raw: any, events: VideoLocalEventObservation[]): VideoGlobalUnderstanding | null {
  const representativeEventIds = new Set(events
    .filter((event) => event.confidence >= MIN_REPRESENTATIVE_CONFIDENCE)
    .map((event) => event.id));
  const evidenceIds = new Set(events.flatMap((event) => event.evidenceIds));
  const keyEventIds = strings(raw?.keyEventIds)
    .filter((id) => representativeEventIds.has(id))
    .slice(0, MAX_REPRESENTATIVE_EVENTS);
  const citedEvidence = strings(raw?.evidenceIds).filter((id) => evidenceIds.has(id));
  if (!raw || typeof raw.theme !== "string" || !hasChineseText(raw.theme) || keyEventIds.length === 0 || citedEvidence.length === 0) return null;
  const confidence = typeof raw.confidence === "number" && Number.isFinite(raw.confidence)
    ? Math.min(1, Math.max(0, raw.confidence))
    : 0;
  return {
    status: "completed",
    theme: raw.theme.trim().slice(0, 300),
    contentStructure: chineseStrings(raw.contentStructure),
    entities: strings(raw.entities),
    keyEventIds: keyEventIds as [string, ...string[]],
    climaxEventId: typeof raw.climaxEventId === "string" && keyEventIds.includes(raw.climaxEventId) ? raw.climaxEventId : undefined,
    ending: typeof raw.ending === "string" && hasChineseText(raw.ending) ? raw.ending.trim().slice(0, 300) : undefined,
    valueOpportunities: chineseStrings(raw.valueOpportunities),
    missingContext: chineseStrings(raw.missingContext),
    risks: chineseStrings(raw.risks),
    evidenceIds: citedEvidence as [string, ...string[]],
    confidence: Number(confidence.toFixed(3)),
  };
}

export function createGlobalUnderstandingService(dependencies: {
  resolveConnection?: () => ResolvedLlmConnection | null;
  requestStructuredJson?: Requester;
  directEventLimit?: number;
} = {}) {
  const request: Requester = dependencies.requestStructuredJson ??
    ((input, options) => requestProviderStructuredJson(input, options));
  return async (input: GlobalInput): Promise<GlobalResult> => {
    const connection = dependencies.resolveConnection?.() ?? resolveVideoOpsLlmConnection();
    if (!connection || connection.state !== "connected") {
      return { events: input.events, understanding: needsReview(input.events), warnings: ["global_llm_not_configured"] };
    }
    const directLimit = dependencies.directEventLimit ?? 24;
    let partitionSummaries: any[] | undefined;
    if (input.events.length > directLimit) {
      const partitions = new Map<string, VideoLocalEventObservation[]>();
      for (const event of input.events) {
        partitions.set(event.partitionId, [...(partitions.get(event.partitionId) ?? []), event]);
      }
      partitionSummaries = [];
      for (const [partitionId, events] of partitions) {
        const result = await request({ scope: "partition", partitionId, events: events.map(eventPayload) }, {
          connection,
          systemPrompt: "只总结输入中已验证的局部事件。所有自然语言使用简体中文。返回 JSON {partitionSummary,keyEventIds}。",
          usageSource: "llm.video_partition_understanding",
        });
        if (result.ok && result.data) partitionSummaries.push({
          partitionId,
          ...result.data,
          evidenceIds: [...new Set(events.flatMap((event) => event.evidenceIds))],
        });
      }
    }
    const result = await request({
      scope: "global",
      ...(partitionSummaries ? { partitionSummaries } : { events: input.events.map(eventPayload) }),
      transcriptExcerpts: input.transcriptExcerpts.slice(0, 24).map(({ id, startMs, endMs, text }) => ({ id, startMs, endMs, text: text.slice(0, 500) })),
      supportingContext: {
        auxiliaryUser: strings(input.supportingContext?.user, 8),
        auxiliaryOfficial: strings(input.supportingContext?.official, 8),
      },
    }, {
      connection,
      systemPrompt: [
        "只根据输入中已验证的局部事件生成全局视频理解。",
        "辅助资料可以解释实体，但不能证明视频中发生了某个事件。",
        "只能引用输入提供的事件和证据 ID。",
        "所有面向用户的自然语言字段必须使用简体中文；专有名词可保留原文。",
        "结合局部事件的标签、用途和评分识别关键事件与运营价值，但不得提高证据本身的确定性。",
        "keyEventIds 最多选择 5 个，且不得选择 confidence 低于 0.7 的事件。",
        "返回 JSON {theme,contentStructure,entities,keyEventIds,climaxEventId,ending,valueOpportunities,missingContext,risks,evidenceIds,confidence}。",
      ].join("\n"),
      usageSource: "llm.video_global_understanding",
    });
    const understanding = result.ok ? validateGlobal(result.data, input.events) : null;
    if (!understanding) {
      return {
        events: input.events,
        understanding: needsReview(input.events),
        warnings: [result.error ?? "invalid_global_understanding"],
      };
    }
    return { events: input.events, understanding, warnings: [], provider: "openai", providerVersion: result.model ?? connection.model };
  };
}
