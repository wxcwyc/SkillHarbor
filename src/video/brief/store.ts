import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";
import type { CreativeBrief, CreateCreativeBriefInput, UpdateCreativeBriefInput } from "./types";

const STORE_PATH = videoOpsStorePath("creative-briefs.json");
const briefs = new Map<string, CreativeBrief>();
let loaded = false;

function clone(brief: CreativeBrief) {
  return structuredClone(brief);
}

function nowIso() {
  return new Date().toISOString();
}

function unique<T extends string>(values: T[]): T[] {
  return [...new Set(values.filter((value) => value.trim()).map((value) => value.trim() as T))];
}

function sameValues(left: string[], right: string[]) {
  const normalizedLeft = unique(left).sort();
  const normalizedRight = unique(right).sort();
  return normalizedLeft.length === normalizedRight.length &&
    normalizedLeft.every((value, index) => value === normalizedRight[index]);
}

function withoutLearningSummary(
  brief: CreativeBrief,
  operationStrategy = brief.operationStrategy,
) {
  if (!operationStrategy || !brief.strategyLearningSummary) {
    return operationStrategy;
  }
  const suffix = ` 历史表现实验：${brief.strategyLearningSummary}`;
  return operationStrategy.endsWith(suffix)
    ? operationStrategy.slice(0, -suffix.length)
    : operationStrategy;
}

function validate(brief: CreativeBrief) {
  if (![1, 2, 3].includes(brief.outputCount)) throw new Error("Creative brief output count must be between 1 and 3");
  if (brief.reuseMode !== "same_source") throw new Error("Creative brief reuseMode must be same_source");
  if (brief.targetPlatforms.length === 0) throw new Error("Creative brief requires a target platform");
  if (!["zh-CN", "en-US"].includes(brief.outputLanguage)) throw new Error("Creative brief output language is invalid");
  if (!brief.audience.trim()) throw new Error("Creative brief audience is required");
  if (!Number.isFinite(brief.durationRangeMs.min) || !Number.isFinite(brief.durationRangeMs.max) ||
    brief.durationRangeMs.min < 1_000 || brief.durationRangeMs.max < brief.durationRangeMs.min) {
    throw new Error("Creative brief duration range is invalid");
  }
  if (brief.maxCrossOutputOverlap < 0 || brief.maxCrossOutputOverlap > 1) {
    throw new Error("Creative brief overlap must be between 0 and 1");
  }
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const stored of Object.values(readJsonRecordFile<CreativeBrief>(STORE_PATH))) {
    const brief: CreativeBrief = {
      ...stored,
      outputLanguage: stored.outputLanguage === "en-US" ? "en-US" : "zh-CN",
      appliedStrategyInsightIds: unique(stored.appliedStrategyInsightIds ?? []),
    };
    briefs.set(brief.id, clone(brief));
  }
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries([...briefs.entries()].map(([id, brief]) => [id, clone(brief)])));
}

