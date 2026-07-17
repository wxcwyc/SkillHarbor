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

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const portrait of Object.values(readJsonRecordFile<VideoPortrait>(STORE_PATH))) {
    portraits.set(portrait.id, clone(portrait));
  }
}

function persist() {
  writeJsonRecordFile(
    STORE_PATH,
    Object.fromEntries([...portraits.entries()].map(([id, portrait]) => [id, clone(portrait)])),
  );
}

function validate(input: CreateVideoPortraitInput | VideoPortrait) {
  if (!input.jobId.trim() || input.sourceAssetIds.length === 0 || input.analysisBundleIds.length === 0) {
    throw new Error("Video portrait requires job, source asset, and analysis provenance");
  }
  const sourceAssets = new Set(input.sourceAssetIds);
  const unitIds = new Set<string>();
  for (const unit of input.timelineUnits) {
    if (!sourceAssets.has(unit.sourceAssetId)) {
      throw new Error("Timeline unit source asset is outside portrait sources");
    }
    if (unit.startMs < 0 || unit.endMs <= unit.startMs) {
      throw new Error("Timeline unit has invalid time bounds");
    }
    if (unitIds.has(unit.id)) {
      throw new Error("Timeline unit IDs must be unique");
    }
    unitIds.add(unit.id);
  }
  for (const opportunity of input.clipOpportunities) {
    if (opportunity.timelineUnitIds.some((id) => !unitIds.has(id))) {
      throw new Error("Clip opportunity references an unknown timeline unit");
    }
  }
  for (const score of [
    input.contentIdentity.confidence,
    input.quality.score,
    input.quality.completeness,
    input.quality.timedEvidenceCoverage,
    ...input.valueMap.map((item) => item.score),
    ...input.clipOpportunities.map((item) => item.score),
  ]) {
    if (!Number.isFinite(score) || score < 0 || score > 1) {
      throw new Error("Video portrait scores must be between 0 and 1");
    }
  }
}

function normalize(input: CreateVideoPortraitInput, version: number): VideoPortrait {
  const timestamp = nowIso();
  const portrait: VideoPortrait = {
    ...structuredClone(input),
    id: makeId(),
    version,
    sourceAssetIds: unique(input.sourceAssetIds),
    analysisBundleIds: unique(input.analysisBundleIds),
    evidenceIds: unique(input.evidenceIds),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  validate(portrait);
  return portrait;
}

export function createVideoPortrait(input: CreateVideoPortraitInput) {
  ensureLoaded();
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
  const updated: VideoPortrait = {
    ...existing,
    ...structuredClone(update),
    id: existing.id,
    jobId: existing.jobId,
    version: existing.version,
    sourceAssetIds: existing.sourceAssetIds,
    analysisBundleIds: existing.analysisBundleIds,
    evidenceIds: existing.evidenceIds,
    entityProfileId: existing.entityProfileId,
    createdAt: existing.createdAt,
    updatedAt: nowIso(),
  };
  validate(updated);
  portraits.set(id, updated);
  persist();
  return clone(updated);
}

export function confirmVideoPortrait(id: string, confirmedBy?: string) {
  ensureLoaded();
  const existing = portraits.get(id);
  if (!existing) return null;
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
