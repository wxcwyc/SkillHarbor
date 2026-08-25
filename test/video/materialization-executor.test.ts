import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import {
  MaterializationExecutionError,
  runMaterializationJob,
} from "../../src/video/materialization/executor";
import { createOnlineMediaResolverRegistry } from "../../src/video/materialization/registry";
import { computeSliceSetRevision } from "../../src/video/materialization/revision";
import { prepareSliceMaterialization } from "../../src/video/materialization/service";
import {
  __resetMaterializationStoreForTests,
  findMaterializationJob,
  listMaterializedSegments,
} from "../../src/video/materialization/store";
import type { OnlineMediaResolver } from "../../src/video/materialization/types";

const slice = {
  id: "slice-1",
  sourceAssetId: "asset-1",
  startMs: 10_000,
  endMs: 20_000,
  enabled: true,
};

const resolver: OnlineMediaResolver = {
  source: "youtube",
  version: "youtube-v1",
  async resolve(asset) {
    return {
      source: "youtube",
      sourceUrl: asset.originalUrl,
      protocol: "progressive",
      durationMs: 60_000,
      videoStreams: [{ url: "https://media.example/video" }],
      audioStreams: [{ url: "https://media.example/audio" }],
    };
  },
};

beforeEach(async () => {
  await __resetMaterializationStoreForTests();
});

async function queuedJob() {
  const result = await prepareSliceMaterialization({
    videoOpsJobId: "videoops-1",
    portraitId: "portrait-1",
    expectedSliceSetRevision: computeSliceSetRevision([slice]),
    slices: [slice],
    assets: [{ id: "asset-1", inputType: "url", updatedAt: "source-v1" }],
    quality: "720p",
    normalizationProfile: "mp4-h264-aac-v1",
    resolverVersion: "youtube-v1",
  });
  if (result.status !== "required") throw new Error("expected job");
  return result.job;
}

