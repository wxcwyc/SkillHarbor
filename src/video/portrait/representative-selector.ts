import type {
  VideoPortraitSelection,
  VideoPortraitTimelineUnit,
} from "./types";

function clamp(value: number) {
  return Math.min(1, Math.max(0, value));
}

function eventFamily(unit: VideoPortraitTimelineUnit) {
  const value = `${unit.eventType ?? ""} ${unit.role}`.toLowerCase();
  if (/traversal|movement|walk|move|explor|移动|行走|探索|推进/.test(value)) return "movement";
  if (/transition|转场|转换/.test(value)) return "transition";
  if (/dialog|conversation|对话|交互/.test(value)) return "dialogue";
  if (/combat|battle|fight|kill|战斗|击杀|反杀/.test(value)) return "combat";
  if (/payoff|result|收束|结果/.test(value)) return "payoff";
  return unit.eventType?.trim().toLowerCase() || unit.role.trim().toLowerCase();
}

function roleFamily(unit: VideoPortraitTimelineUnit) {
  const value = unit.role.toLowerCase();
  if (/setup|hook|context|铺垫|开场|背景/.test(value)) return "opening";
  if (/payoff|result|收束|结果/.test(value)) return "closing";
  if (/transition|turning|转场|转折/.test(value)) return "transition";
  return "process";
}

function disjointEntities(left: VideoPortraitTimelineUnit, right: VideoPortraitTimelineUnit) {
  const leftEntities = new Set(left.entities ?? []);
  const rightEntities = new Set(right.entities ?? []);
  return leftEntities.size > 0 && rightEntities.size > 0 &&
    ![...leftEntities].some((entity) => rightEntities.has(entity));
}

function sharedSemanticTag(left: VideoPortraitTimelineUnit, right: VideoPortraitTimelineUnit) {
  const leftTags = new Set([
    ...(left.contentTags ?? []),
    ...(left.eventTags ?? []),
    ...(left.operationalTags ?? []),
  ].map((item) => item.toLowerCase()));
  return [
    ...(right.contentTags ?? []),
    ...(right.eventTags ?? []),
    ...(right.operationalTags ?? []),
  ].some((item) => leftTags.has(item.toLowerCase()));
}

function shouldGroup(left: VideoPortraitTimelineUnit, right: VideoPortraitTimelineUnit) {
  if (left.sourceAssetId !== right.sourceAssetId || disjointEntities(left, right)) return false;
  const intersection = Math.max(0, Math.min(left.endMs, right.endMs) - Math.max(left.startMs, right.startMs));
  const shorterDuration = Math.max(1, Math.min(left.endMs - left.startMs, right.endMs - right.startMs));
  const gap = Math.max(0, Math.max(left.startMs, right.startMs) - Math.min(left.endMs, right.endMs));
  const temporallyRelated = intersection / shorterDuration >= 0.2 || gap <= 750;
  if (!temporallyRelated) return false;
  return eventFamily(left) === eventFamily(right) || sharedSemanticTag(left, right);
}

function unitScore(unit: VideoPortraitTimelineUnit) {
  const scores = unit.useScores;
  const primary = scores
    ? Math.max(scores.highlight, scores.hook, scores.proof, scores.payoff, scores.conversion)
    : 0.4;
  const context = scores?.context ?? 0.45;
  const confidence = unit.confidence ?? 0.55;
  const evidence = Math.min(1, unit.evidenceIds.length / 5);
  const durationSeconds = (unit.endMs - unit.startMs) / 1_000;
  const durationFit = durationSeconds >= 3 && durationSeconds <= 16
    ? 1
    : durationSeconds < 3
      ? durationSeconds / 3
      : Math.max(0.35, 1 - (durationSeconds - 16) / 40);
  const structuralValue = roleFamily(unit) === "opening" || roleFamily(unit) === "closing" || roleFamily(unit) === "transition"
    ? 0.8
    : 0.65;
  const qualityPenalty = /遮挡|模糊|黑屏|过曝|欠曝|重复帧/.test(unit.summary) ? 0.04 : 0;
  return clamp(
    primary * 0.4 +
    context * 0.18 +
    confidence * 0.18 +
    evidence * 0.1 +
    durationFit * 0.07 +
    structuralValue * 0.07 -
    qualityPenalty,
  );
}

