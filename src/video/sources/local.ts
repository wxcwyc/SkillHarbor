import type { SourceAcquisitionRequest, SourceAcquisitionResult, SourceAdapter, SourceMetadata } from "./types";

function buildMetadata(input: SourceAcquisitionRequest): SourceMetadata | undefined {
  if (
    input.title === undefined &&
    input.description === undefined &&
    input.author === undefined &&
    input.publishedAt === undefined &&
    input.durationMs === undefined &&
    input.thumbnailUrl === undefined &&
    input.platformMetadata === undefined
  ) {
    return undefined;
  }

  return {
    title: input.title,
    description: input.description,
    author: input.author,
    publishedAt: input.publishedAt,
    durationMs: input.durationMs,
    thumbnailUrl: input.thumbnailUrl,
    platformMetadata: input.platformMetadata,
  };
}

function resolveLocalPlaybackVideoId(input: SourceAcquisitionRequest) {
  if (input.platformVideoId) {
    return input.platformVideoId;
  }

  return input.normalizedUrl.startsWith("local:") ? input.normalizedUrl : undefined;
}

export function createLocalSourceAdapter(): SourceAdapter {
  return {
    source: "local",
    async acquire(input: SourceAcquisitionRequest): Promise<SourceAcquisitionResult> {
      const metadata = buildMetadata(input);
      const media = input.storagePath ? { localPath: input.storagePath } : undefined;
      const playbackVideoId = resolveLocalPlaybackVideoId(input);
      const warnings = input.storagePath ? [] : ["Local source has no stored media path."];

      return {
        source: "local",
        normalizedUrl: input.normalizedUrl,
        metadata,
        playback:
          input.storagePath && playbackVideoId
            ? {
                kind: "local",
                url: `/api/video/local-media?videoId=${encodeURIComponent(playbackVideoId)}`,
              }
            : undefined,
        media,
        capabilities: {
          metadata: metadata ? "ready" : "unavailable",
          transcript: "unavailable",
          media: input.storagePath ? "ready" : "unavailable",
        },
        warnings,
      };
    },
  };
}