describe("materialization executor", () => {
  it("selects online media resolvers by platform", () => {
    const registry = createOnlineMediaResolverRegistry([resolver]);

    expect(registry.getResolver("youtube")).toBe(resolver);
    expect(registry.getResolver("bilibili")).toBeNull();
  });

  it("moves a queued job and segment to ready", async () => {
    const job = await queuedJob();
    const directory = mkdtempSync(join(tmpdir(), "skillharbor-executor-"));
    const normalizedPath = join(directory, "segment.mp4");
    const stages: string[] = [];

    const completed = await runMaterializationJob(job.id, {
      registry: createOnlineMediaResolverRegistry([resolver]),
      getAsset: (id) => id === "asset-1" ? {
        id,
        source: "youtube",
        originalUrl: "https://youtube.com/watch?v=owned",
      } : null,
      fetchSegment: async ({ segment }) => {
        stages.push("fetch");
        return { inputPath: "/tmp/coarse.mp4", inputStartMs: 0, inputEndMs: segment.sourceEndMs - segment.sourceStartMs };
      },
      normalizeSegment: async () => {
        stages.push("normalize");
        writeFileSync(normalizedPath, "media");
        return normalizedPath;
      },
      validateSegment: async () => {
        stages.push("validate");
        return { durationMs: 10_000, sizeBytes: 5 };
      },
    });

    expect(completed.status).toBe("ready");
    expect(stages).toEqual(["fetch", "normalize", "validate"]);
    expect(await listMaterializedSegments()).toEqual([
      expect.objectContaining({
        status: "ready",
        attempt: 1,
        storagePath: normalizedPath,
        durationMs: 10_000,
        sizeBytes: 5,
      }),
    ]);
  });

  it("reports structured job and segment progress without source credentials", async () => {
    const job = await queuedJob();
    const directory = mkdtempSync(join(tmpdir(), "skillharbor-executor-events-"));
    const normalizedPath = join(directory, "segment.mp4");
    const events: unknown[] = [];

    await runMaterializationJob(job.id, {
      registry: createOnlineMediaResolverRegistry([resolver]),
      getAsset: () => ({
        id: "asset-1",
        source: "youtube",
        originalUrl: "https://youtube.com/watch?v=secret",
      }),
      fetchSegment: async () => ({ inputPath: "/tmp/coarse.mp4", inputStartMs: 0, inputEndMs: 10_000 }),
      normalizeSegment: async () => {
        writeFileSync(normalizedPath, "media");
        return normalizedPath;
      },
      validateSegment: async () => ({ durationMs: 10_000, sizeBytes: 5 }),
      onEvent: (event) => events.push(event),
    });

    expect(events).toEqual([
      expect.objectContaining({ type: "job_started", jobId: job.id, segmentCount: 1, attempt: 1 }),
      expect.objectContaining({ type: "segment_stage", jobId: job.id, stage: "resolving" }),
      expect.objectContaining({ type: "segment_stage", jobId: job.id, stage: "fetching" }),
      expect.objectContaining({ type: "segment_stage", jobId: job.id, stage: "normalizing" }),
      expect.objectContaining({ type: "segment_stage", jobId: job.id, stage: "validating" }),
      expect.objectContaining({ type: "segment_ready", jobId: job.id, durationMs: 10_000, sizeBytes: 5 }),
      expect.objectContaining({ type: "job_ready", jobId: job.id }),
    ]);
    expect(JSON.stringify(events)).not.toContain("secret");
  });

  it("persists stable failure details on the job and segment", async () => {
    const job = await queuedJob();

    await expect(runMaterializationJob(job.id, {
      registry: createOnlineMediaResolverRegistry([resolver]),
      getAsset: () => ({
        id: "asset-1",
        source: "youtube",
        originalUrl: "https://youtube.com/watch?v=owned",
      }),
      fetchSegment: async () => {
        throw new MaterializationExecutionError("section_fetch_failed", true);
      },
      normalizeSegment: async () => "/unused.mp4",
      validateSegment: async () => ({ durationMs: 0, sizeBytes: 0 }),
    })).rejects.toThrow("section_fetch_failed");

    expect(await findMaterializationJob({ id: job.id })).toMatchObject({ status: "failed" });
    expect(await listMaterializedSegments()).toEqual([
      expect.objectContaining({
        status: "failed",
        errorCode: "section_fetch_failed",
        retryable: true,
      }),
    ]);
  });

  it("preserves a classified YouTube authentication failure", async () => {
    const job = await queuedJob();
    const authRequiredResolver: OnlineMediaResolver = {
      ...resolver,
      async resolve() {
        throw Object.assign(new Error("youtube_auth_required"), {
          code: "youtube_auth_required",
        });
      },
    };

    await expect(runMaterializationJob(job.id, {
      registry: createOnlineMediaResolverRegistry([authRequiredResolver]),
      getAsset: () => ({
        id: "asset-1",
        source: "youtube",
        originalUrl: "https://youtube.com/watch?v=owned",
      }),
      fetchSegment: async () => ({ inputPath: "/unused", inputStartMs: 0, inputEndMs: 1 }),
      normalizeSegment: async () => "/unused.mp4",
      validateSegment: async () => ({ durationMs: 0, sizeBytes: 0 }),
    })).rejects.toMatchObject({ code: "youtube_auth_required" });

    expect(await listMaterializedSegments()).toEqual([
      expect.objectContaining({
        status: "failed",
        errorCode: "youtube_auth_required",
        retryable: true,
      }),
    ]);
  });

  it("reports the failing segment, stage, code, and safe diagnostic", async () => {
    const job = await queuedJob();
    const events: unknown[] = [];
    const extractorError = Object.assign(new Error("Command failed for https://secret.example"), {
      code: 1,
      stderr: "ERROR: Sign in to confirm you’re not a bot. SID=secret-cookie",
    });
    const authRequiredResolver: OnlineMediaResolver = {
      ...resolver,
      async resolve() {
        throw Object.assign(new Error("youtube_auth_required", { cause: extractorError }), {
          code: "youtube_auth_required",
        });
      },
    };

    await expect(runMaterializationJob(job.id, {
      registry: createOnlineMediaResolverRegistry([authRequiredResolver]),
      getAsset: () => ({ id: "asset-1", source: "youtube", originalUrl: "https://secret.example" }),
      fetchSegment: async () => ({ inputPath: "/unused", inputStartMs: 0, inputEndMs: 1 }),
      normalizeSegment: async () => "/unused.mp4",
      validateSegment: async () => ({ durationMs: 0, sizeBytes: 0 }),
      onEvent: (event) => events.push(event),
    })).rejects.toThrow("youtube_auth_required");

    expect(events).toContainEqual(expect.objectContaining({
      type: "segment_failed",
      jobId: job.id,
      stage: "resolving",
      code: "youtube_auth_required",
      retryable: true,
      diagnostic: expect.objectContaining({ category: "youtube_auth_required", exitCode: 1 }),
    }));
    expect(JSON.stringify(events)).not.toContain("secret-cookie");
    expect(events).toContainEqual(expect.objectContaining({
      type: "job_failed",
      jobId: job.id,
      code: "youtube_auth_required",
    }));
  });
});