export function createStoredCreativeBrief(input: CreateCreativeBriefInput) {
  ensureLoaded();
  const timestamp = nowIso();
  const version = Math.max(0, ...[...briefs.values()].filter((brief) => brief.jobId === input.jobId).map((brief) => brief.version)) + 1;
  const brief: CreativeBrief = {
    ...structuredClone(input),
    appliedStrategyInsightIds: unique(input.appliedStrategyInsightIds ?? []),
    id: `creative_brief_${Math.random().toString(36).slice(2, 10)}`,
    version,
    status: "needs_confirmation",
    targetPlatforms: unique(input.targetPlatforms),
    focusPoints: unique(input.focusPoints),
    requiredExpressions: unique(input.requiredExpressions),
    forbiddenExpressions: unique(input.forbiddenExpressions),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  validate(brief);
  briefs.set(brief.id, brief);
  persist();
  return clone(brief);
}

export function getCreativeBrief(id: string) {
  ensureLoaded();
  const brief = briefs.get(id);
  return brief ? clone(brief) : null;
}

export function listCreativeBriefs(filter: { jobId?: string; videoPortraitId?: string } = {}) {
  ensureLoaded();
  return [...briefs.values()]
    .filter((brief) => !filter.jobId || brief.jobId === filter.jobId)
    .filter((brief) => !filter.videoPortraitId || brief.videoPortraitId === filter.videoPortraitId)
    .sort((left, right) => right.version - left.version || right.updatedAt.localeCompare(left.updatedAt))
    .map(clone);
}

export function updateCreativeBrief(id: string, update: UpdateCreativeBriefInput) {
  ensureLoaded();
  const existing = briefs.get(id);
  if (!existing) return null;
  if (existing.status !== "needs_confirmation") throw new Error("Only unconfirmed creative briefs can be updated");
  const nextAudience = update.audience ?? existing.audience;
  const nextObjective = update.objective ?? existing.objective;
  const nextTargetPlatforms = unique(update.targetPlatforms ?? existing.targetPlatforms);
  const strategyScopeChanged =
    nextAudience.trim() !== existing.audience.trim() ||
    nextObjective !== existing.objective ||
    !sameValues(nextTargetPlatforms, existing.targetPlatforms);
  const updated: CreativeBrief = {
    ...existing,
    audience: nextAudience,
    objective: nextObjective,
    targetPlatforms: nextTargetPlatforms,
    outputLanguage: update.outputLanguage ?? existing.outputLanguage,
    outputCount: update.outputCount ?? existing.outputCount,
    durationRangeMs: structuredClone(update.durationRangeMs ?? existing.durationRangeMs),
    focusPoints: unique(update.focusPoints ?? existing.focusPoints),
    maxCrossOutputOverlap: update.maxCrossOutputOverlap ?? existing.maxCrossOutputOverlap,
    requiredExpressions: unique(update.requiredExpressions ?? existing.requiredExpressions),
    forbiddenExpressions: unique(update.forbiddenExpressions ?? existing.forbiddenExpressions),
    tone: update.tone ?? existing.tone,
    accountPositioning: update.accountPositioning ?? existing.accountPositioning,
    operationStrategy: strategyScopeChanged
      ? withoutLearningSummary(existing, update.operationStrategy ?? existing.operationStrategy)
      : update.operationStrategy ?? existing.operationStrategy,
    strategyConnectionId: strategyScopeChanged ? undefined : existing.strategyConnectionId,
    strategyFormat: strategyScopeChanged ? undefined : existing.strategyFormat,
    appliedStrategyInsightIds: strategyScopeChanged ? [] : existing.appliedStrategyInsightIds,
    strategyLearningSummary: strategyScopeChanged ? undefined : existing.strategyLearningSummary,
    cta: update.cta ?? existing.cta,
    strategySource: "user_provided",
    updatedAt: nowIso(),
  };
  validate(updated);
  briefs.set(id, updated);
  persist();
  return clone(updated);
}

export function updateSystemSuggestedCreativeBrief(
  id: string,
  update: Pick<
    CreativeBrief,
    "audience" | "outputCount" | "durationRangeMs" | "focusPoints" |
    "requiredExpressions" | "forbiddenExpressions" | "tone" | "accountPositioning" | "operationStrategy" | "cta" | "suggestionVersion"
  >,
) {
  ensureLoaded();
  const existing = briefs.get(id);
  if (!existing) return null;
  if (existing.status !== "needs_confirmation" || existing.strategySource !== "system_suggested") {
    return clone(existing);
  }
  const updated: CreativeBrief = {
    ...existing,
    ...structuredClone(update),
    focusPoints: unique(update.focusPoints),
    requiredExpressions: unique(update.requiredExpressions),
    forbiddenExpressions: unique(update.forbiddenExpressions),
    updatedAt: nowIso(),
  };
  validate(updated);
  briefs.set(id, updated);
  persist();
  return clone(updated);
}

export function confirmCreativeBrief(id: string, confirmedBy?: string) {
  ensureLoaded();
  const existing = briefs.get(id);
  if (!existing) return null;
  if (existing.status === "stale") throw new Error("Stale creative brief cannot be confirmed");
  const timestamp = nowIso();
  const confirmed: CreativeBrief = {
    ...existing,
    status: "confirmed",
    confirmedBy: confirmedBy?.trim() || undefined,
    confirmedAt: timestamp,
    updatedAt: timestamp,
  };
  briefs.set(id, confirmed);
  persist();
  return clone(confirmed);
}

export function markCreativeBriefStale(id: string, reason: string) {
  ensureLoaded();
  const existing = briefs.get(id);
  if (!existing) return null;
  const stale: CreativeBrief = { ...existing, status: "stale", staleReason: reason.trim() || "portrait_changed", updatedAt: nowIso() };
  briefs.set(id, stale);
  persist();
  return clone(stale);
}

export function __resetCreativeBriefStoreForTests() {
  briefs.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
