import { createHash } from "node:crypto";
import { existsSync } from "node:fs";

import {
  readJsonRecordFile,
  mutateJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
} from "../persistence";
import type {
  MaterializationJob,
  MaterializedSegment,
  MaterializedSegmentIdentity,
} from "./types";
import { computeSliceSetRevision, type RevisionSlice } from "./revision";

const SEGMENTS_PATH = videoOpsStorePath("materialized-segments.json");
const JOBS_PATH = videoOpsStorePath("materialization-jobs.json");
const segments = new Map<string, MaterializedSegment>();
const jobs = new Map<string, MaterializationJob>();
let writeQueue: Promise<void> = Promise.resolve();

function clone<T>(value: T): T {
  return structuredClone(value);
}

function refreshSegments() {
  segments.clear();
  for (const segment of Object.values(readJsonRecordFile<MaterializedSegment>(SEGMENTS_PATH))) {
    segments.set(segment.id, segment);
  }
}

function refreshJobs() {
  jobs.clear();
  for (const job of Object.values(readJsonRecordFile<MaterializationJob>(JOBS_PATH))) {
    jobs.set(job.id, job);
  }
}

function mutateSegments<T>(operation: () => T) {
  return mutateJsonRecordFile<MaterializedSegment, T>(SEGMENTS_PATH, (records) => {
    segments.clear();
    for (const segment of Object.values(records)) segments.set(segment.id, segment);
    const result = operation();
    return { records: Object.fromEntries(segments), result };
  });
}

function mutateJobs<T>(operation: () => T) {
  return mutateJsonRecordFile<MaterializationJob, T>(JOBS_PATH, (records) => {
    jobs.clear();
    for (const job of Object.values(records)) jobs.set(job.id, job);
    const result = operation();
    return { records: Object.fromEntries(jobs), result };
  });
}

function serializeWrite<T>(operation: () => T | Promise<T>) {
  const result = writeQueue.then(operation, operation);
  writeQueue = result.then(() => undefined, () => undefined);
  return result;
}

export function computeMaterializedSegmentFingerprint(
  identity: MaterializedSegmentIdentity,
) {
  const canonicalIdentity = [
    identity.sourceAssetId,
    identity.sourceRevision,
    identity.sourceStartMs,
    identity.sourceEndMs,
    identity.quality,
    identity.normalizationProfile,
    identity.resolverVersion,
  ];
  return createHash("sha256").update(JSON.stringify(canonicalIdentity)).digest("hex");
}

