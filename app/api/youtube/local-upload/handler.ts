import { writeFile, mkdir } from "fs/promises";
import { extname, join, parse } from "path";
import { NextResponse } from "next/server";

import { buildDomainKey, parseReuseScope, parseTags } from "../../../../src/video/archive";
import { createVideoAsset } from "../../../../src/video/asset-store";
import { createVideoOpsJob } from "../../../../src/video/job-store";
import type { VideoContentType } from "../../../../src/video/types";
import { ingestLocalVideo, LOCAL_VIDEO_UPLOAD_DIR } from "../../../../src/youtube/local-ingest";
import type { IngestLocalVideoFn } from "../../../../src/youtube/local-ingest";
import { analyzeLocalVideoMedia } from "../../../../src/youtube/local-media-analysis";
import type { LocalVideoMediaAnalysis } from "../../../../src/youtube/local-media-analysis";

type FileSaver = (path: string, file: Blob) => Promise<void>;
type MediaAnalyzer = (input: { storagePath: string }) => Promise<LocalVideoMediaAnalysis>;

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

export async function handleUpload(
  formData: FormData,
  deps?: { ingest?: IngestLocalVideoFn; saveFile?: FileSaver; analyzeMedia?: MediaAnalyzer }
): Promise<Response> {
  const file = formData.get("file");
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  const mimeType = file.type || "application/octet-stream";
  if (!mimeType.startsWith("video/")) {
    return NextResponse.json(
      { error: `Unsupported file type: ${mimeType}. Only video files are accepted.` },
      { status: 422 }
    );
  }

  const filename = file instanceof File ? file.name : `upload-${Date.now()}.bin`;
  const sizeBytes = file.size;
  const contentType = parseContentType(formData.get("contentType"));
  const domainLabel = typeof formData.get("domainLabel") === "string"
    ? String(formData.get("domainLabel")).trim() || undefined
    : undefined;
  const domainKey = buildDomainKey(contentType, domainLabel);
  const reuseScope = parseReuseScope(formData.get("reuseScope")) ?? (domainKey ? "domain" : "asset");
  const tags = parseTags(formData.get("tags"));

  try {
    const saver = deps?.saveFile ?? defaultSaveFile;
    const ingest = deps?.ingest ?? ingestLocalVideo;
    const analyzeMedia = deps?.analyzeMedia ?? analyzeLocalVideoMedia;
    const storagePath = join(LOCAL_VIDEO_UPLOAD_DIR, safeUploadFilename(filename));
    await saver(storagePath, file);

    const media = await analyzeMedia({ storagePath });
    const result = await ingest({
      originalFilename: filename,
      mimeType,
      sizeBytes,
      storagePath,
      durationMs: media.metadata?.durationMs
    });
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
      title: filename.replace(/\.[^.]+$/, ""),
      durationMs: media.metadata?.durationMs,
      storagePath,
      platformVideoId: result.videoId,
      platformMetadata: {
        localVideoId: result.videoId,
        mimeType,
        sizeBytes,
        unavailableSignals: media.unavailable
      }
    });
    const job = createVideoOpsJob({
      sourceAssetIds: [asset.id],
      objective: "growth",
      targetPlatform: "douyin",
      contentType: asset.contentType ?? "unknown",
      status: "pending",
    });
    return NextResponse.json({ videoId: result.videoId, assetId: asset.id, asset, job });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed" },
      { status: 500 }
    );
  }
}

async function defaultSaveFile(storagePath: string, file: Blob): Promise<void> {
  await mkdir(LOCAL_VIDEO_UPLOAD_DIR, { recursive: true });
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(storagePath, buffer);
}
