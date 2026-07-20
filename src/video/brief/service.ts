import { getLatestVideoPortraitForJob, getVideoPortrait } from "../portrait/store";
import type { VideoPortrait } from "../portrait/types";
import {
  createStoredCreativeBrief,
  getCreativeBrief,
  markCreativeBriefStale,
} from "./store";
import type { CreateCreativeBriefRequest } from "./types";

function suggestedAudience(portrait: VideoPortrait) {
  const entity = portrait.contentIdentity.entityName;
  const contentType = portrait.contentIdentity.contentType;
  if (contentType === "game") return `${entity}玩家及高光操作内容受众`;
  if (contentType === "seeding" || contentType === "product_review") return `${entity}的潜在购买和对比决策受众`;
  if (contentType === "knowledge" || contentType === "tutorial") return `希望理解或实践${entity}相关内容的受众`;
  return `对${entity}相关内容感兴趣的受众`;
}

function suggestedFocusPoints(portrait: VideoPortrait) {
  const values = portrait.valueMap.slice().sort((left, right) => right.score - left.score).map((item) => item.dimension);
  const opportunities = portrait.clipOpportunities.slice().sort((left, right) => right.score - left.score).map((item) => item.role);
  return [...new Set([...values, ...opportunities])].slice(0, 6);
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
  return createStoredCreativeBrief({
    jobId: input.jobId,
    videoPortraitId: portrait.id,
    videoPortraitVersion: portrait.version,
    audience: input.audience?.trim() || suggestedAudience(portrait),
    objective: input.objective,
    targetPlatforms: input.targetPlatforms,
    outputCount: input.outputCount ?? 1,
    durationRangeMs: input.durationRangeMs ?? { min: 15_000, max: 45_000 },
    focusPoints: focusPoints.length > 0 ? focusPoints : portrait.structure.slice(0, 4),
    reuseMode: "same_source",
    maxCrossOutputOverlap: input.maxCrossOutputOverlap ?? 0.65,
    requiredExpressions: input.requiredExpressions ?? portrait.integrityConstraints,
    forbiddenExpressions: input.forbiddenExpressions ?? portrait.risks,
    tone: input.tone?.trim() || "清晰、紧凑、基于视频证据",
    cta: input.cta?.trim() || (input.objective === "conversion" ? "引导了解完整信息" : "引导继续关注相关内容"),
    strategySource: hasUserStrategy(input) ? "user_provided" : "system_suggested",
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
  return brief;
}
