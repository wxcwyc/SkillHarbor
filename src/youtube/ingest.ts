import { createHash } from "node:crypto";
import {
  findNativeChineseCaptionTrack,
  getTranscriptSourceForCaptionTrack,
  type YoutubeCaptionTrackListClient,
  chooseSourceCaptionTrack
} from "./captions";
import {
  upsertYoutubeTranscript,
  upsertYoutubeVideoRecord
} from "./store";
import { normalizeTranscriptSegments, type YoutubeTranscriptFragmentLike } from "./transcript-normalizer";
import { recordYoutubeMetric } from "./metrics";
import type {
  YoutubeCaptionTrack,
  YoutubeTranscriptProvider,
  YoutubeTranscriptRecord,
  YoutubeTranscriptStatusPayload,
  YoutubeVideoRecord
} from "./types";

export type YoutubeVideoMetadata = Pick<
  YoutubeVideoRecord,
  "title" | "channelTitle" | "publishedAt" | "durationSec" | "thumbnailUrl"
>;

export type YoutubeMetadataClient = {
  getVideoMetadata(videoId: string): Promise<YoutubeVideoMetadata>;
};

export type YoutubeIngestStore = {
  upsertYoutubeTranscript(record: YoutubeTranscriptRecord): Promise<YoutubeTranscriptRecord>;
  upsertYoutubeVideoRecord(record: YoutubeVideoRecord): Promise<YoutubeVideoRecord>;
};

export type YoutubeIngestServiceDependencies = {
  metadataClient: YoutubeMetadataClient;
  captionsClient: YoutubeCaptionTrackListClient;
  providerName?: YoutubeTranscriptProvider;
  normalizer?: (
    fragments: YoutubeTranscriptFragmentLike[]
  ) => ReturnType<typeof normalizeTranscriptSegments>;
  now?: () => Date;
  store?: YoutubeIngestStore;
};

const DEFAULT_TRANSCRIPT_VERSION_PREFIX = "v1";

function buildVideoRecordId(videoId: string) {
  return `youtube:${videoId}`;
}

function buildTranscriptRecordId(videoId: string, lang: string, version: string) {
  return `youtube:${videoId}:${lang}:${version}`;
}

function buildTrackSignature(track: YoutubeCaptionTrack) {
  return `${track.lang}:${track.kind}`;
}

function buildTranscriptVersion(
  sourceTrack: YoutubeCaptionTrack,
  availableCaptionTracks: YoutubeCaptionTrack[],
  sourceSegments: YoutubeTranscriptRecord["segments"]
) {
  const snapshot = [...availableCaptionTracks]
    .map(buildTrackSignature)
    .sort()
    .join("|");
  const sourceContent = sourceSegments
    .map((segment) => `${segment.startMs}:${segment.durationMs}:${segment.text}`)
    .join("\n");
  const digest = createHash("sha1")
    .update(`${buildTrackSignature(sourceTrack)}\n${snapshot}\n${sourceContent}`)
    .digest("hex")
    .slice(0, 12);

  return `${DEFAULT_TRANSCRIPT_VERSION_PREFIX}-${digest}`;
}

