import { existsSync } from "node:fs";

import { readJsonRecordFile, removeJsonRecordFile, videoOpsStorePath, writeJsonRecordFile } from "../persistence";
import type { RenderArtifact, RenderJob } from "./types";

const JOBS_PATH = videoOpsStorePath("render-jobs.json");
const ARTIFACTS_PATH = videoOpsStorePath("render-artifacts.json");
const jobs = new Map<string, RenderJob>();
const artifacts = new Map<string, RenderArtifact>();
let loaded = false;

function clone<T>(value: T): T { return structuredClone(value); }

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  let recovered = false;
  for (const item of Object.values(readJsonRecordFile<RenderJob>(JOBS_PATH))) {
    const normalized = { ...item, artifactIds: item.artifactIds ?? (item.artifactId ? [item.artifactId] : undefined) };
    const job = item.status === "queued" || item.status === "running"
      ? { ...normalized, status: "failed" as const, stage: "failed" as const, retryable: true, error: "process_interrupted", updatedAt: new Date().toISOString() }
      : normalized;
    if (job !== item) recovered = true;
    jobs.set(job.id, clone(job));
  }
  for (const item of Object.values(readJsonRecordFile<RenderArtifact>(ARTIFACTS_PATH))) {
    artifacts.set(item.id, clone({ ...item, kind: item.kind ?? "video" }));
  }
  if (recovered) persist();
}

function persist() {
  writeJsonRecordFile(JOBS_PATH, Object.fromEntries(jobs));
  writeJsonRecordFile(ARTIFACTS_PATH, Object.fromEntries(artifacts));
}

export function createRenderJob(input: Omit<RenderJob, "id" | "createdAt" | "updatedAt">) {
  ensureLoaded();
  const timestamp = new Date().toISOString();
  const job: RenderJob = { id: `video_render_${Math.random().toString(36).slice(2, 10)}`, ...input, createdAt: timestamp, updatedAt: timestamp };
  jobs.set(job.id, job);
  persist();
  return clone(job);
}

export function updateRenderJob(id: string, update: Partial<Omit<RenderJob, "id" | "createdAt">>) {
  ensureLoaded();
  const current = jobs.get(id);
  if (!current) return null;
  const next = { ...current, ...clone(update), id, createdAt: current.createdAt, updatedAt: new Date().toISOString() };
  jobs.set(id, next);
  persist();
  return clone(next);
}

export function getRenderJob(id: string) {
  ensureLoaded();
  const job = jobs.get(id);
  return job ? clone(job) : null;
}

export function listRenderJobs(filter: { jobId?: string; outputPlanId?: string } = {}) {
  ensureLoaded();
  return [...jobs.values()]
    .filter((job) => !filter.jobId || job.jobId === filter.jobId)
    .filter((job) => !filter.outputPlanId || job.outputPlanId === filter.outputPlanId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(clone);
}

export function findRenderJobByFingerprint(fingerprint: string) {
  ensureLoaded();
  const job = [...jobs.values()].find((item) => item.fingerprint === fingerprint && item.status !== "failed" && item.status !== "cancelled");
  if (job?.status === "completed") {
    const artifactIds = job.artifactIds ?? (job.artifactId ? [job.artifactId] : []);
    const hasMissingArtifact = !artifactIds.length || artifactIds.some((id) => {
      const artifact = artifacts.get(id);
      return !artifact || !existsSync(artifact.storagePath);
    });
    if (hasMissingArtifact) {
      jobs.set(job.id, { ...job, status: "failed", stage: "failed", retryable: true, error: "media_missing", updatedAt: new Date().toISOString() });
      persist();
      return null;
    }
  }
  return job ? clone(job) : null;
}

export function createRenderArtifact(input: Omit<RenderArtifact, "id" | "createdAt">) {
  ensureLoaded();
  const artifact: RenderArtifact = { id: `video_artifact_${Math.random().toString(36).slice(2, 10)}`, ...input, createdAt: new Date().toISOString() };
  artifacts.set(artifact.id, artifact);
  persist();
  return clone(artifact);
}

export function getRenderArtifact(id: string) {
  ensureLoaded();
  const artifact = artifacts.get(id);
  return artifact ? clone(artifact) : null;
}

export function __resetRenderStoreForTests() {
  jobs.clear(); artifacts.clear(); loaded = true;
  removeJsonRecordFile(JOBS_PATH); removeJsonRecordFile(ARTIFACTS_PATH);
}

export function __clearRenderStoreMemoryForTests() {
  jobs.clear(); artifacts.clear(); loaded = false;
}