function recommendationLimit(totalDurationMs: number, candidateCount: number) {
  const desired = totalDurationMs <= 90_000
    ? 3
    : totalDurationMs <= 360_000
      ? 5
      : totalDurationMs <= 900_000
        ? 7
        : 8;
  return Math.min(candidateCount, desired);
}

function timeBucket(unit: VideoPortraitTimelineUnit, totalDurationMs: number) {
  if (totalDurationMs <= 0) return 0;
  return Math.min(2, Math.floor((unit.startMs / totalDurationMs) * 3));
}

function semanticKeys(unit: VideoPortraitTimelineUnit) {
  return new Set([
    eventFamily(unit),
    ...(unit.contentTags ?? []),
    ...(unit.eventTags ?? []),
    ...(unit.operationalTags ?? []),
  ].map((item) => item.toLowerCase()));
}

function similarityPenalty(unit: VideoPortraitTimelineUnit, selected: VideoPortraitTimelineUnit[]) {
  const keys = semanticKeys(unit);
  const mostShared = selected.reduce((highest, item) => {
    const other = semanticKeys(item);
    const shared = [...keys].filter((key) => other.has(key)).length;
    return Math.max(highest, shared / Math.max(1, Math.min(keys.size, other.size)));
  }, 0);
  return mostShared * 0.08;
}

function strongerSequenceAlternatives(
  units: VideoPortraitTimelineUnit[],
  scores: Record<string, number>,
) {
  const alternatives = new Map<string, string>();
  for (const unit of units) {
    if (eventFamily(unit) !== "movement") continue;
    const unitText = `${unit.summary} ${(unit.eventTags ?? []).join(" ")}`;
    if (!/接近|前往|朝向|转向|引入|为后续|准备进入|通道入口/.test(unitText)) continue;
    const stronger = units
      .filter((candidate) => {
        if (
          candidate.id === unit.id ||
          candidate.sourceAssetId !== unit.sourceAssetId ||
          eventFamily(candidate) !== "movement" ||
          candidate.startMs < unit.endMs ||
          disjointEntities(unit, candidate)
        ) return false;
        const candidateText = `${candidate.summary} ${(candidate.eventTags ?? []).join(" ")}`;
        if (!/进入|穿过|到达|转入|沿.+(?:前进|移动)|经过|继续向前/.test(candidateText)) return false;
        const gap = candidate.startMs - unit.endMs;
        if (gap < 8_000 || gap > 30_000) return false;
        const moreComplete = candidate.endMs - candidate.startMs > unit.endMs - unit.startMs ||
          candidate.evidenceIds.length > unit.evidenceIds.length;
        return moreComplete && scores[candidate.id]! >= scores[unit.id]! + 0.02;
      })
      .sort((left, right) => scores[right.id]! - scores[left.id]!)[0];
    if (stronger) alternatives.set(unit.id, stronger.id);
  }
  return alternatives;
}

