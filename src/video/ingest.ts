import { createVideoAsset } from "./asset-store";
import { classifyVideoUrl } from "./platform-classifier";
import type { VideoAsset, VideoSource } from "./types";

const RESTRICTED_URL_SOURCES = new Set<VideoSource>(["tiktok", "douyin", "xiaohongshu"]);

type IngestArchiveInput = Pick<
  VideoAsset,
  "contentType" | "domainKey" | "domainLabel" | "reuseScope" | "tags"
>;

export async function ingestVideoUrl(url: string, archive: IngestArchiveInput = {}) {
  const classified = classifyVideoUrl(url);
  const platformMetadata = { normalizedUrl: classified.normalizedUrl };

  if (classified.source === "unknown") {
    return createVideoAsset({
      source: "unknown",
      inputType: "url",
      originalUrl: classified.normalizedUrl,
      platformMetadata,
      ingestStatus: "failed",
      needsUpload: false,
      lastError: "Unsupported or invalid video URL",
      ...archive,
    });
  }

  if (RESTRICTED_URL_SOURCES.has(classified.source)) {
    return createVideoAsset({
      source: classified.source,
      inputType: "url",
      originalUrl: classified.normalizedUrl,
      platformVideoId: classified.platformVideoId,
      platformMetadata,
      ingestStatus: "needs_upload",
      needsUpload: true,
      lastError: "Upload the source video to continue analysis for this platform.",
      ...archive,
    });
  }

  if (classified.source === "direct") {
    return createVideoAsset({
      source: "direct",
      inputType: "url",
      originalUrl: classified.normalizedUrl,
      platformMetadata: {
        ...platformMetadata,
        playbackUrl: classified.normalizedUrl,
      },
      ingestStatus: "ready",
      needsUpload: false,
      ...archive,
    });
  }

  return createVideoAsset({
    source: classified.source,
    inputType: "url",
    originalUrl: classified.normalizedUrl,
    platformVideoId: classified.platformVideoId,
    platformMetadata,
    ingestStatus: "ready",
    needsUpload: false,
    ...archive,
  });
}
