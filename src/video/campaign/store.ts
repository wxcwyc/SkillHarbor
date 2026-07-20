import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";
import type { CampaignPlan, CreateCampaignPlanInput } from "./types";
import { recordVideoAuditEventSafe } from "../audit/store";

const STORE_PATH = videoOpsStorePath("campaign-plans.json");
const campaigns = new Map<string, CampaignPlan>();
let loaded = false;

function clone(campaign: CampaignPlan) {
  return structuredClone(campaign);
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const campaign of Object.values(readJsonRecordFile<CampaignPlan>(STORE_PATH))) {
    campaigns.set(campaign.id, clone(campaign));
  }
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries([...campaigns.entries()].map(([id, campaign]) => [id, clone(campaign)])));
}

export function createCampaignPlan(input: CreateCampaignPlanInput) {
  ensureLoaded();
  const timestamp = new Date().toISOString();
  const version = Math.max(0, ...[...campaigns.values()].filter((campaign) => campaign.jobId === input.jobId).map((campaign) => campaign.version)) + 1;
  const id = `campaign_plan_${Math.random().toString(36).slice(2, 10)}`;
  const campaign: CampaignPlan = {
    ...structuredClone(input),
    id,
    version,
    outputs: input.outputs.map((output, index) => ({ ...structuredClone(output), id: `${id}_output_${index + 1}` })),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  campaigns.set(campaign.id, campaign);
  persist();
  recordVideoAuditEventSafe({ action: "campaign.created", status: campaign.degradedReasons.length ? "degraded" : "succeeded", jobId: campaign.jobId, metadata: { campaignId: campaign.id, version: campaign.version, outputCount: campaign.outputs.length, generationMode: campaign.generation.mode } });
  return clone(campaign);
}

export function getCampaignPlan(id: string) {
  ensureLoaded();
  const campaign = campaigns.get(id);
  return campaign ? clone(campaign) : null;
}

export function listCampaignPlans(filter: { jobId?: string; creativeBriefId?: string } = {}) {
  ensureLoaded();
  return [...campaigns.values()]
    .filter((campaign) => !filter.jobId || campaign.jobId === filter.jobId)
    .filter((campaign) => !filter.creativeBriefId || campaign.creativeBriefId === filter.creativeBriefId)
    .sort((left, right) => right.version - left.version || right.createdAt.localeCompare(left.createdAt))
    .map(clone);
}

export function markCampaignPlanStale(id: string, reason: string) {
  ensureLoaded();
  const existing = campaigns.get(id);
  if (!existing) return null;
  const stale: CampaignPlan = {
    ...existing,
    status: "stale",
    staleReason: reason.trim() || "upstream_changed",
    updatedAt: new Date().toISOString(),
  };
  campaigns.set(id, stale);
  persist();
  return clone(stale);
}

export function __resetCampaignPlanStoreForTests() {
  campaigns.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
