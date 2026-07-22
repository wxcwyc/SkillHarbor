import type {
  VideoAnalysisPartition,
  VideoEventCandidate,
  VideoFrameCandidateReason,
  VideoFrameCandidateScores,
} from "../analysis-types";
import type { ContentProfile, EventSignalWeights } from "../content-profiles";
import type { HighlightSignal } from "../../youtube/highlights/signals/types";
import type { OcrFrameChange } from "./ocr-change";
import type { ExtractedVisualFrame } from "./visual";

export type FrameCandidate = {
  id: string;
  timestampMs: number;
  reason: VideoFrameCandidateReason;
  score: number;
  evidenceIds: string[];
  qualityScore?: number;
  blackFrameRatio?: number;
};

export type FuseEventCandidatesInput = {
  partition: VideoAnalysisPartition;
  mediaDurationMs: number;
  frameCandidates: FrameCandidate[];
  profile: ContentProfile;
  maxEvents: number;
  neighborhoodMs?: number;
  paddingBeforeMs?: number;
  paddingAfterMs?: number;
};

export type BuildFrameCandidatesInput = {
  partition: VideoAnalysisPartition;
  uniformTimestampsMs: number[];
  frames: ExtractedVisualFrame[];
  ocrChanges: OcrFrameChange[];
  signals: HighlightSignal[];
  asrKeywordHits: Array<{ id: string; timestampMs: number; score: number }>;
};

const REASON_ORDER: VideoFrameCandidateReason[] = [
  "uniform",
  "scene",
  "motion",
  "ocr",
  "audio",
  "asr_keyword",
];

function clamp01(value: number) {
  return Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
}

function insidePartition(partition: VideoAnalysisPartition, timestampMs: number) {
  return Number.isFinite(timestampMs) && timestampMs >= partition.startMs && timestampMs < partition.endMs;
}

export function buildFrameCandidates(input: BuildFrameCandidatesInput): FrameCandidate[] {
  const framesByTimestamp = new Map(input.frames.map((frame) => [frame.timestampMs, frame]));
  const candidates: FrameCandidate[] = [];

  for (const timestampMs of input.uniformTimestampsMs) {
    if (!insidePartition(input.partition, timestampMs)) continue;
    const metrics = framesByTimestamp.get(timestampMs)?.technicalMetrics;
    candidates.push({
      id: `uniform_${timestampMs}`,
      timestampMs,
      reason: "uniform",
      score: 0.2,
      evidenceIds: [`frame_${timestampMs}`],
      qualityScore: metrics?.qualityScore,
      blackFrameRatio: metrics?.blackFrameRatio,
    });
  }

  for (const frame of input.frames) {
    const metrics = frame.technicalMetrics;
    if (!metrics || !insidePartition(input.partition, frame.timestampMs) || (metrics.temporalDifference ?? 0) < 0.2) continue;
    candidates.push({
      id: `motion_${frame.timestampMs}`,
      timestampMs: frame.timestampMs,
      reason: "motion",
      score: metrics.temporalDifference!,
      evidenceIds: [`frame_${frame.timestampMs}`],
      qualityScore: metrics.qualityScore,
      blackFrameRatio: metrics.blackFrameRatio,
    });
  }

  for (const [index, change] of input.ocrChanges.entries()) {
    const timestampMs = change.endMs;
    if (!insidePartition(input.partition, timestampMs) || change.score <= 0) continue;
    candidates.push({
      id: `ocr_${timestampMs}_${index}`,
      timestampMs,
      reason: "ocr",
      score: change.score,
      evidenceIds: [`ocr_change_${change.startMs}_${change.endMs}`],
    });
  }

  for (const [index, signal] of input.signals.entries()) {
    const reason = signal.kind === "sceneChange" ? "scene" : signal.kind === "audioPeak" ? "audio" : null;
    const timestampMs = Math.round((signal.startMs + signal.endMs) / 2);
    if (!reason || !insidePartition(input.partition, timestampMs)) continue;
    candidates.push({
      id: `signal_${signal.kind}_${index}`,
      timestampMs,
      reason,
      score: signal.score,
      evidenceIds: [`signal_${signal.kind}_${signal.startMs}_${signal.endMs}`],
    });
  }

  for (const hit of input.asrKeywordHits) {
    if (!hit.id.trim() || !insidePartition(input.partition, hit.timestampMs)) continue;
    candidates.push({
      id: `asr_${hit.id}`,
      timestampMs: hit.timestampMs,
      reason: "asr_keyword",
      score: hit.score,
      evidenceIds: [hit.id],
    });
  }

  return candidates.sort((left, right) => left.timestampMs - right.timestampMs || left.id.localeCompare(right.id));
}

function weightFor(reason: VideoFrameCandidateReason, weights: EventSignalWeights) {
  switch (reason) {
    case "scene": return weights.scene;
    case "motion": return weights.motion;
    case "ocr": return weights.ocr;
    case "audio": return weights.audio;
    case "asr_keyword": return weights.asrKeyword;
    case "uniform": return 0.05;
  }
}