export function getOrCreateMaterializedSegment(identity: MaterializedSegmentIdentity) {
  return serializeWrite(() => mutateSegments(() => {
    const fingerprint = computeMaterializedSegmentFingerprint(identity);
    const existing = [...segments.values()].find((segment) => (
      segment.fingerprint === fingerprint
      && segment.status !== "failed"
      && segment.status !== "cancelled"
    ));
    if (existing) {
      const readyFileMissing = existing.status === "ready"
        && (!existing.storagePath || !existsSync(existing.storagePath));
      if (!readyFileMissing) return clone(existing);

      const timestamp = new Date().toISOString();
      segments.set(existing.id, {
        ...existing,
        status: "failed",
        errorCode: "media_missing",
        retryable: true,
        finishedAt: timestamp,
        updatedAt: timestamp,
      });
    }

    const timestamp = new Date().toISOString();
    const segment: MaterializedSegment = {
      id: `materialized_segment_${Math.random().toString(36).slice(2, 10)}`,
      ...identity,
      fingerprint,
      status: "queued",
      attempt: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    segments.set(segment.id, segment);
    return clone(segment);
  }));
}

export function updateMaterializedSegment(
  id: string,
  update: Partial<Omit<
    MaterializedSegment,
    keyof MaterializedSegmentIdentity | "id" | "fingerprint" | "createdAt"
  >>,
) {
  return serializeWrite(() => mutateSegments(() => {
    const current = segments.get(id);
    if (!current) return null;
    const next: MaterializedSegment = {
      ...current,
      ...clone(update),
      id,
      fingerprint: current.fingerprint,
      createdAt: current.createdAt,
      updatedAt: new Date().toISOString(),
    };
    segments.set(id, next);
    return clone(next);
  }));
}

export function findReadyMaterializedSegmentByFingerprint(fingerprint: string) {
  return serializeWrite(() => mutateSegments(() => {
    const segment = [...segments.values()].find((candidate) => (
      candidate.fingerprint === fingerprint && candidate.status === "ready"
    ));
    if (!segment?.storagePath || !existsSync(segment.storagePath)) return null;

    const accessed = {
      ...segment,
      lastAccessedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    segments.set(accessed.id, accessed);
    return clone(accessed);
  }));
}

export async function listMaterializedSegments() {
  await writeQueue;
  refreshSegments();
  return [...segments.values()].map(clone);
}

export async function getMaterializedSegment(id: string) {
  await writeQueue;
  refreshSegments();
  const segment = segments.get(id);
  return segment ? clone(segment) : null;
}

type CreateMaterializationJobInput = {
  videoOpsJobId: string;
  portraitId: string;
  expectedSliceSetRevision: string;
  slices: Array<RevisionSlice & { materializedSegmentId?: string }>;
};

export function createMaterializationJob(input: CreateMaterializationJobInput) {
  return serializeWrite(() => mutateJobs(() => {
    const sliceSetRevision = computeSliceSetRevision(input.slices);
    if (sliceSetRevision !== input.expectedSliceSetRevision) {
      throw new Error("slice_revision_conflict");
    }
    const timestamp = new Date().toISOString();
    const job: MaterializationJob = {
      id: `materialization_job_${Math.random().toString(36).slice(2, 10)}`,
      videoOpsJobId: input.videoOpsJobId,
      portraitId: input.portraitId,
      sliceSetRevision,
      slices: input.slices.map((slice) => ({
        portraitSliceId: slice.id,
        sourceAssetId: slice.sourceAssetId,
        sourceStartMs: slice.startMs,
        sourceEndMs: slice.endMs,
        enabled: slice.enabled,
        materializedSegmentId: slice.materializedSegmentId,
      })),
      status: "queued",
      attempt: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    jobs.set(job.id, job);
    return clone(job);
  }));
}

export async function findMaterializationJob(filter: {
  id?: string;
  portraitId?: string;
  sliceSetRevision?: string;
}) {
  await writeQueue;
  refreshJobs();
  const match = [...jobs.values()]
    .filter((job) => !filter.id || job.id === filter.id)
    .filter((job) => !filter.portraitId || job.portraitId === filter.portraitId)
    .filter((job) => !filter.sliceSetRevision || job.sliceSetRevision === filter.sliceSetRevision)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
  return match ? clone(match) : null;
}

export async function listMaterializationJobs(filter: {
  status?: MaterializationJob["status"];
} = {}) {
  await writeQueue;
  refreshJobs();
  return [...jobs.values()]
    .filter((job) => !filter.status || job.status === filter.status)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    .map(clone);
}

export function updateMaterializationJob(
  id: string,
  update: Partial<Pick<MaterializationJob, "status" | "attempt">>,
) {
  return serializeWrite(() => mutateJobs(() => {
    const current = jobs.get(id);
    if (!current) return null;
    const next: MaterializationJob = {
      ...current,
      ...clone(update),
      updatedAt: new Date().toISOString(),
    };
    jobs.set(id, next);
    return clone(next);
  }));
}

export function __clearMaterializationStoreMemoryForTests() {
  segments.clear();
  jobs.clear();
}

export async function __resetMaterializationStoreForTests() {
  await writeQueue;
  segments.clear();
  jobs.clear();
  removeJsonRecordFile(SEGMENTS_PATH);
  removeJsonRecordFile(JOBS_PATH);
}
