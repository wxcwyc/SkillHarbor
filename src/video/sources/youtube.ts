import { getYoutubeTranscript, getYoutubeTranscriptStatus } from "../../youtube/api";
import { getYoutubeVideoRecord } from "../../youtube/store";
import { extractYoutubeVideoId } from "../../youtube/youtube-url";
import type { YoutubeTranscriptRecord, YoutubeTranscriptStatusPayload, YoutubeVideoRecord } from "../../youtube/types";
import type { SourceAcquisitionRequest, SourceAcquisitionResult, SourceAdapter, TimedTranscript } from "./types";

export type YoutubeSourceAdapterDependencies = {
  getVideoRecord(videoId: string): Promise<YoutubeVideoRecord | null>;
  getTranscriptStatus(videoId: string): Promise<YoutubeTranscriptStatusPayload>;
  getTranscript(videoId: string, lang: string): Promise<YoutubeTranscriptRecord | null>;
};

function toWarningMessage(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback;
}

function toDurationMs(durationSec: number | undefined) {
  return typeof durationSec === "number" ? Math.round(durationSec * 1000) : undefined;
}

function toTimedTranscript(record: YoutubeTranscriptRecord): TimedTranscript {
  return {
    lang: record.lang,
    text: record.segments.map((segment) => segment.text).join(" ").trim(),
    provider: record.source,
    segments: record.segments.map((segment) => ({
      text: segment.text,
      startMs: segment.startMs,
      endMs: segment.endMs,
    })),
  };
}

function resolveVideoId(input: SourceAcquisitionRequest) {
  return input.platformVideoId ?? extractYoutubeVideoId(input.normalizedUrl) ?? undefined;
}

export function createYoutubeSourceAdapter(
  dependencies: YoutubeSourceAdapterDependencies = {
    getVideoRecord: getYoutubeVideoRecord,
    getTranscriptStatus: getYoutubeTranscriptStatus,
    getTranscript: getYoutubeTranscript,
  },
): SourceAdapter {
  return {
    source: "youtube",
    async acquire(input: SourceAcquisitionRequest): Promise<SourceAcquisitionResult> {
      const videoId = resolveVideoId(input);
      const warnings: string[] = [];

      if (!videoId) {
        return {
          source: "youtube",
          normalizedUrl: input.normalizedUrl,
          capabilities: {
            metadata: "failed",
            transcript: "failed",
            media: "unavailable",
          },
          warnings: ["YouTube source is missing a resolvable video id."],
        };
      }

      const [videoRecordResult, transcriptStatusResult] = await Promise.allSettled([
        dependencies.getVideoRecord(videoId),
        dependencies.getTranscriptStatus(videoId),
      ]);
      const videoRecordValue = videoRecordResult.status === "fulfilled" ? videoRecordResult.value : null;
      const transcriptStatusValue = transcriptStatusResult.status === "fulfilled" ? transcriptStatusResult.value : null;

      let transcript: TimedTranscript | undefined;
      let metadataCapability: SourceAcquisitionResult["capabilities"]["metadata"] = "unavailable";
      let transcriptCapability: SourceAcquisitionResult["capabilities"]["transcript"] = "unavailable";

      if (videoRecordResult.status === "rejected") {
        metadataCapability = "failed";
        warnings.push(toWarningMessage(videoRecordResult.reason, "YouTube metadata request failed."));
      } else if (videoRecordValue) {
        metadataCapability = "ready";
      }

      if (transcriptStatusResult.status === "rejected") {
        transcriptCapability = "failed";
        warnings.push(toWarningMessage(transcriptStatusResult.reason, "YouTube transcript status request failed."));
      } else if (transcriptStatusValue?.transcriptStatus === "failed") {
        transcriptCapability = "failed";
        if (transcriptStatusValue.errorMessage) {
          warnings.push(transcriptStatusValue.errorMessage);
        }
      } else if (transcriptStatusValue?.transcriptStatus === "ready" && transcriptStatusValue.sourceLang) {
        try {
          const storedTranscript = await dependencies.getTranscript(videoId, transcriptStatusValue.sourceLang);
          if (storedTranscript) {
            transcript = toTimedTranscript(storedTranscript);
            transcriptCapability = "ready";
          } else {
            transcriptCapability = "failed";
            warnings.push("YouTube transcript status was ready, but no stored transcript was found.");
          }
        } catch (error) {
          transcriptCapability = "failed";
          warnings.push(toWarningMessage(error, "YouTube transcript fetch failed."));
        }
      }

      return {
        source: "youtube",
        normalizedUrl: input.normalizedUrl,
        platformVideoId: videoId,
        metadata: videoRecordValue
          ? {
              title: videoRecordValue.title,
              author: videoRecordValue.channelTitle,
              publishedAt: videoRecordValue.publishedAt,
              durationMs: toDurationMs(videoRecordValue.durationSec),
              thumbnailUrl: videoRecordValue.thumbnailUrl,
            }
          : undefined,
        transcript,
        playback: {
          kind: "iframe",
          url: `https://www.youtube.com/embed/${videoId}`,
        },
        capabilities: {
          metadata: metadataCapability,
          transcript: transcriptCapability,
          media: "unavailable",
        },
        warnings,
      };
    },
  };
}
