import { getLatestVideoPortraitForJob, getVideoPortrait } from "../portrait/store";
import type { VideoPortrait } from "../portrait/types";
import { listPortraitSlices } from "../slices/store";
import type { PortraitSlice } from "../slices/types";
import {
  createStoredCreativeBrief,
  getCreativeBrief,
  markCreativeBriefStale,
  updateSystemSuggestedCreativeBrief,
} from "./store";
import type { CreateCreativeBriefRequest } from "./types";

const SUGGESTION_VERSION = 3;

const NEGATED_EVIDENCE = /(?:没有|未见|未出现|未发生|无法|不能|不适合|避免|缺少|不足|无明确|而非|并非|not\b|without\b|no\s+(?:clear|verified|verifiable))/i;

function positiveEvidenceText(values: string[]) {
  return values
    .flatMap((value) => value.split(/[。！？；\n]+/))
    .map((value) => value.trim())
    .filter((value) => value && !NEGATED_EVIDENCE.test(value))
    .join(" ")
    .toLowerCase();
}

function keywordScore(text: string, pattern: RegExp) {
  return text.match(pattern)?.length ?? 0;
}

function suggestedAudience(portrait: VideoPortrait) {
  const entity = portrait.contentIdentity.entityName;
  const contentType = portrait.contentIdentity.contentType;
  const evidenceText = positiveEvidenceText([
    portrait.summary,
    ...(portrait.operationalAssessment?.suitableUses ?? []),
    ...portrait.structure,
    ...portrait.timelineUnits.flatMap((unit) => [
      unit.summary,
      ...(unit.contentTags ?? []),
      ...(unit.eventTags ?? []),
      ...(unit.emotionTags ?? []),
      ...unit.valueDimensions,
    ]),
  ]);
  if (contentType === "game") {
    const combatScore = keywordScore(evidenceText, /(战斗|击杀|反杀|boss|受击|交战|combat|kill|victory)/gi);
    const explorationScore = keywordScore(evidenceText, /(探索|环境|场景|世界观|城堡|路线|空间|氛围|跑图|explor|environment|world)/gi);
    if (combatScore > 0 && combatScore * 1.5 > explorationScore) {
      return `${entity}玩家及关注实机战斗、关键操作内容的受众`;
    }
    if (explorationScore > 0) {
      return `${entity}玩家及关注世界探索、场景氛围内容的受众`;
    }
    return `${entity}玩家及关注本段实机内容的受众`;
  }
  if (contentType === "seeding" || contentType === "product_review") return `${entity}的潜在购买和对比决策受众`;
  if (contentType === "knowledge" || contentType === "tutorial") return `希望理解或实践${entity}相关内容的受众`;
  return `对${entity}相关内容感兴趣的受众`;
}

function suggestedFocusPoints(portrait: VideoPortrait) {
  const values = portrait.valueMap.slice().sort((left, right) => right.score - left.score).map((item) => item.dimension);
  const opportunities = portrait.clipOpportunities.slice().sort((left, right) => right.score - left.score).map((item) => item.role);
  return [...new Set([...values, ...opportunities])].slice(0, 6);
}

function suggestedOutputShape(slices: PortraitSlice[]) {
  const enabled = slices.filter((slice) => slice.enabled !== false);
  if (enabled.length === 0) {
    return { outputCount: 1 as const, durationRangeMs: { min: 15_000, max: 45_000 } };
  }
  const totalDurationMs = enabled.reduce((sum, slice) => sum + Math.max(0, slice.endMs - slice.startMs), 0);
  const outputCount: 1 | 2 | 3 = enabled.length >= 7 && totalDurationMs >= 75_000
    ? 3
    : enabled.length >= 4 && totalDurationMs >= 30_000
      ? 2
      : 1;
  const targetDurationMs = totalDurationMs / outputCount;
  const min = Math.max(8_000, Math.min(30_000, Math.round(targetDurationMs * 0.65 / 1000) * 1000));
  const max = Math.max(min, Math.min(45_000, Math.round(targetDurationMs * 1.1 / 1000) * 1000));
  return { outputCount, durationRangeMs: { min, max } };
}

