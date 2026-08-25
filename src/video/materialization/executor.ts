import { existsSync } from "node:fs";

import type { OnlineMediaResolverRegistry } from "./registry";
import {
  safeMaterializationDiagnostic,
  type MaterializationLogEvent,
  type MaterializationStage,
} from "./logging";
import {
  findMaterializationJob,
  getMaterializedSegment,
  updateMaterializationJob,
  updateMaterializedSegment,
} from "./store";
import type {
  MaterializationErrorCode,
  MaterializedSegment,
  OnlineMediaSourceAsset,
  ResolvedMedia,
} from "./types";

type FetchedSegment = {
  inputPath: string;
  inputStartMs: number;
  inputEndMs: number;
};

export type ExecutorDependencies = {
  registry: OnlineMediaResolverRegistry;
  getAsset(id: string): OnlineMediaSourceAsset | null;
  fetchSegment(input: {
    media: ResolvedMedia;
    segment: MaterializedSegment;
  }): Promise<FetchedSegment>;
  normalizeSegment(input: {
    fetched: FetchedSegment;
    segment: MaterializedSegment;
  }): Promise<string>;
  validateSegment(input: {
    storagePath: string;
    segment: MaterializedSegment;
  }): Promise<{ durationMs: number; sizeBytes: number }>;
  onEvent?(event: MaterializationLogEvent): void;
};

export class MaterializationExecutionError extends Error {
  constructor(
    public readonly code: MaterializationErrorCode,
    public readonly retryable: boolean,
    options?: ErrorOptions,
  ) {
    super(code, options);
  }
}

function defaultErrorForStage(stage: MaterializedSegment["status"]): MaterializationErrorCode {
  if (stage === "resolving") return "resolver_failed";
  if (stage === "fetching") return "section_fetch_failed";
  if (stage === "normalizing") return "normalize_failed";
  return "content_alignment_failed";
}

function classifiedErrorCode(cause: unknown): MaterializationErrorCode | null {
  if (!cause || typeof cause !== "object" || !("code" in cause)) return null;
  return cause.code === "youtube_auth_required" ? cause.code : null;
}

function emit(dependencies: ExecutorDependencies, event: MaterializationLogEvent) {
  dependencies.onEvent?.(event);
}

async function runSegment(jobId: string, segmentId: string, dependencies: ExecutorDependencies) {
  const startedAt = Date.now();
  let segment = await getMaterializedSegment(segmentId);
  if (!segment) throw new MaterializationExecutionError("media_unavailable", false);
  if (segment.status === "ready" && segment.storagePath && existsSync(segment.storagePath)) return;

  let stage: MaterializationStage = "resolving";
  try {
    segment = await updateMaterializedSegment(segment.id, {
      status: stage,
      attempt: segment.attempt + 1,
      startedAt: new Date().toISOString(),
      heartbeatAt: new Date().toISOString(),
      errorCode: undefined,
      retryable: undefined,
    });
    if (!segment) throw new MaterializationExecutionError("media_unavailable", false);
    emit(dependencies, { type: "segment_stage", jobId, segmentId, stage, attempt: segment.attempt, elapsedMs: Date.now() - startedAt });
    const asset = dependencies.getAsset(segment.sourceAssetId);
    if (!asset) throw new MaterializationExecutionError("media_unavailable", false);
    const resolver = dependencies.registry.getResolver(asset.source);
    if (!resolver) throw new MaterializationExecutionError("resolver_failed", false);
    const media = await resolver.resolve(asset);

    stage = "fetching";
    segment = await updateMaterializedSegment(segment.id, { status: stage });
    if (!segment) throw new MaterializationExecutionError("media_unavailable", false);
    emit(dependencies, { type: "segment_stage", jobId, segmentId, stage, elapsedMs: Date.now() - startedAt });
    const fetched = await dependencies.fetchSegment({ media, segment });

    stage = "normalizing";
    await updateMaterializedSegment(segment.id, { status: stage });
    emit(dependencies, { type: "segment_stage", jobId, segmentId, stage, elapsedMs: Date.now() - startedAt });
    const storagePath = await dependencies.normalizeSegment({ fetched, segment });
    if (!existsSync(storagePath)) throw new MaterializationExecutionError("normalize_failed", true);

    stage = "validating";
    await updateMaterializedSegment(segment.id, { status: stage });
    emit(dependencies, { type: "segment_stage", jobId, segmentId, stage, elapsedMs: Date.now() - startedAt });
    const validation = await dependencies.validateSegment({ storagePath, segment });
    await updateMaterializedSegment(segment.id, {
      status: "ready",
      storagePath,
      durationMs: validation.durationMs,
      sizeBytes: validation.sizeBytes,
      finishedAt: new Date().toISOString(),
      lastAccessedAt: new Date().toISOString(),
    });
    emit(dependencies, {
      type: "segment_ready",
      jobId,
      segmentId,
      durationMs: validation.durationMs,
      sizeBytes: validation.sizeBytes,
      elapsedMs: Date.now() - startedAt,
    });
  } catch (cause) {
    const error = cause instanceof MaterializationExecutionError
      ? cause
      : new MaterializationExecutionError(
        classifiedErrorCode(cause) ?? defaultErrorForStage(stage),
        true,
        { cause },
      );
    if (segment) {
      await updateMaterializedSegment(segment.id, {
        status: "failed",
        errorCode: error.code,
        retryable: error.retryable,
        finishedAt: new Date().toISOString(),
      });
    }
    emit(dependencies, {
      type: "segment_failed",
      jobId,
      segmentId,
      stage,
      code: error.code,
      retryable: error.retryable,
      elapsedMs: Date.now() - startedAt,
      diagnostic: safeMaterializationDiagnostic(cause),
    });
    throw error;
  }
}

export async function runMaterializationJob(
  jobId: string,
  dependencies: ExecutorDependencies,
) {
  const startedAt = Date.now();
  const job = await findMaterializationJob({ id: jobId });
  if (!job) throw new Error("materialization_job_not_found");
  await updateMaterializationJob(job.id, {
    status: "running",
    attempt: job.attempt + 1,
  });

  const segmentIds = [...new Set(job.slices
    .filter((slice) => slice.enabled)
    .map((slice) => slice.materializedSegmentId)
    .filter((id): id is string => Boolean(id)))];
  emit(dependencies, {
    type: "job_started",
    jobId: job.id,
    segmentCount: segmentIds.length,
    attempt: job.attempt + 1,
  });
  try {
    for (const segmentId of segmentIds) await runSegment(job.id, segmentId, dependencies);
    const completed = (await updateMaterializationJob(job.id, { status: "ready" }))!;
    emit(dependencies, { type: "job_ready", jobId: job.id, elapsedMs: Date.now() - startedAt });
    return completed;
  } catch (error) {
    await updateMaterializationJob(job.id, { status: "failed" });
    emit(dependencies, {
      type: "job_failed",
      jobId: job.id,
      code: error && typeof error === "object" && "code" in error ? String(error.code) : "materialization_failed",
      retryable: error instanceof MaterializationExecutionError ? error.retryable : undefined,
      elapsedMs: Date.now() - startedAt,
      diagnostic: safeMaterializationDiagnostic(error),
    });
    throw error;
  }
}
