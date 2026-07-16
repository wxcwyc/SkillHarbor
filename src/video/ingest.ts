import { createVideoAsset } from "./asset-store";
import { classifyVideoUrl } from "./platform-classifier";
import { createSourceAdapterRegistry, type SourceAdapterRegistry } from "./sources/registry";
import type { SourceAcquisitionResult } from "./sources/types";
import type { VideoAsset, VideoSource } from "./types";

const RESTRICTED_URL_SOURCES = new Set<VideoSource>(["tiktok", "douyin", "xiaohongshu"]);

type IngestArchiveInput = Pick<
  VideoAsset,
  "contentType" | "domainKey" | "domainLabel" | "reuseScope" | "tags"
>;

type IngestVideoUrlOptions = {
  registry?: SourceAdapterRegistry;
};

function toWarningMessage(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback;
}

function buildBasePlatformMetadata(normalizedUrl: string) {
  return { normalizedUrl } satisfies Record<string, unknown>;
}

export async function ingestVideoUrl(
  url: string,
  archive: IngestArchiveInput = {},
  options: IngestVideoUrlOptions = {},
) {
  const classified = classifyVideoUrl(url);
  const platformMetadata = buildBasePlatformMetadata(classified.normalizedUrl);

  if (classified.source === "unknown") {
    const warning = "Unsupported or invalid video URL";

    return createVideoAsset({
      source: "unknown",
      inputType: "url",
      originalUrl: classified.normalizedUrl,
      platformMetadata,
      ingestStatus: "failed",
      metadataStatus: "failed",
      transcriptStatus: "failed",
      mediaStatus: "failed",
      warnings: [warning],
      needsUpload: false,
      lastError: "Unsupported or invalid video URL",
      ...archive,
    });
  }

  if (RESTRICTED_URL_SOURCES.has(classified.source)) {
    const warning = "Upload the source video to continue analysis for this platform.";

    return createVideoAsset({
      source: classified.source,
      inputType: "url",
      originalUrl: classified.normalizedUrl,
      platformVideoId: classified.platformVideoId,
      platformMetadata,
      ingestStatus: "needs_upload",
      metadataStatus: "unavailable",
      transcriptStatus: "unavailable",
      mediaStatus: "needs_upload",
      warnings: [warning],
      needsUpload: true,
      lastError: warning,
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
        playbackKind: "direct",
      },
      ingestStatus: "ready",
      metadataStatus: "unavailable",
      transcriptStatus: "unavailable",
      mediaStatus: "ready",
      warnings: [],
      needsUpload: false,
      ...archive,
    });
  }

  const registry = options.registry ?? createSourceAdapterRegistry();
  const adapter = registry.getAdapter(classified.source);

  if (!adapter) {
    const warning = `No source adapter registered for ${classified.source}.`;

    return createVideoAsset({
      source: classified.source,
      inputType: "url",
      originalUrl: classified.normalizedUrl,
      platformVideoId: classified.platformVideoId,
      platformMetadata,
      ingestStatus: "ready",
      metadataStatus: "failed",
      transcriptStatus: "failed",
      mediaStatus: "unavailable",
      warnings: [warning],
      needsUpload: false,
      lastError: warning,
      ...archive,
    });
  }

  const acquisition: SourceAcquisitionResult = await adapter
    .acquire({
      source: classified.source,
      normalizedUrl: classified.normalizedUrl,
      platformVideoId: classified.platformVideoId,
    })
    .catch((error) => ({
      source: classified.source,
      normalizedUrl: classified.normalizedUrl,
      platformVideoId: classified.platformVideoId,
      capabilities: {
        metadata: "failed" as const,
        transcript: "failed" as const,
        media: "unavailable" as const,
      },
      warnings: [toWarningMessage(error, `${classified.source} source acquisition failed.`)],
    }));

  return createVideoAsset({
    source: classified.source,
    inputType: "url",
    originalUrl: classified.normalizedUrl,
    platformVideoId: acquisition.platformVideoId ?? classified.platformVideoId,
    platformMetadata: {
      ...platformMetadata,
      ...(acquisition.metadata?.platformMetadata ?? {}),
      ...(acquisition.playback
        ? {
            playbackUrl: acquisition.playback.url,
            playbackKind: acquisition.playback.kind,
          }
        : {}),
    },
    ingestStatus: "ready",
    metadataStatus: acquisition.capabilities.metadata,
    transcriptStatus: acquisition.capabilities.transcript,
    mediaStatus: acquisition.capabilities.media,
    warnings: acquisition.warnings,
    needsUpload: false,
    title: acquisition.metadata?.title,
    description: acquisition.metadata?.description,
    author: acquisition.metadata?.author,
    durationMs: acquisition.metadata?.durationMs,
    thumbnailUrl: acquisition.metadata?.thumbnailUrl,
    storagePath: acquisition.media?.localPath,
    ...archive,
  });
}
