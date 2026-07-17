import type { VideoEditPlan } from "./types";
import { attachVideoOpsJobRecords } from "./job-store";
import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "./persistence";

const plans = new Map<string, VideoEditPlan>();
const STORE_PATH = videoOpsStorePath("plans.json");
let loaded = false;

function normalizePlan(plan: VideoEditPlan): VideoEditPlan {
  if (plan.status) return plan;
  return {
    ...plan,
    status: plan.clips.length > 0 ? "ready" : "needs_review",
    needsReviewReason: plan.clips.length > 0 ? undefined : "no_timed_candidates",
  };
}

function clonePlan(plan: VideoEditPlan): VideoEditPlan {
  const normalized = normalizePlan(plan);
  return {
    ...normalized,
    clips: normalized.clips.map((clip) => ({ ...clip })),
    storyline: [...normalized.storyline],
    captionPlan: [...normalized.captionPlan],
    ctaPlan: [...normalized.ctaPlan],
    riskNotes: [...normalized.riskNotes],
    platformVariants: normalized.platformVariants.map((variant) => ({ ...variant })),
  };
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  const records = readJsonRecordFile<VideoEditPlan>(STORE_PATH);
  for (const plan of Object.values(records)) {
    plans.set(plan.id, normalizePlan(plan));
  }
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries(plans.entries()));
}

export function saveVideoEditPlan(plan: VideoEditPlan, options: { jobId?: string } = {}) {
  ensureLoaded();
  const normalized = clonePlan(plan);
  plans.set(plan.id, normalized);
  persist();
  if (options.jobId) {
    attachVideoOpsJobRecords(options.jobId, {
      planIds: [plan.id],
      status: normalized.status === "ready" ? "planned" : "analyzed",
    });
  }
  return clonePlan(normalized);
}

export function getStoredVideoEditPlan(id: string) {
  ensureLoaded();
  const plan = plans.get(id);
  return plan ? clonePlan(plan) : null;
}

export function listStoredVideoEditPlans(filter: { assetId?: string } = {}) {
  ensureLoaded();
  return [...plans.values()]
    .filter((plan) => !filter.assetId || plan.assetId === filter.assetId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(clonePlan);
}

export function __clearVideoEditPlanMemoryForTests() {
  plans.clear();
  loaded = false;
}

export function __resetVideoEditPlanStoreForTests() {
  plans.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
