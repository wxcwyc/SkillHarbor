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

function semanticFamily(event: VideoLocalEventObservation) {
  const value = [
    event.eventType,
    event.action,
    event.result,
    ...(event.eventTags ?? []),
    ...(event.operationalTags ?? []),
  ].join(" ");
  if (/combat|battle|fight|kill|战斗|击杀|反杀|受击/i.test(value)) return "combat";
  if (/dialog|conversation|对话|交谈|互动/i.test(value)) return "dialogue";
  if (/result|payoff|victory|完成任务|胜利|奖励|掉落/i.test(value)) return "result";
  if (/traversal|movement|walking|walk|move|explor|transition|移动|行走|探索|转场|过渡|场景切换|空间建立|进入|前进|穿过|下台阶/i.test(value)) return "movement";
  return null;
}

function subjectFamily(value: string) {
  if (
    /player|玩家|主角/i.test(value) ||
    /(?:第三人称|第一人称)[^，。]{0,24}角色/.test(value) ||
    /(?:披甲|穿甲|盔甲|披风|斗篷|持武器)[^，。]{0,12}角色/.test(value)
  ) {
    return "player";
  }
  const cleaned = normalized(value)
    .replace(/third[- ]person|first[- ]person|第三人称|第一人称|视角/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned;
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

function isContinuousMovement(left: VideoLocalEventObservation, right: VideoLocalEventObservation) {
  const gapMs = right.startMs - left.endMs;
  return left.partitionId === right.partitionId &&
    left.confidence >= 0.7 &&
    right.confidence >= 0.7 &&
    gapMs >= -2_500 &&
    gapMs <= 3_500 &&
    right.endMs - left.startMs <= 30_000 &&
    semanticFamily(left) === "movement" &&
    semanticFamily(right) === "movement" &&
    subjectFamily(left.subject) === subjectFamily(right.subject);
}

function mergePair(
  left: VideoLocalEventObservation,
  right: VideoLocalEventObservation,
  mode: "duplicate" | "continuous",
) {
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
  const action = normalized(left.action) === normalized(right.action)
    ? primary.action
    : `${left.action}，随后${right.action}`.slice(0, 320);
  return {
    ...structuredClone(primary),
    confidence: mode === "continuous" ? Math.min(left.confidence, right.confidence) : primary.confidence,
    subject: mode === "continuous" ? left.subject : primary.subject,
    action: mode === "continuous" ? action : primary.action,
    result: mode === "continuous" ? right.result : primary.result,
    startMs: Math.min(left.startMs, right.startMs),
    endMs: Math.max(left.endMs, right.endMs),
    evidenceIds: [...new Set([...left.evidenceIds, ...right.evidenceIds])] as [string, ...string[]],
    frameReferences: [...left.frameReferences, ...right.frameReferences],
    uncertainty: [...new Set([...left.uncertainty, ...right.uncertainty])],
    contentTags: mergeStrings(left.contentTags, right.contentTags),
    eventTags: mergeStrings(left.eventTags, right.eventTags),
    emotionTags: mergeStrings(left.emotionTags, right.emotionTags),
    operationalTags: mergeStrings(left.operationalTags, right.operationalTags),
    valueDimensions: mergeStrings(left.valueDimensions, right.valueDimensions),
    recommendedUses: mergeStrings(left.recommendedUses, right.recommendedUses) as VideoLocalEventObservation["recommendedUses"],
    avoidReasons: mergeStrings(left.avoidReasons, right.avoidReasons),
    useScores,
    bestUse: mode === "continuous"
      ? mergeStrings(left.bestUse ? [left.bestUse] : [], right.bestUse ? [right.bestUse] : []).join("；").slice(0, 320) || undefined
      : primary.bestUse,
    notGoodFor: mergeStrings(left.notGoodFor, right.notGoodFor),
    editHint: mode === "continuous"
      ? mergeStrings(left.editHint ? [left.editHint] : [], right.editHint ? [right.editHint] : []).join("；").slice(0, 320) || undefined
      : primary.editHint,
  };
}

export function mergeLocalEventObservations(events: VideoLocalEventObservation[]) {
  const merged: VideoLocalEventObservation[] = [];
  for (const event of [...events].sort((left, right) => left.startMs - right.startMs)) {
    const duplicateIndex = merged.findIndex((candidate) => isDuplicate(candidate, event));
    if (duplicateIndex >= 0) {
      merged[duplicateIndex] = mergePair(merged[duplicateIndex]!, event, "duplicate");
      continue;
    }
    const previous = merged.at(-1);
    if (previous && isContinuousMovement(previous, event)) {
      merged[merged.length - 1] = mergePair(previous, event, "continuous");
      continue;
    }
    merged.push(structuredClone(event));
  }
  return merged;
}
