import { mkdir, unlink, writeFile } from "fs/promises";
import { extname, join, parse } from "path";

import { buildDomainKey, parseReuseScope, parseTags } from "./archive";
import {
  compareAndSetVideoAsset,
  createVideoAsset,
  getVideoAsset,
  replaceVideoAsset,
  updateVideoAsset,
} from "./asset-store";
import type { VideoAsset, VideoContentType } from "./types";
import { analyzeLocalVideoMedia } from "../youtube/local-media-analysis";
import type { LocalVideoMediaAnalysis } from "../youtube/local-media-analysis";
import { beginLocalVideoIngest, ingestLocalVideo, LOCAL_VIDEO_UPLOAD_DIR } from "../youtube/local-ingest";
import type { BeginLocalVideoIngestFn, BeginLocalVideoIngestResult, IngestLocalVideoFn } from "../youtube/local-ingest";

type FileSaver = (path: string, file: Blob) => Promise<void>;
type FileDeleter = (path: string) => Promise<void>;
type MediaAnalyzer = (input: { storagePath: string }) => Promise<LocalVideoMediaAnalysis>;

export type UploadVideoDeps = {
  beginLocalIngest?: BeginLocalVideoIngestFn;
  ingest?: IngestLocalVideoFn;
  saveFile?: FileSaver;
  deleteFile?: FileDeleter;
  analyzeMedia?: MediaAnalyzer;
};

export type UploadVideoResult = {
  videoId: string;
  assetId: string;
  asset: VideoAsset;
};

export class UploadVideoError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "UploadVideoError";
    this.status = status;
  }
}

function safeUploadFilename(filename: string) {
  const parsed = parse(filename);
  const base = parsed.name.replace(/[^\w.-]+/g, "-").slice(0, 64) || "upload";
  return `${Date.now()}-${Math.random().toString(16).slice(2)}-${base}${extname(filename)}`;
}

function parseContentType(value: FormDataEntryValue | null): VideoContentType | undefined {
  return value === "game" ||
    value === "short_drama" ||
    value === "knowledge" ||
    value === "seeding" ||
    value === "local_life" ||
    value === "tutorial" ||
    value === "product_review" ||
    value === "interview" ||
    value === "vlog" ||
    value === "unknown"
    ? value
    : undefined;
}

function filenameTitle(filename: string) {
  return filename.replace(/\.[^.]+$/, "");
}

function buildPlaybackUrl(videoId: string) {
  return `/api/video/local-media?videoId=${encodeURIComponent(videoId)}`;
}

function clearNeedsUploadWarning(asset: VideoAsset) {
  if (!asset.lastError) {
    return asset.warnings ?? [];
  }

  return (asset.warnings ?? []).filter((warning) => warning !== asset.lastError);
}

function assetIdFromFormData(formData: FormData, field: "pendingAssetId" | "replacementAssetId") {
  return typeof formData.get(field) === "string"
    ? String(formData.get(field)).trim() || undefined
    : undefined;
}

function claimUploadAsset(formData: FormData) {
  const pendingAssetId = assetIdFromFormData(formData, "pendingAssetId");
  const replacementAssetId = assetIdFromFormData(formData, "replacementAssetId");
  if (pendingAssetId && replacementAssetId) {
    throw new UploadVideoError(400, "Only one upload asset id may be provided");
  }
  const assetId = pendingAssetId ?? replacementAssetId;
  if (!assetId) {
    return null;
  }

  const claimed = compareAndSetVideoAsset(
    assetId,
    (asset) => pendingAssetId
      ? asset.ingestStatus === "needs_upload" && asset.needsUpload
      : asset.inputType === "url" && asset.ingestStatus === "ready",
    {
      ingestStatus: "pending",
      mediaStatus: "pending",
    },
  );
  if (claimed) {
    return {
      ...claimed,
      kind: pendingAssetId ? "pending" as const : "replacement" as const,
    };
  }

  const pendingAsset = getVideoAsset(assetId);
  if (!pendingAsset) {
    throw new UploadVideoError(404, pendingAssetId
      ? `Pending upload asset not found: ${assetId}`
      : `Replacement asset not found: ${assetId}`);
  }

  throw new UploadVideoError(409, pendingAssetId
    ? `Pending upload asset is not waiting for upload: ${assetId}`
    : `Asset is not available for source replacement: ${assetId}`);
}

async function defaultSaveFile(storagePath: string, file: Blob): Promise<void> {
  await mkdir(LOCAL_VIDEO_UPLOAD_DIR, { recursive: true });
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(storagePath, buffer);
}

async function defaultDeleteFile(storagePath: string): Promise<void> {
  await unlink(storagePath);
}