export function selectPortraitRepresentatives(
  units: VideoPortraitTimelineUnit[],
  totalDurationMs: number,
): VideoPortraitSelection {
  if (units.length === 0) {
    return { recommendedUnitIds: [], groups: [], reasons: {}, representativeScores: {} };
  }

  const ordered = [...units].sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
  const parent = ordered.map((_, index) => index);
  const find = (index: number): number => parent[index] === index ? index : (parent[index] = find(parent[index]!));
  const join = (left: number, right: number) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parent[rightRoot] = leftRoot;
  };
  for (let left = 0; left < ordered.length; left += 1) {
    for (let right = left + 1; right < ordered.length; right += 1) {
      if (ordered[right]!.startMs - ordered[left]!.endMs > 750) break;
      if (shouldGroup(ordered[left]!, ordered[right]!)) join(left, right);
    }
  }

  const scores = Object.fromEntries(ordered.map((unit) => [unit.id, Number(unitScore(unit).toFixed(3))]));
  const grouped = new Map<number, VideoPortraitTimelineUnit[]>();
  ordered.forEach((unit, index) => grouped.set(find(index), [...(grouped.get(find(index)) ?? []), unit]));
  const groups = [...grouped.values()]
    .filter((items) => items.length > 1)
    .map((items, index) => {
      const recommended = [...items].sort((left, right) =>
        scores[right.id]! - scores[left.id]! || (right.endMs - right.startMs) - (left.endMs - left.startMs)
      )[0]!;
      return {
        id: `portrait_selection_group_${index + 1}`,
        unitIds: items.map((item) => item.id),
        recommendedUnitId: recommended.id,
      };
    });
  const groupedAlternatives = new Set(groups.flatMap((group) =>
    group.unitIds.filter((id) => id !== group.recommendedUnitId)
  ));
  const candidates = ordered.filter((unit) => !groupedAlternatives.has(unit.id));
  const sequenceAlternatives = strongerSequenceAlternatives(candidates, scores);
  const limit = recommendationLimit(totalDurationMs, candidates.length);
  const selected: VideoPortraitTimelineUnit[] = [];
  const selectedIds = new Set<string>();

  while (selected.length < limit) {
    const roleFamilies = new Set(selected.map(roleFamily));
    const buckets = new Set(selected.map((item) => timeBucket(item, totalDurationMs)));
    const next = candidates
      .filter((unit) => !selectedIds.has(unit.id))
      .map((unit) => ({
        unit,
        adjusted:
          scores[unit.id]! +
          (roleFamilies.has(roleFamily(unit)) ? 0 : 0.08) +
          (buckets.has(timeBucket(unit, totalDurationMs)) ? 0 : 0.08) -
          (sequenceAlternatives.has(unit.id) ? 0.14 : 0) -
          similarityPenalty(unit, selected),
      }))
      .sort((left, right) => right.adjusted - left.adjusted || left.unit.startMs - right.unit.startMs)[0]?.unit;
    if (!next) break;
    selected.push(next);
    selectedIds.add(next.id);
  }

  const reasons: Record<string, string> = {};
  for (const unit of ordered) {
    const group = groups.find((item) => item.unitIds.includes(unit.id));
    if (group && group.recommendedUnitId !== unit.id) {
      reasons[unit.id] = "与已推荐片段属于同一时段候选，默认保留更完整或更具代表性的一段。";
    } else if (sequenceAlternatives.has(unit.id) && selectedIds.has(sequenceAlternatives.get(unit.id)!)) {
      reasons[unit.id] = "与已推荐的后续路线片段内容重复，后者包含更完整的场景进入过程。";
    } else if (selectedIds.has(unit.id)) {
      const role = roleFamily(unit);
      const purpose = role === "opening" ? "覆盖内容建立" : role === "closing" ? "提供自然收束" : role === "transition" ? "保留关键转场" : "覆盖主要过程";
      reasons[unit.id] = `系统推荐：${purpose}，并减少与其他片段的内容重复。`;
    } else {
      const obstructed = /遮挡|模糊|黑屏|过曝|欠曝|重复帧/.test(unit.summary);
      reasons[unit.id] = obstructed
        ? "画面可用度低于当前推荐组合，可按需要手动保留。"
        : "代表性和信息增量低于当前推荐组合，可按需要手动保留。";
    }
  }

  return {
    recommendedUnitIds: ordered.filter((unit) => selectedIds.has(unit.id)).map((unit) => unit.id),
    groups,
    reasons,
    representativeScores: scores,
  };
}
