import { createYoutubeHighlightService } from "./highlight-service";
import { createYoutubeTranslationService } from "./translation-service";
import { getYoutubeSummary } from "./summary-service";
import {
  getYoutubeTranscript as getStoredYoutubeTranscript,
  getYoutubeVideoRecord
} from "./store";
import type {
  YoutubeTranscriptRecord,
  YoutubeTranscriptStatusPayload,
  YoutubeVideoRecord
} from "./types";

function buildMissingStatus(videoId: string): YoutubeTranscriptStatusPayload {
  return {
    videoId,
    transcriptStatus: "missing",
    transcriptReady: false,
    availableCaptionTracks: []
  };
}

function buildStatusFromVideoRecord(record: YoutubeVideoRecord): YoutubeTranscriptStatusPayload {
  const base = {
    videoId: record.videoId,
    availableCaptionTracks: record.availableCaptionTracks ?? [],
    sourceLang: record.sourceLang,
    nativeTargetLangs: record.nativeTargetLangs,
    transcriptVersion: record.transcriptVersion,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    errorMessage: record.errorMessage
  };

  switch (record.transcriptStatus) {
    case "ready":
      return {
        ...base,
        transcriptStatus: "ready",
        transcriptReady: true
      };
    case "processing":
      return {
        ...base,
        transcriptStatus: "processing",
        transcriptReady: false
      };
    case "failed":
      return {
        ...base,
        transcriptStatus: "failed",
        transcriptReady: false
      };
    default:
      return {
        ...base,
        transcriptStatus: "missing",
        transcriptReady: false
      };
  }
}

export async function ingestYoutubeUrl(_url: string): Promise<YoutubeTranscriptStatusPayload> {
  throw new Error("YouTube ingest runtime is not configured");
}

export async function getYoutubeTranscriptStatus(videoId: string) {
  const record = await getYoutubeVideoRecord(videoId);
  return record ? buildStatusFromVideoRecord(record) : buildMissingStatus(videoId);
}

export async function getYoutubeTranscript(videoId: string, lang: string) {
  const record = await getYoutubeVideoRecord(videoId);
  const version = record?.transcriptVersion;
  if (!version) {
    return null;
  }

  return getStoredYoutubeTranscript(videoId, lang, version);
}

export async function getYoutubeDetailSummary(input: { url: string }) {
  return getYoutubeSummary(input);
}

const translationService = createYoutubeTranslationService();
const highlightService = createYoutubeHighlightService();

export async function translateYoutubeSegments(input: {
  videoId: string;
  sourceLang: string;
  targetLang: string;
  transcriptVersion: string;
  segmentIndexes: number[];
}) {
  return translationService.translateSegments(input);
}

export type { YoutubeTranscriptRecord };

export async function generateYoutubeHighlights(input: { videoId: string }) {
  return highlightService.generateHighlights(input);
}