function hasUserStrategy(input: CreateCreativeBriefRequest) {
  return input.audience !== undefined || input.focusPoints !== undefined || input.outputCount !== undefined ||
    input.durationRangeMs !== undefined || input.maxCrossOutputOverlap !== undefined ||
    input.requiredExpressions !== undefined || input.forbiddenExpressions !== undefined ||
    input.tone !== undefined || input.cta !== undefined;
}

export function createCreativeBrief(input: CreateCreativeBriefRequest) {
  if (input.reuseMode !== undefined && input.reuseMode !== "same_source") {
    throw new Error("Creative brief reuseMode must be same_source");
  }
  if (input.outputCount !== undefined && ![1, 2, 3].includes(input.outputCount)) {
    throw new Error("Creative brief output count must be between 1 and 3");
  }
  const portrait = getVideoPortrait(input.videoPortraitId);
  if (!portrait || portrait.status !== "confirmed") throw new Error("A confirmed portrait is required");
  if (portrait.jobId !== input.jobId) throw new Error("Portrait does not belong to the requested job");
  const focusPoints = input.focusPoints ?? suggestedFocusPoints(portrait);
  const slices = listPortraitSlices({ jobId: input.jobId, videoPortraitId: portrait.id })
    .filter((slice) => slice.videoPortraitVersion === portrait.version);
  const outputShape = suggestedOutputShape(slices);
  return createStoredCreativeBrief({
    jobId: input.jobId,
    videoPortraitId: portrait.id,
    videoPortraitVersion: portrait.version,
    audience: input.audience?.trim() || suggestedAudience(portrait),
    objective: input.objective,
    targetPlatforms: input.targetPlatforms,
    outputCount: input.outputCount ?? outputShape.outputCount,
    durationRangeMs: input.durationRangeMs ?? outputShape.durationRangeMs,
    focusPoints: focusPoints.length > 0 ? focusPoints : portrait.structure.slice(0, 4),
    reuseMode: "same_source",
    maxCrossOutputOverlap: input.maxCrossOutputOverlap ?? 0.65,
    requiredExpressions: input.requiredExpressions ?? portrait.integrityConstraints,
    forbiddenExpressions: input.forbiddenExpressions ?? portrait.risks,
    tone: input.tone?.trim() || "清晰、紧凑、基于视频证据",
    cta: input.cta?.trim() || (input.objective === "conversion" ? "引导了解完整信息" : "引导继续关注相关内容"),
    strategySource: hasUserStrategy(input) ? "user_provided" : "system_suggested",
    suggestionVersion: SUGGESTION_VERSION,
    portraitUpdatedAt: portrait.updatedAt,
  });
}

export function refreshCreativeBriefStaleness(id: string) {
  const brief = getCreativeBrief(id);
  if (!brief || brief.status === "stale") return brief;
  const portrait = getVideoPortrait(brief.videoPortraitId);
  if (!portrait || portrait.status !== "confirmed") return markCreativeBriefStale(id, "portrait_stale");
  const latest = getLatestVideoPortraitForJob(brief.jobId, "confirmed");
  if (!latest || latest.id !== brief.videoPortraitId || latest.version !== brief.videoPortraitVersion) {
    return markCreativeBriefStale(id, "portrait_version_changed");
  }
  if (portrait.updatedAt !== brief.portraitUpdatedAt) return markCreativeBriefStale(id, "portrait_changed");
  if (
    brief.status === "needs_confirmation" &&
    brief.strategySource === "system_suggested" &&
    (brief.suggestionVersion ?? 0) < SUGGESTION_VERSION
  ) {
    const slices = listPortraitSlices({ jobId: brief.jobId, videoPortraitId: portrait.id })
      .filter((slice) => slice.videoPortraitVersion === portrait.version);
    const outputShape = suggestedOutputShape(slices);
    const focusPoints = suggestedFocusPoints(portrait);
    return updateSystemSuggestedCreativeBrief(id, {
      audience: suggestedAudience(portrait),
      outputCount: outputShape.outputCount,
      durationRangeMs: outputShape.durationRangeMs,
      focusPoints: focusPoints.length > 0 ? focusPoints : portrait.structure.slice(0, 4),
      requiredExpressions: portrait.integrityConstraints,
      forbiddenExpressions: portrait.risks,
      tone: "清晰、紧凑、基于视频证据",
      cta: brief.objective === "conversion" ? "引导了解完整信息" : "引导继续关注相关内容",
      suggestionVersion: SUGGESTION_VERSION,
    });
  }
  return brief;
}