function isUsablePeak(candidate: FrameCandidate) {
  return candidate.blackFrameRatio === undefined || candidate.blackFrameRatio < 0.9
    ? candidate.qualityScore === undefined || candidate.qualityScore >= 0.12
    : false;
}

function candidateValue(candidate: FrameCandidate, weights: EventSignalWeights) {
  const signalValue = clamp01(candidate.score) * weightFor(candidate.reason, weights);
  const qualityValue = clamp01(candidate.qualityScore ?? 0) * weights.quality;
  return signalValue + qualityValue;
}

function eventScore(group: FrameCandidate[], weights: EventSignalWeights) {
  const strongestByReason = new Map<VideoFrameCandidateReason, number>();
  for (const item of group) {
    strongestByReason.set(item.reason, Math.max(strongestByReason.get(item.reason) ?? 0, clamp01(item.score)));
  }
  const signalScore = [...strongestByReason].reduce(
    (total, [reason, score]) => total + score * weightFor(reason, weights),
    0,
  );
  const bestQuality = Math.max(0, ...group.map((item) => clamp01(item.qualityScore ?? 0)));
  const semanticReasons = [...strongestByReason.keys()].filter((reason) => reason !== "uniform").length;
  const multiSignalBonus = Math.min(0.2, Math.max(0, semanticReasons - 1) * 0.08);
  const uniformOnlyPenalty = semanticReasons === 0 ? 0.35 : 1;
  return clamp01((signalScore + bestQuality * weights.quality + multiSignalBonus) * uniformOnlyPenalty);
}

function aggregateScores(group: FrameCandidate[]): VideoFrameCandidateScores {
  const result: VideoFrameCandidateScores = {};
  for (const item of group) {
    const score = clamp01(item.score);
    if (item.reason === "scene") result.scene = Math.max(result.scene ?? 0, score);
    if (item.reason === "motion") result.motion = Math.max(result.motion ?? 0, score);
    if (item.reason === "ocr") result.ocrChange = Math.max(result.ocrChange ?? 0, score);
    if (item.reason === "audio") result.audio = Math.max(result.audio ?? 0, score);
    if (item.qualityScore !== undefined) result.quality = Math.max(result.quality ?? 0, clamp01(item.qualityScore));
  }
  return result;
}

function groupNearby(candidates: FrameCandidate[], neighborhoodMs: number) {
  const groups: FrameCandidate[][] = [];
  for (const item of candidates) {
    const current = groups.at(-1);
    const previous = current?.at(-1);
    if (current && previous && item.timestampMs - previous.timestampMs <= neighborhoodMs) {
      current.push(item);
    } else {
      groups.push([item]);
    }
  }
  return groups;
}

export function fuseEventCandidates(input: FuseEventCandidatesInput): VideoEventCandidate[] {
  if (!Number.isInteger(input.maxEvents) || input.maxEvents <= 0) throw new RangeError("maxEvents must be positive");
  const ownershipEndMs = Math.min(input.partition.endMs, input.mediaDurationMs);
  const candidates = input.frameCandidates
    .filter((item) =>
      item.id.trim() &&
      Number.isFinite(item.timestampMs) &&
      item.timestampMs >= input.partition.startMs &&
      item.timestampMs < ownershipEndMs &&
      item.evidenceIds.some((id) => id.trim()),
    )
    .sort((left, right) => left.timestampMs - right.timestampMs || left.id.localeCompare(right.id));
  const weights = input.profile.slicing.eventSignalWeights;
  const groups = groupNearby(candidates, input.neighborhoodMs ?? 1_500);

  return groups.map((group, index): VideoEventCandidate => {
    const usablePeakCandidates = group.filter(isUsablePeak);
    const peakPool = usablePeakCandidates.length > 0 ? usablePeakCandidates : group;
    const peak = [...peakPool].sort((left, right) =>
      candidateValue(right, weights) - candidateValue(left, weights) ||
      right.timestampMs - left.timestampMs,
    )[0]!;
    const firstTimestamp = group[0]!.timestampMs;
    const lastTimestamp = group.at(-1)!.timestampMs;
    const reasons = REASON_ORDER.filter((reason) => group.some((item) => item.reason === reason));
    const evidenceIds = [...new Set(group.flatMap((item) => item.evidenceIds).filter((id) => id.trim()))] as [string, ...string[]];
    return {
      id: `event_${input.partition.id}_${index + 1}`,
      partitionId: input.partition.id,
      startMs: Math.max(input.partition.startMs, firstTimestamp - (input.paddingBeforeMs ?? 1_500)),
      peakMs: peak.timestampMs,
      endMs: Math.min(ownershipEndMs, lastTimestamp + (input.paddingAfterMs ?? 2_000)),
      score: eventScore(group, weights),
      signalScores: aggregateScores(group),
      reasons,
      evidenceIds,
    };
  }).sort((left, right) => right.score - left.score || left.peakMs - right.peakMs).slice(0, input.maxEvents);
}
