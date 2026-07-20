import { createVideoAsset, findVideoAssetBySourceAndPlatformVideoId, updateVideoAsset } from "./asset-store";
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

function buildKnownPlayback(
  source: VideoSource,
  platformVideoId: string | undefined,
) {
  if (source === "youtube" && platformVideoId) {
    return {
      playbackUrl: `https://www.youtube.com/embed/${platformVideoId}`,
      playbackKind: "iframe" as const,
    };
  }

  return null;
}

function definedArchiveFields(archive: IngestArchiveInput): IngestArchiveInput {
  return Object.fromEntries(
    Object.entries(archive).filter(([, value]) => value !== undefined),
  ) as IngestArchiveInput;
}

function updateYoutubeAssetContext(
  existingAsset: VideoAsset,
  knownPlayback: ReturnType<typeof buildKnownPlayback>,
  archive: IngestArchiveInput,
) {
  const archiveFields = definedArchiveFields(archive);
  const needsPlaybackUpdate = Boolean(knownPlayback) && (
    existingAsset.platformMetadata?.playbackUrl !== knownPlayback?.playbackUrl ||
    existingAsset.platformMetadata?.playbackKind !== knownPlayback?.playbackKind
  );

  if (!needsPlaybackUpdate && Object.keys(archiveFields).length === 0) {
    return existingAsset;
  }

  return updateVideoAsset(existingAsset.id, {
    ...(needsPlaybackUpdate
      ? {
          platformMetadata: {
            ...(existingAsset.platformMetadata ?? {}),
            ...knownPlayback,
          },
        }
      : {}),
    ...archiveFields,
  }) ?? existingAsset;
}

function needsAcquisitionRetry(asset: VideoAsset) {
  return asset.ingestStatus === "failed" ||
    asset.metadataStatus === "failed" ||
    asset.transcriptStatus === "failed" ||
    asset.mediaStatus === "failed";
}

export async function ingestVideoUrl(
  url: string,
  archive: IngestArchiveInput = {},
  options: IngestVideoUrlOptions = {},
) {
  const classified = classifyVideoUrl(url);
  const platformMetadata = buildBasePlatformMetadata(classified.normalizedUrl);
  const knownPlayback = buildKnownPlayback(classified.source, classified.platformVideoId);

  const storedYoutubeAsset = classified.source === "youtube" && classified.platformVideoId
    ? findVideoAssetBySourceAndPlatformVideoId("youtube", classified.platformVideoId)
    : null;
  const existingAsset = storedYoutubeAsset
    ? updateYoutubeAssetContext(storedYoutubeAsset, knownPlayback, archive)
    : null;
  if (existingAsset && !needsAcquisitionRetry(existingAsset)) return existingAsset;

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
    const failedAcquisition = {
      platformMetadata: {
        ...platformMetadata,
        ...(knownPlayback ?? {}),
      },
      ingestStatus: "ready" as const,
      metadataStatus: "failed" as const,
      transcriptStatus: "failed" as const,
      mediaStatus: "unavailable" as const,
      warnings: [warning],
      needsUpload: false,
      lastError: warning,
      ...archive,
    };

    if (existingAsset) {
      return updateVideoAsset(existingAsset.id, failedAcquisition) ?? existingAsset;
    }

    return createVideoAsset({
      source: classified.source,
      inputType: "url",
      originalUrl: classified.normalizedUrl,
      platformVideoId: classified.platformVideoId,
      ...failedAcquisition,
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

  if (!existingAsset && classified.source === "youtube" && classified.platformVideoId) {
    const concurrentlyCreatedAsset = findVideoAssetBySourceAndPlatformVideoId(
      "youtube",
      classified.platformVideoId,
    );
    if (concurrentlyCreatedAsset) {
      return updateYoutubeAssetContext(concurrentlyCreatedAsset, knownPlayback, archive);
    }
  }

  const acquiredFields = {
    platformVideoId: acquisition.platformVideoId ?? classified.platformVideoId,
    platformMetadata: {
      ...platformMetadata,
      ...(acquisition.metadata?.platformMetadata ?? {}),
      ...(knownPlayback ?? {}),
      ...(acquisition.playback
        ? {
            playbackUrl: acquisition.playback.url,
            playbackKind: acquisition.playback.kind,
          }
        : {}),
    },
    ingestStatus: "ready" as const,
    metadataStatus: acquisition.capabilities.metadata,
    transcriptStatus: acquisition.capabilities.transcript,
    mediaStatus: acquisition.capabilities.media,
    warnings: acquisition.warnings,
    needsUpload: false,
    lastError: undefined,
    title: acquisition.metadata?.title,
    description: acquisition.metadata?.description,
    author: acquisition.metadata?.author,
    durationMs: acquisition.metadata?.durationMs,
    thumbnailUrl: acquisition.metadata?.thumbnailUrl,
    storagePath: acquisition.media?.localPath,
    ...archive,
  };

  if (existingAsset) {
    return updateVideoAsset(existingAsset.id, acquiredFields) ?? existingAsset;
  }

  return createVideoAsset({
    source: classified.source,
    inputType: "url",
    originalUrl: classified.normalizedUrl,
    ...acquiredFields,
  });
}
