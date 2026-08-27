import type { OutputTimelineClip } from "./types";

export type OutputCompositionSegment = {
  clipId: string;
  sourceAssetId: string;
  materializedSegmentId?: string;
  sourceStartMs: number;
  sourceEndMs: number;
  outputStartMs: number;
  outputEndMs: number;
};

export function buildCompositionSegments(clips: OutputTimelineClip[]) {
  let outputCursorMs = 0;
  return clips.filter((clip) => clip.enabled).map((clip): OutputCompositionSegment => {
    const durationMs = Math.max(0, clip.endMs - clip.startMs);
    const segment = {
      clipId: clip.id,
      sourceAssetId: clip.sourceAssetId,
      materializedSegmentId: clip.materializedSegmentId,
      sourceStartMs: clip.startMs,
      sourceEndMs: clip.endMs,
      outputStartMs: outputCursorMs,
      outputEndMs: outputCursorMs + durationMs,
    };
    outputCursorMs = segment.outputEndMs;
    return segment;
  });
}

export function materializedLocalTime(sourceMs: number, sourceStartMs: number, sourceEndMs: number) {
  return Math.max(0, Math.min(sourceEndMs - sourceStartMs, sourceMs - sourceStartMs));
}

export function compositionPositionToSource(segments: OutputCompositionSegment[], outputMs: number) {
  if (!segments.length) return null;
  const boundedMs = Math.max(0, Math.min(outputMs, segments.at(-1)!.outputEndMs));
  const matchedIndex = segments.findIndex((segment) => boundedMs < segment.outputEndMs);
  const segmentIndex = matchedIndex >= 0 ? matchedIndex : segments.length - 1;
  const segment = segments[segmentIndex] ?? segments.at(-1)!;
  return {
    clipId: segment.clipId,
    sourceAssetId: segment.sourceAssetId,
    sourceMs: Math.min(segment.sourceEndMs, segment.sourceStartMs + Math.max(0, boundedMs - segment.outputStartMs)),
    outputMs: boundedMs,
    segmentIndex,
  };
}

export function sourcePositionToComposition(
  segments: OutputCompositionSegment[],
  clipId: string,
  sourceMs: number,
) {
  const segment = segments.find((item) => item.clipId === clipId);
  if (!segment) return null;
  return segment.outputStartMs + Math.max(0, Math.min(sourceMs, segment.sourceEndMs) - segment.sourceStartMs);
}
