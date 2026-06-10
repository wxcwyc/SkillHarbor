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

function clonePlan(plan: VideoEditPlan): VideoEditPlan {
  return {
    ...plan,
    clips: plan.clips.map((clip) => ({ ...clip })),
    storyline: [...plan.storyline],
    captionPlan: [...plan.captionPlan],
    ctaPlan: [...plan.ctaPlan],
    riskNotes: [...plan.riskNotes],
    platformVariants: plan.platformVariants.map((variant) => ({ ...variant })),
  };
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  const records = readJsonRecordFile<VideoEditPlan>(STORE_PATH);
  for (const plan of Object.values(records)) {
    plans.set(plan.id, plan);
  }
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries(plans.entries()));
}

export function saveVideoEditPlan(plan: VideoEditPlan, options: { jobId?: string } = {}) {
  ensureLoaded();
  plans.set(plan.id, clonePlan(plan));
  persist();
  if (options.jobId) {
    attachVideoOpsJobRecords(options.jobId, { planIds: [plan.id], status: "planned" });
  }
  return clonePlan(plan);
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