function buildReadyPayload(record: YoutubeVideoRecord): YoutubeTranscriptStatusPayload {
  return {
    videoId: record.videoId,
    transcriptStatus: "ready",
    transcriptReady: true,
    availableCaptionTracks: record.availableCaptionTracks ?? [],
    sourceLang: record.sourceLang,
    nativeTargetLangs: record.nativeTargetLangs,
    transcriptVersion: record.transcriptVersion,
    transcriptProvider: record.transcriptProvider,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

function buildMissingPayload(record: YoutubeVideoRecord): YoutubeTranscriptStatusPayload {
  return {
    videoId: record.videoId,
    transcriptStatus: "missing",
    transcriptReady: false,
    availableCaptionTracks: record.availableCaptionTracks ?? [],
    sourceLang: record.sourceLang,
    nativeTargetLangs: record.nativeTargetLangs,
    transcriptVersion: record.transcriptVersion,
    transcriptProvider: record.transcriptProvider,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt
  };
}

async function persistTrackTranscript(
  videoId: string,
  track: YoutubeCaptionTrack,
  version: string,
  timestamp: string,
  captionsClient: YoutubeCaptionTrackListClient,
  normalizer: YoutubeIngestServiceDependencies["normalizer"],
  store: YoutubeIngestStore
) {
  const rawSegments = await captionsClient.getTrackSegments(videoId, track);
  const segments = (normalizer ?? normalizeTranscriptSegments)(rawSegments);

  if (segments.length === 0) {
    return null;
  }

  return store.upsertYoutubeTranscript({
    id: buildTranscriptRecordId(videoId, track.lang, version),
    videoId,
    lang: track.lang,
    version,
    source: getTranscriptSourceForCaptionTrack(track),
    segments,
    segmentCount: segments.length,
    createdAt: timestamp,
    updatedAt: timestamp
  });
}

function buildTranscriptRecord(params: {
  videoId: string;
  track: YoutubeCaptionTrack;
  version: string;
  segments: YoutubeTranscriptRecord["segments"];
  timestamp: string;
}): YoutubeTranscriptRecord {
  return {
    id: buildTranscriptRecordId(params.videoId, params.track.lang, params.version),
    videoId: params.videoId,
    lang: params.track.lang,
    version: params.version,
    source: getTranscriptSourceForCaptionTrack(params.track),
    segments: params.segments,
    segmentCount: params.segments.length,
    createdAt: params.timestamp,
    updatedAt: params.timestamp
  };
}

export { extractYoutubeVideoId } from "./youtube-url";
import { extractYoutubeVideoId } from "./youtube-url";

export function createYoutubeIngestService(dependencies: YoutubeIngestServiceDependencies) {
  const now = dependencies.now ?? (() => new Date());
  const store = dependencies.store ?? {
    upsertYoutubeTranscript,
    upsertYoutubeVideoRecord
  };

  return {
    async ingest(url: string): Promise<YoutubeTranscriptStatusPayload> {
      const videoId = extractYoutubeVideoId(url);
      if (!videoId) {
        throw new Error(`Invalid YouTube URL: ${url}`);
      }

      const [metadata, availableCaptionTracks] = await Promise.all([
        dependencies.metadataClient.getVideoMetadata(videoId),
        dependencies.captionsClient.listTracks(videoId)
      ]);
      const transcriptProvider = dependencies.providerName;
      const timestamp = now().toISOString();
      const sourceTrack = chooseSourceCaptionTrack(availableCaptionTracks);
      const nativeChineseTrack = findNativeChineseCaptionTrack(availableCaptionTracks, sourceTrack);

      if (!sourceTrack) {
        const missingRecord: YoutubeVideoRecord = {
          id: buildVideoRecordId(videoId),
          videoId,
          url,
          ...metadata,
          transcriptStatus: "missing",
          availableCaptionTracks,
          transcriptProvider,
          createdAt: timestamp,
          updatedAt: timestamp
        };

        await store.upsertYoutubeVideoRecord(missingRecord);
        return buildMissingPayload(missingRecord);
      }

      const sourceRawSegments = await dependencies.captionsClient.getTrackSegments(videoId, sourceTrack);
      const sourceSegments = (dependencies.normalizer ?? normalizeTranscriptSegments)(sourceRawSegments);

      if (sourceSegments.length === 0) {
        const missingRecord: YoutubeVideoRecord = {
          id: buildVideoRecordId(videoId),
          videoId,
          url,
          ...metadata,
          transcriptStatus: "missing",
          availableCaptionTracks,
          sourceLang: sourceTrack.lang,
          transcriptProvider,
          createdAt: timestamp,
          updatedAt: timestamp
        };

        await store.upsertYoutubeVideoRecord(missingRecord);
        return buildMissingPayload(missingRecord);
      }

      const transcriptVersion = buildTranscriptVersion(
        sourceTrack,
        availableCaptionTracks,
        sourceSegments
      );
      await store.upsertYoutubeTranscript(
        buildTranscriptRecord({
          videoId,
          track: sourceTrack,
          version: transcriptVersion,
          segments: sourceSegments,
          timestamp
        })
      );

      let persistedNativeTrack = nativeChineseTrack;

      if (nativeChineseTrack) {
        const nativeTranscriptRecord = await persistTrackTranscript(
          videoId,
          nativeChineseTrack,
          transcriptVersion,
          timestamp,
          dependencies.captionsClient,
          dependencies.normalizer,
          store
        );

        if (!nativeTranscriptRecord) {
          persistedNativeTrack = null;
        }
      }

      const nativeTargetLangs = persistedNativeTrack ? [persistedNativeTrack.lang] : undefined;

      const readyRecord: YoutubeVideoRecord = {
        id: buildVideoRecordId(videoId),
        videoId,
        url,
        ...metadata,
        transcriptStatus: "ready",
        availableCaptionTracks,
        sourceLang: sourceTrack.lang,
        nativeTargetLangs,
        transcriptVersion,
        transcriptProvider,
        createdAt: timestamp,
        updatedAt: timestamp
      };

      await store.upsertYoutubeVideoRecord(readyRecord);
      recordYoutubeMetric("transcript_ingest", {
        videoId,
        lang: sourceTrack.lang
      });
      return buildReadyPayload(readyRecord);
    }
  };
}
