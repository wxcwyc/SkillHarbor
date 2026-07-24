import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";
import { attachVideoOpsJobRecords, updateVideoOpsJob } from "../job-store";
import type {
  CreateVideoPortraitInput,
  UpdateVideoPortraitInput,
  VideoPortrait,
} from "./types";
import { assertValidVideoPortrait } from "./schema";
import { selectPortraitRepresentatives } from "./representative-selector";
import { recordVideoAuditEventSafe } from "../audit/store";

const STORE_PATH = videoOpsStorePath("video-portraits.json");
const portraits = new Map<string, VideoPortrait>();
let loaded = false;

function clone(portrait: VideoPortrait) {
  return structuredClone(portrait);
}

function nowIso() {
  return new Date().toISOString();
}

function makeId() {
  return `video_portrait_${Math.random().toString(36).slice(2, 10)}`;
}

function unique(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function emptyGuidance() {
  return {
    recommendedRecognition: [],
    disabledRecognition: [],
    uiSignals: [],
    misclassificationBoundaries: [],
  };
}

function defaultUseScores(role = "") {
  const normalizedRole = role.toLowerCase();
  return {
    highlight: normalizedRole === "hook" || normalizedRole === "payoff" ? 0.65 : 0.4,
    hook: normalizedRole === "hook" ? 0.65 : 0.35,
    proof: normalizedRole === "proof" ? 0.65 : 0.35,
    payoff: normalizedRole === "payoff" ? 0.65 : 0.35,
    conversion: 0.3,
    context: normalizedRole === "context" ? 0.65 : 0.45,
  };
}

function normalizeTimelineUnits(units: VideoPortrait["timelineUnits"]): VideoPortrait["timelineUnits"] {
  return units.map((unit) => ({
    ...unit,
    contentTags: [...(unit.contentTags ?? [])],
    eventTags: [...(unit.eventTags ?? [])],
    emotionTags: [...(unit.emotionTags ?? [])],
    operationalTags: [...(unit.operationalTags ?? [])],
    useScores: { ...(unit.useScores ?? defaultUseScores(unit.role)) },
    notGoodFor: [...(unit.notGoodFor ?? [])],
  }));
}

function normalizeSelection(
  selection: VideoPortrait["selection"] | undefined,
  units: VideoPortrait["timelineUnits"],
) {
  if (!selection) {
    return selectPortraitRepresentatives(units, Math.max(0, ...units.map((unit) => unit.endMs)));
  }
  return {
    recommendedUnitIds: [...selection.recommendedUnitIds],
    groups: selection.groups.map((group) => ({
      id: group.id,
      unitIds: [...group.unitIds],
      recommendedUnitId: group.recommendedUnitId,
    })),
    reasons: { ...selection.reasons },
    representativeScores: { ...selection.representativeScores },
  };
}

function normalizedStringList(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function normalizeStoredPortrait(portrait: VideoPortrait): VideoPortrait {
  const timelineUnits = normalizeTimelineUnits(portrait.timelineUnits);
  return {
    ...portrait,
    guidance: portrait.guidance ?? emptyGuidance(),
    operationalAssessment: {
      suitableUses: normalizedStringList(portrait.operationalAssessment?.suitableUses),
      unsuitableUses: normalizedStringList(portrait.operationalAssessment?.unsuitableUses),
    },
    timelineUnits,
    selection: normalizeSelection(portrait.selection, timelineUnits),
  };
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const portrait of Object.values(readJsonRecordFile<VideoPortrait>(STORE_PATH))) {
    portraits.set(portrait.id, clone(normalizeStoredPortrait(portrait)));
  }
}

function persist() {
  writeJsonRecordFile(
    STORE_PATH,
    Object.fromEntries([...portraits.entries()].map(([id, portrait]) => [id, clone(portrait)])),
  );
}

function normalize(input: CreateVideoPortraitInput, version: number): VideoPortrait {
  const timestamp = nowIso();
  const timelineUnits = normalizeTimelineUnits(structuredClone(input.timelineUnits));
  const portrait: VideoPortrait = {
    ...structuredClone(input),
    guidance: structuredClone(input.guidance ?? emptyGuidance()),
    operationalAssessment: {
      suitableUses: normalizedStringList(input.operationalAssessment?.suitableUses),
      unsuitableUses: normalizedStringList(input.operationalAssessment?.unsuitableUses),
    },
    timelineUnits,
    selection: normalizeSelection(input.selection, timelineUnits),
    id: makeId(),
    version,
    sourceAssetIds: unique(input.sourceAssetIds),
    analysisBundleIds: unique(input.analysisBundleIds),
    evidenceIds: unique(input.evidenceIds),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  assertValidVideoPortrait(portrait);
  return portrait;
}

export function createVideoPortrait(input: CreateVideoPortraitInput) {
  ensureLoaded();
  if (input.status !== "draft" && input.status !== "needs_review" && input.status !== "needs_confirmation") {
    throw new Error("Video portrait initial status must require confirmation");
  }
  const currentVersion = Math.max(
    0,
    ...[...portraits.values()].filter((item) => item.jobId === input.jobId).map((item) => item.version),
  );
  const portrait = normalize(input, currentVersion + 1);
  portraits.set(portrait.id, portrait);
  persist();
  attachVideoOpsJobRecords(input.jobId, { portraitIds: [portrait.id], status: "portrait_ready" });
  return clone(portrait);
}

export function getVideoPortrait(id: string) {
  ensureLoaded();
  const portrait = portraits.get(id);
  return portrait ? clone(portrait) : null;
}

export function listVideoPortraits(filter: { jobId?: string; sourceAssetId?: string } = {}) {
  ensureLoaded();
  return [...portraits.values()]
    .filter((portrait) => !filter.jobId || portrait.jobId === filter.jobId)
    .filter((portrait) => !filter.sourceAssetId || portrait.sourceAssetIds.includes(filter.sourceAssetId))
    .sort((left, right) => right.version - left.version || right.updatedAt.localeCompare(left.updatedAt))
    .map(clone);
}

export function getLatestVideoPortraitForJob(jobId: string, status?: VideoPortrait["status"]) {
  return listVideoPortraits({ jobId }).find((portrait) => !status || portrait.status === status) ?? null;
}

export function updateVideoPortrait(id: string, update: UpdateVideoPortraitInput) {
  ensureLoaded();
  const existing = portraits.get(id);
  if (!existing) return null;
  if (existing.status === "confirmed") {
    throw new Error("Confirmed portrait content cannot be mutated");
  }
  if (existing.status === "stale") {
    throw new Error("Stale portrait content cannot be mutated");
  }
  if ("status" in update) {
    throw new Error("Video portrait status requires a lifecycle operation");
  }
  const updated = normalizeStoredPortrait({
    ...existing,
    ...structuredClone(update),
    id: existing.id,
    jobId: existing.jobId,
    version: existing.version,
    sourceAssetIds: existing.sourceAssetIds,
    analysisBundleIds: existing.analysisBundleIds,
    evidenceIds: existing.evidenceIds,
    entityProfileIds: existing.entityProfileIds,
    createdAt: existing.createdAt,
    updatedAt: nowIso(),
  });
  assertValidVideoPortrait(updated);
  portraits.set(id, updated);
  persist();
  return clone(updated);
}

export function confirmVideoPortrait(id: string, confirmedBy?: string) {
  ensureLoaded();
  const existing = portraits.get(id);
  if (!existing) return null;
  if (existing.status === "needs_review") throw new Error("Portrait requires semantic evidence before confirmation");
  if (existing.status === "stale") throw new Error("Stale portrait cannot be confirmed");
  const timestamp = nowIso();
  const confirmed: VideoPortrait = {
    ...existing,
    status: "confirmed",
    confirmedBy: confirmedBy?.trim() || undefined,
    confirmedAt: timestamp,
    updatedAt: timestamp,
  };
  portraits.set(id, confirmed);
  persist();
  updateVideoOpsJob(existing.jobId, { status: "portrait_confirmed" });
  recordVideoAuditEventSafe({ action: "portrait.confirmed", status: "user_action", jobId: existing.jobId, metadata: { portraitId: id, version: existing.version } });
  return clone(confirmed);
}

export function markVideoPortraitStale(id: string, reason: string) {
  ensureLoaded();
  const existing = portraits.get(id);
  if (!existing) return null;
  const stale: VideoPortrait = {
    ...existing,
    status: "stale",
    staleReason: reason.trim() || "upstream_changed",
    updatedAt: nowIso(),
  };
  portraits.set(id, stale);
  persist();
  return clone(stale);
}

export function __resetVideoPortraitStoreForTests() {
  portraits.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
