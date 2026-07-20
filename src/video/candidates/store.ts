import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";
import type { CampaignCandidate, SaveCampaignCandidateInput } from "./types";
import { recordVideoAuditEventSafe } from "../audit/store";

const STORE_PATH = videoOpsStorePath("campaign-candidates.json");
const candidates = new Map<string, CampaignCandidate>();
let loaded = false;

function clone(candidate: CampaignCandidate) {
  return structuredClone(candidate);
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const candidate of Object.values(readJsonRecordFile<CampaignCandidate>(STORE_PATH))) {
    candidates.set(candidate.id, clone(candidate));
  }
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries([...candidates.entries()].map(([id, candidate]) => [id, clone(candidate)])));
}

export function replaceCampaignCandidates(briefId: string, inputs: SaveCampaignCandidateInput[]) {
  ensureLoaded();
  for (const [id, candidate] of candidates) {
    if (candidate.creativeBriefId === briefId) candidates.delete(id);
  }
  const createdAt = new Date().toISOString();
  const stored = inputs.map((input, index): CampaignCandidate => ({
    ...structuredClone(input),
    id: `campaign_candidate_${briefId}_${index + 1}`,
    status: "active",
    createdAt,
  }));
  for (const candidate of stored) candidates.set(candidate.id, candidate);
  persist();
  if (stored[0]) recordVideoAuditEventSafe({ action: "candidates.generated", status: "succeeded", jobId: stored[0].jobId, metadata: { briefId, count: stored.length, evidenceCount: stored.reduce((sum, item) => sum + item.evidenceIds.length, 0) } });
  return stored.map(clone);
}

export function markCampaignCandidatesStale(briefId: string, reason: string) {
  ensureLoaded();
  let changed = false;
  for (const [id, candidate] of candidates) {
    if (candidate.creativeBriefId !== briefId || candidate.status === "stale") continue;
    candidates.set(id, { ...candidate, status: "stale", staleReason: reason.trim() || "upstream_changed" });
    changed = true;
  }
  if (changed) persist();
  return listCampaignCandidates({ creativeBriefId: briefId });
}

export function listCampaignCandidates(filter: { jobId?: string; creativeBriefId?: string } = {}) {
  ensureLoaded();
  return [...candidates.values()]
    .filter((candidate) => !filter.jobId || candidate.jobId === filter.jobId)
    .filter((candidate) => !filter.creativeBriefId || candidate.creativeBriefId === filter.creativeBriefId)
    .sort((left, right) => right.objectiveScore - left.objectiveScore)
    .map(clone);
}

export function __resetCampaignCandidateStoreForTests() {
  candidates.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
