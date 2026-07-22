import type {
  VideoEventCandidate,
  VideoEventFrameReference,
  VideoEventFrameRole,
} from "../analysis-types";
import type { ExtractedVisualFrame, ExtractFrames } from "./visual";

export type EventFrame = VideoEventFrameReference & {
  image: Blob;
  technicalMetrics?: ExtractedVisualFrame["technicalMetrics"];
};

export type EventFrameGroup = {
  candidateId: string;
  partitionId: string;
  frames: EventFrame[];
};

type SelectEventFrameReferencesInput = {
  candidate: VideoEventCandidate;
  availableFrames: ExtractedVisualFrame[];
  confirmationEvidenceIds?: string[];
};

function interpolate(startMs: number, endMs: number, ratio: number) {
  return Math.round(startMs + (endMs - startMs) * ratio);
}

function isPoorFrame(frame: ExtractedVisualFrame) {
  const metrics = frame.technicalMetrics;
  return Boolean(metrics && (metrics.blackFrameRatio >= 0.9 || metrics.qualityScore < 0.12));
}

function bestPeakFrame(candidate: VideoEventCandidate, frames: ExtractedVisualFrame[]) {
  const exact = frames.find((frame) => frame.timestampMs === candidate.peakMs);
  if (!exact || !isPoorFrame(exact)) return exact;
  return frames
    .filter((frame) =>
      frame.timestampMs >= candidate.startMs &&
      frame.timestampMs <= candidate.endMs &&
      !isPoorFrame(frame),
    )
    .sort((left, right) =>
      (right.technicalMetrics?.qualityScore ?? 0) - (left.technicalMetrics?.qualityScore ?? 0) ||
      Math.abs(left.timestampMs - candidate.peakMs) - Math.abs(right.timestampMs - candidate.peakMs),
    )[0];
}

function desiredRoles(candidate: VideoEventCandidate, useFiveFrames: boolean) {
  if (useFiveFrames) {
    return [
      { role: "before" as const, timestampMs: candidate.startMs },
      { role: "start" as const, timestampMs: interpolate(candidate.startMs, candidate.peakMs, 0.5) },
      { role: "peak" as const, timestampMs: candidate.peakMs },
      { role: "after" as const, timestampMs: interpolate(candidate.peakMs, candidate.endMs, 0.35) },
      { role: "confirmation" as const, timestampMs: interpolate(candidate.peakMs, candidate.endMs, 0.85) },
    ];
  }
  return [
    { role: "before" as const, timestampMs: interpolate(candidate.startMs, candidate.peakMs, 0.25) },
    { role: "peak" as const, timestampMs: candidate.peakMs },
    { role: "after" as const, timestampMs: interpolate(candidate.peakMs, candidate.endMs, 0.6) },
  ];
}

export function selectEventFrameReferences(
  input: SelectEventFrameReferencesInput,
): VideoEventFrameReference[] {
  const useFiveFrames = input.candidate.score >= 0.8 ||
    input.candidate.reasons.filter((reason) => reason !== "uniform").length >= 3 ||
    Boolean(input.confirmationEvidenceIds?.length);
  const peakFrame = bestPeakFrame(input.candidate, input.availableFrames);
  const seenTimestamps = new Set<number>();
  const references: VideoEventFrameReference[] = [];

  for (const desired of desiredRoles(input.candidate, useFiveFrames)) {
    const timestampMs = desired.role === "peak" && peakFrame ? peakFrame.timestampMs : desired.timestampMs;
    if (timestampMs < input.candidate.startMs || timestampMs > input.candidate.endMs || seenTimestamps.has(timestampMs)) {
      continue;
    }
    seenTimestamps.add(timestampMs);
    const existing = input.availableFrames.find((frame) => frame.timestampMs === timestampMs);
    const evidenceIds = [...new Set([
      ...input.candidate.evidenceIds,
      ...(desired.role === "confirmation" ? input.confirmationEvidenceIds ?? [] : []),
    ])] as [string, ...string[]];
    references.push({
      timestampMs,
      role: desired.role,
      evidenceIds,
      frameHash: existing?.perceptualHash,
    });
  }
  return references;
}

export async function createEventFrameGroup(input: SelectEventFrameReferencesInput & {
  videoPath: string;
  extractFrames: ExtractFrames;
}): Promise<EventFrameGroup> {
  const references = selectEventFrameReferences(input);
  const availableByTimestamp = new Map(input.availableFrames.map((frame) => [frame.timestampMs, frame]));
  const missingTimestamps = references
    .map((reference) => reference.timestampMs)
    .filter((timestampMs) => !availableByTimestamp.has(timestampMs));
  const extracted = missingTimestamps.length > 0
    ? await input.extractFrames({ videoPath: input.videoPath, timestampsMs: missingTimestamps })
    : [];
  const framesByTimestamp = new Map([
    ...input.availableFrames,
    ...extracted,
  ].map((frame) => [frame.timestampMs, frame]));

  return {
    candidateId: input.candidate.id,
    partitionId: input.candidate.partitionId,
    frames: references.flatMap((reference) => {
      const frame = framesByTimestamp.get(reference.timestampMs);
      if (!frame) return [];
      return [{
        ...reference,
        frameHash: frame.perceptualHash,
        image: frame.image,
        technicalMetrics: frame.technicalMetrics,
      }];
    }),
  };
}

export function eventFrameReferences(group: EventFrameGroup): VideoEventFrameReference[] {
  return group.frames.map(({ image: _image, technicalMetrics: _technicalMetrics, ...reference }) => reference);
}
