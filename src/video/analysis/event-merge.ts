import type { VideoLocalEventObservation } from "../analysis-types";

function normalized(value: string) {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function sharesFrame(left: VideoLocalEventObservation, right: VideoLocalEventObservation) {
  const hashes = new Set(left.frameReferences.map((frame) => frame.frameHash).filter(Boolean));
  return right.frameReferences.some((frame) => frame.frameHash && hashes.has(frame.frameHash));
}

function sharesEvidence(left: VideoLocalEventObservation, right: VideoLocalEventObservation) {
  const ids = new Set(left.evidenceIds);
  return right.evidenceIds.some((id) => ids.has(id));
}

function isDuplicate(left: VideoLocalEventObservation, right: VideoLocalEventObservation) {
  const overlaps = left.startMs < right.endMs && right.startMs < left.endMs;
  if (!overlaps) return false;
  return sharesFrame(left, right) || sharesEvidence(left, right) || (
    left.partitionId !== right.partitionId &&
    normalized(left.action) === normalized(right.action) &&
    normalized(left.result) === normalized(right.result)
  );
}

function mergePair(left: VideoLocalEventObservation, right: VideoLocalEventObservation) {
  const primary = left.confidence >= right.confidence ? left : right;
  const mergeStrings = (a: string[] | undefined, b: string[] | undefined) => [...new Set([...(a ?? []), ...(b ?? [])])];
  const useScores = left.useScores || right.useScores
    ? {
        highlight: Math.max(left.useScores?.highlight ?? 0, right.useScores?.highlight ?? 0),
        hook: Math.max(left.useScores?.hook ?? 0, right.useScores?.hook ?? 0),
        proof: Math.max(left.useScores?.proof ?? 0, right.useScores?.proof ?? 0),
        payoff: Math.max(left.useScores?.payoff ?? 0, right.useScores?.payoff ?? 0),
        conversion: Math.max(left.useScores?.conversion ?? 0, right.useScores?.conversion ?? 0),
        context: Math.max(left.useScores?.context ?? 0, right.useScores?.context ?? 0),
      }
    : undefined;
  return {
    ...structuredClone(primary),
    startMs: Math.min(left.startMs, right.startMs),
    endMs: Math.max(left.endMs, right.endMs),
    evidenceIds: [...new Set([...left.evidenceIds, ...right.evidenceIds])] as [string, ...string[]],
    frameReferences: [...left.frameReferences, ...right.frameReferences],
    uncertainty: [...new Set([...left.uncertainty, ...right.uncertainty])],
    contentTags: mergeStrings(left.contentTags, right.contentTags),
    eventTags: mergeStrings(left.eventTags, right.eventTags),
    emotionTags: mergeStrings(left.emotionTags, right.emotionTags),
    operationalTags: mergeStrings(left.operationalTags, right.operationalTags),
    useScores,
    notGoodFor: mergeStrings(left.notGoodFor, right.notGoodFor),
  };
}

export function mergeLocalEventObservations(events: VideoLocalEventObservation[]) {
  const merged: VideoLocalEventObservation[] = [];
  for (const event of [...events].sort((left, right) => left.startMs - right.startMs)) {
    const duplicateIndex = merged.findIndex((candidate) => isDuplicate(candidate, event));
    if (duplicateIndex < 0) merged.push(structuredClone(event));
    else merged[duplicateIndex] = mergePair(merged[duplicateIndex]!, event);
  }
  return merged;
}
