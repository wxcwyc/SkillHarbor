import type { YoutubeSentenceTranscriptSegment } from "./types";

export type YoutubeTranscriptAlignmentPair = {
  sourceIndex: number | null;
  targetIndex: number | null;
  overlapScore: number;
};

type AlignmentAction = "done" | "match" | "skipSource" | "skipTarget";

type AlignmentState = {
  action: AlignmentAction;
  matchedPairs: number;
  totalCenterDistance: number;
  totalOverlapMs: number;
  totalOverlapScore: number;
};

function getOverlapMs(
  sourceSegment: YoutubeSentenceTranscriptSegment,
  targetSegment: YoutubeSentenceTranscriptSegment
) {
  return Math.max(0, Math.min(sourceSegment.endMs, targetSegment.endMs) - Math.max(sourceSegment.startMs, targetSegment.startMs));
}

function getOverlapScore(sourceSegment: YoutubeSentenceTranscriptSegment, targetSegment: YoutubeSentenceTranscriptSegment) {
  const overlapMs = getOverlapMs(sourceSegment, targetSegment);
  if (overlapMs <= 0) {
    return 0;
  }

  const normalizer = Math.max(sourceSegment.durationMs, targetSegment.durationMs);
  return normalizer > 0 ? overlapMs / normalizer : 0;
}

function getCenterDistance(
  sourceSegment: YoutubeSentenceTranscriptSegment,
  targetSegment: YoutubeSentenceTranscriptSegment
) {
  const sourceCenter = sourceSegment.startMs + sourceSegment.durationMs / 2;
  const targetCenter = targetSegment.startMs + targetSegment.durationMs / 2;
  return Math.abs(sourceCenter - targetCenter);
}

function isBetterAlignment(left: AlignmentState, right: AlignmentState) {
  if (left.totalOverlapMs !== right.totalOverlapMs) {
    return left.totalOverlapMs > right.totalOverlapMs;
  }

  if (left.totalOverlapScore !== right.totalOverlapScore) {
    return left.totalOverlapScore > right.totalOverlapScore;
  }

  if (left.matchedPairs !== right.matchedPairs) {
    return left.matchedPairs > right.matchedPairs;
  }

  if (left.totalCenterDistance !== right.totalCenterDistance) {
    return left.totalCenterDistance < right.totalCenterDistance;
  }

  const actionPriority: Record<AlignmentAction, number> = {
    match: 3,
    skipTarget: 2,
    skipSource: 1,
    done: 0
  };

  return actionPriority[left.action] > actionPriority[right.action];
}

export function alignTranscriptSegments(
  sourceSegments: YoutubeSentenceTranscriptSegment[],
  targetSegments: YoutubeSentenceTranscriptSegment[]
): YoutubeTranscriptAlignmentPair[] {
  const sourceCount = sourceSegments.length;
  const targetCount = targetSegments.length;
  const states: AlignmentState[][] = Array.from({ length: sourceCount + 1 }, () =>
    Array.from({ length: targetCount + 1 }, () => ({
      action: "done",
      matchedPairs: 0,
      totalCenterDistance: 0,
      totalOverlapMs: 0,
      totalOverlapScore: 0
    }))
  );

  for (let sourceIndex = sourceCount - 1; sourceIndex >= 0; sourceIndex -= 1) {
    for (let targetIndex = targetCount - 1; targetIndex >= 0; targetIndex -= 1) {
      const skipSourceState: AlignmentState = {
        ...states[sourceIndex + 1][targetIndex],
        action: "skipSource"
      };
      const skipTargetState: AlignmentState = {
        ...states[sourceIndex][targetIndex + 1],
        action: "skipTarget"
      };

      let bestState = isBetterAlignment(skipSourceState, skipTargetState) ? skipSourceState : skipTargetState;
      const overlapMs = getOverlapMs(sourceSegments[sourceIndex], targetSegments[targetIndex]);

      if (overlapMs > 0) {
        const overlapScore = getOverlapScore(sourceSegments[sourceIndex], targetSegments[targetIndex]);
        const centerDistance = getCenterDistance(sourceSegments[sourceIndex], targetSegments[targetIndex]);
        const nextState = states[sourceIndex + 1][targetIndex + 1];
        const matchState: AlignmentState = {
          action: "match",
          matchedPairs: nextState.matchedPairs + 1,
          totalCenterDistance: nextState.totalCenterDistance + centerDistance,
          totalOverlapMs: nextState.totalOverlapMs + overlapMs,
          totalOverlapScore: nextState.totalOverlapScore + overlapScore
        };

        if (isBetterAlignment(matchState, bestState)) {
          bestState = matchState;
        }
      }

      states[sourceIndex][targetIndex] = bestState;
    }
  }

  const matchedPairs = new Map<number, YoutubeTranscriptAlignmentPair>();
  const usedTargetIndexes = new Set<number>();
  let sourceIndex = 0;
  let targetIndex = 0;

  while (sourceIndex < sourceCount && targetIndex < targetCount) {
    const state = states[sourceIndex][targetIndex];

    if (state.action === "match") {
      const overlapScore = getOverlapScore(sourceSegments[sourceIndex], targetSegments[targetIndex]);
      matchedPairs.set(sourceIndex, {
        sourceIndex,
        targetIndex,
        overlapScore
      });
      usedTargetIndexes.add(targetIndex);
      sourceIndex += 1;
      targetIndex += 1;
      continue;
    }

    if (state.action === "skipSource") {
      sourceIndex += 1;
      continue;
    }

    if (state.action === "skipTarget") {
      targetIndex += 1;
      continue;
    }

    break;
  }

  const pairs: YoutubeTranscriptAlignmentPair[] = [];

  for (let currentSourceIndex = 0; currentSourceIndex < sourceCount; currentSourceIndex += 1) {
    const matchedPair = matchedPairs.get(currentSourceIndex);
    if (matchedPair) {
      pairs.push(matchedPair);
      continue;
    }

    pairs.push({
      sourceIndex: currentSourceIndex,
      targetIndex: null,
      overlapScore: 0
    });
  }

  for (let currentTargetIndex = 0; currentTargetIndex < targetCount; currentTargetIndex += 1) {
    if (usedTargetIndexes.has(currentTargetIndex)) {
      continue;
    }

    pairs.push({
      sourceIndex: null,
      targetIndex: currentTargetIndex,
      overlapScore: 0
    });
  }

  return pairs;
}
