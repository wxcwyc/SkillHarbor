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

const PROMPT_VERSION = "local-event-v1";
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

  const recommendedUses = uniqueStrings(raw.recommendedUses, 5).filter((value) => ALLOWED_USES.has(value));
  return {
    id: `local_${candidate.id}`,
    eventCandidateId: candidate.id,
    partitionId: candidate.partitionId,
    startMs,
    peakMs: candidate.peakMs,
    endMs,
    subject: typeof raw.subject === "string" ? raw.subject.trim().slice(0, 120) : "",
    action: typeof raw.action === "string" ? raw.action.trim().slice(0, 240) : "",
    result: typeof raw.result === "string" ? raw.result.trim().slice(0, 240) : "",
    evidenceIds: evidenceIds as [string, ...string[]],
    frameReferences: eventFrameReferences(frameGroup),
    confidence: Number(confidence.toFixed(3)),
    uncertainty: uniqueStrings(raw.uncertainty, 8),
    eventType: typeof raw.eventType === "string" && raw.eventType.trim() ? raw.eventType.trim().slice(0, 80) : undefined,
    valueDimensions: uniqueStrings(raw.valueDimensions, 8),
    recommendedUses: recommendedUses.length
      ? recommendedUses as VideoLocalEventObservation["recommendedUses"]
      : undefined,
    avoidReasons: uniqueStrings(raw.avoidReasons, 8),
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
          "Analyze only this ordered local video event frame group.",
          "Distinguish before, action, and result. Candidate signals are retrieval hints, not facts.",
          "Cite only supplied evidence IDs and keep the event time range inside the supplied candidate.",
          "Mark uncertainty explicitly and do not infer unseen actions.",
          "Return JSON {startMs,endMs,subject,action,result,evidenceIds,confidence,uncertainty,eventType,valueDimensions,recommendedUses,avoidReasons}.",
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
