import type { VideoContentType, VideoObjective, VideoOpsJob, VideoOpsJobStatus, VideoSource } from "./types";
import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "./persistence";

const jobs = new Map<string, VideoOpsJob>();
const STORE_PATH = videoOpsStorePath("jobs.json");
let loaded = false;

type CreateVideoOpsJobInput = {
  sourceAssetIds: string[];
  objective?: VideoObjective;
  targetPlatform?: VideoSource;
  contentType?: VideoContentType;
  status?: VideoOpsJobStatus;
};

function nowIso() {
  return new Date().toISOString();
}

function makeId() {
  return `videoops_job_${Math.random().toString(36).slice(2, 10)}`;
}

function cloneJob(job: VideoOpsJob) {
  return {
    ...job,
    sourceAssetIds: [...job.sourceAssetIds],
    analysisBundleIds: [...job.analysisBundleIds],
    portraitIds: [...(job.portraitIds ?? [])],
    sliceIds: [...(job.sliceIds ?? [])],
    clipAssetIds: [...job.clipAssetIds],
    planIds: [...job.planIds],
    renderResultIds: [...job.renderResultIds],
  };
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  const records = readJsonRecordFile<VideoOpsJob>(STORE_PATH);
  let recovered = false;
  for (const job of Object.values(records)) {
    const stored = job.status === "analyzing" || job.status === "portraiting" || job.status === "rendering"
      ? { ...job, status: "failed" as const, lastError: "process_interrupted", updatedAt: nowIso() }
      : job;
    if (stored !== job) recovered = true;
    jobs.set(stored.id, stored);
  }
  if (recovered) persist();
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries(jobs.entries()));
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

export function createVideoOpsJob(input: CreateVideoOpsJobInput) {
  ensureLoaded();
  const timestamp = nowIso();
  const job: VideoOpsJob = {
    id: makeId(),
    sourceAssetIds: unique(input.sourceAssetIds),
    objective: input.objective,
    targetPlatform: input.targetPlatform,
    contentType: input.contentType,
    status: input.status ?? "pending",
    analysisBundleIds: [],
    portraitIds: [],
    sliceIds: [],
    clipAssetIds: [],
    planIds: [],
    renderResultIds: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  jobs.set(job.id, job);
  persist();
  return cloneJob(job);
}

export function getVideoOpsJob(id: string) {
  ensureLoaded();
  const job = jobs.get(id);
  return job ? cloneJob(job) : null;
}

export function findLatestVideoOpsJobForAsset(assetId: string) {
  ensureLoaded();
  const matches = [...jobs.values()]
    .filter((job) => job.sourceAssetIds.includes(assetId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return matches[0] ? cloneJob(matches[0]) : null;
}

export function listVideoOpsJobs(filter: { assetId?: string } = {}) {
  ensureLoaded();
  return [...jobs.values()]
    .filter((job) => !filter.assetId || job.sourceAssetIds.includes(filter.assetId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map(cloneJob);
}

export function updateVideoOpsJob(
  id: string,
  update: Partial<Omit<VideoOpsJob, "id" | "createdAt" | "updatedAt">>
) {
  ensureLoaded();
  const existing = jobs.get(id);
  if (!existing) return null;
  const updated: VideoOpsJob = {
    ...existing,
    ...update,
    id: existing.id,
    createdAt: existing.createdAt,
    updatedAt: nowIso(),
    sourceAssetIds: unique(update.sourceAssetIds ?? existing.sourceAssetIds),
    analysisBundleIds: unique(update.analysisBundleIds ?? existing.analysisBundleIds),
    portraitIds: unique(update.portraitIds ?? existing.portraitIds ?? []),
    sliceIds: unique(update.sliceIds ?? existing.sliceIds ?? []),
    clipAssetIds: unique(update.clipAssetIds ?? existing.clipAssetIds),
    planIds: unique(update.planIds ?? existing.planIds),
    renderResultIds: unique(update.renderResultIds ?? existing.renderResultIds),
  };
  jobs.set(id, updated);
  persist();
  return cloneJob(updated);
}

export function attachVideoOpsJobRecords(
  id: string,
  patch: { analysisBundleIds?: string[]; portraitIds?: string[]; sliceIds?: string[]; clipAssetIds?: string[]; planIds?: string[]; status?: VideoOpsJobStatus }
) {
  const job = getVideoOpsJob(id);
  if (!job) return null;
  return updateVideoOpsJob(id, {
    status: patch.status ?? job.status,
    analysisBundleIds: unique([...job.analysisBundleIds, ...(patch.analysisBundleIds ?? [])]),
    portraitIds: unique([...(job.portraitIds ?? []), ...(patch.portraitIds ?? [])]),
    sliceIds: unique([...(job.sliceIds ?? []), ...(patch.sliceIds ?? [])]),
    clipAssetIds: unique([...job.clipAssetIds, ...(patch.clipAssetIds ?? [])]),
    planIds: unique([...job.planIds, ...(patch.planIds ?? [])]),
  });
}

export function __resetVideoOpsJobStoreForTests() {
  jobs.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}

export function __clearVideoOpsJobMemoryForTests() {
  jobs.clear();
  loaded = false;
}