function wrapLegacyIngest(ingest: IngestLocalVideoFn): BeginLocalVideoIngestFn {
  return async (input) => ({
    result: await ingest(input),
    rollback: async () => undefined,
  });
}

export async function uploadVideoFromFormData(
  formData: FormData,
  deps: UploadVideoDeps = {},
): Promise<UploadVideoResult> {
  const file = formData.get("file");
  if (!(file instanceof Blob)) {
    throw new UploadVideoError(400, "No file provided");
  }

  const mimeType = file.type || "application/octet-stream";
  if (!mimeType.startsWith("video/")) {
    throw new UploadVideoError(422, `Unsupported file type: ${mimeType}. Only video files are accepted.`);
  }

  const pendingAssetClaim = claimUploadAsset(formData);
  const filename = file instanceof File ? file.name : `upload-${Date.now()}.bin`;
  const sizeBytes = file.size;
  const saver = deps.saveFile ?? defaultSaveFile;
  const deleteFile = deps.deleteFile ?? defaultDeleteFile;
  const beginLocalIngest =
    deps.beginLocalIngest ??
    (deps.ingest ? wrapLegacyIngest(deps.ingest) : beginLocalVideoIngest);
  const analyzeMedia = deps.analyzeMedia ?? analyzeLocalVideoMedia;
  const storagePath = join(LOCAL_VIDEO_UPLOAD_DIR, safeUploadFilename(filename));
  let localIngest: BeginLocalVideoIngestResult | null = null;
  let savedFile = false;

  try {
    await saver(storagePath, file);
    savedFile = true;

    const media = await analyzeMedia({ storagePath });
    localIngest = await beginLocalIngest({
      originalFilename: filename,
      mimeType,
      sizeBytes,
      storagePath,
      durationMs: media.metadata?.durationMs,
    });
    const result = localIngest.result;

    if (pendingAssetClaim) {
      const asset = updateVideoAsset(pendingAssetClaim.previous.id, {
        inputType: pendingAssetClaim.kind === "replacement"
          ? "upload"
          : pendingAssetClaim.previous.inputType,
        ingestStatus: "ready",
        mediaStatus: "ready",
        needsUpload: false,
        storagePath,
        durationMs: media.metadata?.durationMs,
        warnings: clearNeedsUploadWarning(pendingAssetClaim.previous),
        lastError: undefined,
        platformMetadata: {
          ...(pendingAssetClaim.previous.platformMetadata ?? {}),
          localVideoId: result.videoId,
          playbackUrl: buildPlaybackUrl(result.videoId),
          playbackKind: "local",
          mimeType,
          sizeBytes,
          unavailableSignals: media.unavailable,
        },
      });

      if (!asset) {
        throw new UploadVideoError(404, `Pending upload asset not found: ${pendingAssetClaim.previous.id}`);
      }

      return {
        videoId: result.videoId,
        assetId: asset.id,
        asset,
      };
    }

    const contentType = parseContentType(formData.get("contentType"));
    const domainLabel = typeof formData.get("domainLabel") === "string"
      ? String(formData.get("domainLabel")).trim() || undefined
      : undefined;
    const domainKey = buildDomainKey(contentType, domainLabel);
    const reuseScope = parseReuseScope(formData.get("reuseScope")) ?? (domainKey ? "domain" : "asset");
    const tags = parseTags(formData.get("tags"));

    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      contentType,
      domainKey,
      domainLabel,
      reuseScope,
      tags,
      title: filenameTitle(filename),
      durationMs: media.metadata?.durationMs,
      storagePath,
      platformVideoId: result.videoId,
      platformMetadata: {
        localVideoId: result.videoId,
        playbackUrl: buildPlaybackUrl(result.videoId),
        playbackKind: "local",
        mimeType,
        sizeBytes,
        unavailableSignals: media.unavailable,
      },
    });

    return {
      videoId: result.videoId,
      assetId: asset.id,
      asset,
    };
  } catch (error) {
    const cleanupTasks: Promise<unknown>[] = [];
    if (pendingAssetClaim) {
      cleanupTasks.push(Promise.resolve().then(() => {
        replaceVideoAsset(pendingAssetClaim.previous.id, pendingAssetClaim.previous);
      }));
    }
    if (localIngest) cleanupTasks.push(localIngest.rollback());
    if (savedFile) cleanupTasks.push(deleteFile(storagePath));

    const cleanupFailures = (await Promise.allSettled(cleanupTasks))
      .filter((result): result is PromiseRejectedResult => result.status === "rejected")
      .map((result) => result.reason);
    if (cleanupFailures.length > 0) {
      const primaryError = error instanceof Error ? error : new Error("Upload failed");
      throw new AggregateError([primaryError, ...cleanupFailures], primaryError.message);
    }
    throw error;
  }
}
