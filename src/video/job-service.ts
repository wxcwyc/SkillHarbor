import {
  createVideoAsset,
  findVideoAssetBySourceAndPlatformVideoId,
  getVideoAsset,
} from "./asset-store";
import {
  createVideoOpsJob,
  findLatestVideoOpsJobForAsset,
  getVideoOpsJob,
  updateVideoOpsJob,
} from "./job-store";
import type { VideoAsset, VideoOpsJob, VideoTranscriptStatus } from "./types";
import { getLocalVideoRecord } from "../youtube/local-ingest";

function buildLocalMediaUrl(videoId: string) {
  return `/api/video/local-media?videoId=${encodeURIComponent(videoId)}`;
}

function transcriptStatusFromLocalRecord(status: "missing" | "ready" | "failed"): VideoTranscriptStatus {
  if (status === "ready") return "ready";
  if (status === "failed") return "failed";
  return "unavailable";
}

function listJobSourceAssets(job: VideoOpsJob) {
  return job.sourceAssetIds
    .map((assetId) => getVideoAsset(assetId))
    .filter((asset): asset is NonNullable<ReturnType<typeof getVideoAsset>> => asset !== null)
    .map(({ storagePath: _storagePath, ...asset }) => asset);
}

export class VideoOpsJobError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "VideoOpsJobError";
    this.status = status;
  }
}

export function createOrReuseVideoOpsJobForAsset(assetId: string) {
  const asset = getVideoAsset(assetId);
  if (!asset) {
    throw new VideoOpsJobError(404, `Video asset not found: ${assetId}`);
  }

  const job = findLatestVideoOpsJobForAsset(assetId) ?? createVideoOpsJob({
    sourceAssetIds: [assetId],
  });

  return {
    job,
    sourceAssets: listJobSourceAssets(job),
  };
}

export function attachSourceAssetToVideoOpsJob(jobId: string, assetId: string) {
  const job = getVideoOpsJob(jobId);
  if (!job) {
    throw new VideoOpsJobError(404, `VideoOps job not found: ${jobId}`);
  }

  const asset = getVideoAsset(assetId);
  if (!asset) {
    throw new VideoOpsJobError(404, `Video asset not found: ${assetId}`);
  }

  const updatedJob = job.sourceAssetIds.includes(assetId)
    ? job
    : updateVideoOpsJob(jobId, {
        sourceAssetIds: [...job.sourceAssetIds, assetId],
      });

  if (!updatedJob) {
    throw new VideoOpsJobError(404, `VideoOps job not found: ${jobId}`);
  }

  return {
    job: updatedJob,
    sourceAssets: listJobSourceAssets(updatedJob),
  };
}

export function ensureLocalVideoAsset(videoId: string) {
  const existing = findVideoAssetBySourceAndPlatformVideoId("local", videoId);
  if (existing) {
    return existing;
  }

  const localRecord = getLocalVideoRecord(videoId);
  if (!localRecord) {
    return null;
  }

  return createVideoAsset({
    source: "local",
    inputType: "upload",
    ingestStatus: "ready",
    metadataStatus: "ready",
    transcriptStatus: transcriptStatusFromLocalRecord(localRecord.transcriptStatus),
    mediaStatus: "ready",
    needsUpload: false,
    title: localRecord.title,
    durationMs: localRecord.durationMs,
    storagePath: localRecord.storagePath,
    platformVideoId: localRecord.id,
    platformMetadata: {
      localVideoId: localRecord.id,
      playbackUrl: buildLocalMediaUrl(localRecord.id),
      playbackKind: "local",
      mimeType: localRecord.mimeType,
      sizeBytes: localRecord.sizeBytes,
    },
  });
}
