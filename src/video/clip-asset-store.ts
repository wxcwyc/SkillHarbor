import type { ClipAsset, VideoEditClipRole, VideoEditPlan } from "./types";
import { getVideoAsset } from "./asset-store";
import { attachVideoOpsJobRecords } from "./job-store";
import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "./persistence";

const clipAssets = new Map<string, ClipAsset>();
const STORE_PATH = videoOpsStorePath("clip-assets.json");
let loaded = false;

function nowIso() {
  return new Date().toISOString();
}

function makeId(planId: string, clipId: string) {
  return `clip_asset_${planId.replace(/[^a-z0-9]/gi, "_")}_${clipId.replace(/[^a-z0-9]/gi, "_")}`;
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

function roleScores(role: VideoEditClipRole) {
  return {
    hookScore: role === "hook" ? 0.88 : role === "context" ? 0.35 : 0.52,
    proofScore: role === "proof" || role === "context" ? 0.78 : 0.42,
    payoffScore: role === "payoff" || role === "turning_point" ? 0.82 : 0.44,
    conversionScore: role === "cta" || role === "proof" ? 0.72 : 0.45,
  };
}

function cloneClipAsset(asset: ClipAsset): ClipAsset {
  return {
    ...asset,
    evidence: [...asset.evidence],
    usedInPlanIds: [...asset.usedInPlanIds],
    tags: asset.tags ? [...asset.tags] : undefined,
  };
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  const records = readJsonRecordFile<ClipAsset>(STORE_PATH);
  for (const asset of Object.values(records)) {
    clipAssets.set(asset.id, asset);
  }
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries(clipAssets.entries()));
}

export function createClipAssetsFromPlan(plan: VideoEditPlan, options: { jobId?: string } = {}) {
  ensureLoaded();
  const timestamp = nowIso();
  const sourceAsset = getVideoAsset(plan.assetId);
  const created = plan.clips
    .filter((clip) => clip.enabled && clip.endMs > clip.startMs)
    .map((clip) => {
      const id = makeId(plan.id, clip.id);
      const existing = clipAssets.get(id);
      const scores = roleScores(clip.role);
      const asset: ClipAsset = {
        id,
        sourceAssetId: clip.sourceAssetId,
        generatedFromJobId: options.jobId,
        sourcePlanId: plan.id,
        startMs: clip.startMs,
        endMs: clip.endMs,
        title: clip.title,
        role: clip.role,
        contentType: plan.contentType,
        objective: plan.objective,
        targetPlatform: plan.targetPlatform,
        domainKey: sourceAsset?.domainKey,
        domainLabel: sourceAsset?.domainLabel,
        reuseScope: sourceAsset?.reuseScope,
        tags: sourceAsset?.tags ? [...sourceAsset.tags] : undefined,
        reason: clip.reason,
        evidence: [clip.reason, ...plan.storyline].filter(Boolean),
        hookScore: clamp01(scores.hookScore),
        proofScore: clamp01(scores.proofScore),
        payoffScore: clamp01(scores.payoffScore),
        conversionScore: clamp01(scores.conversionScore),
        riskScore: plan.riskNotes.length > 0 ? 0.35 : 0.08,
        usedInPlanIds: [...new Set([...(existing?.usedInPlanIds ?? []), plan.id])],
        createdAt: existing?.createdAt ?? timestamp,
        updatedAt: timestamp,
      };
      clipAssets.set(id, asset);
      return cloneClipAsset(asset);
    });

  persist();
  if (options.jobId) {
    attachVideoOpsJobRecords(options.jobId, {
      clipAssetIds: created.map((asset) => asset.id),
      planIds: [plan.id],
      status: "planned",
    });
  }
  return created;
}

export function listClipAssets(filter: { assetId?: string; jobId?: string; domainKey?: string; contentType?: string } = {}) {
  ensureLoaded();
  return [...clipAssets.values()]
    .filter((asset) => !filter.assetId || asset.sourceAssetId === filter.assetId)
    .filter((asset) => !filter.jobId || asset.generatedFromJobId === filter.jobId)
    .filter((asset) => !filter.domainKey || asset.domainKey === filter.domainKey)
    .filter((asset) => !filter.contentType || asset.contentType === filter.contentType)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(cloneClipAsset);
}

export function __clearClipAssetMemoryForTests() {
  clipAssets.clear();
  loaded = false;
}

export function __resetClipAssetStoreForTests() {
  clipAssets.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
