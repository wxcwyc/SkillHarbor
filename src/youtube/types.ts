export type YoutubeCaptionTrackKind = "manual" | "auto";

export type YoutubeCaptionTrackSource = "youtube";

export type YoutubeTranscriptProvider = "supadata" | "youtube-watch";

export type YoutubeCaptionTrack = {
  lang: string;
  kind: YoutubeCaptionTrackKind;
  source: YoutubeCaptionTrackSource;
};

export type YoutubeRawTranscriptSegment = {
  text: string;
  startMs: number;
  durationMs: number;
  lang: string;
  trackKind: YoutubeCaptionTrackKind;
};

export type YoutubeVideoSummaryRecord = {
  text: string;
  provider: "inference" | "local-transcript" | "summarize-cli" | "provider-fallback";
  model?: string;
  promptVersion: string;
  transcriptVersion?: string;
  createdAt: string;
  updatedAt?: string;
};

export type YoutubeVideoRecord = {
  id: string;
  videoId: string;
  url: string;
  title?: string;
  channelTitle?: string;
  publishedAt?: string;
  durationSec?: number;
  thumbnailUrl?: string;
  summary?: YoutubeVideoSummaryRecord;
  transcriptStatus: YoutubeTranscriptStatus;
  availableCaptionTracks?: YoutubeCaptionTrack[];
  sourceLang?: string;
  nativeTargetLangs?: string[];
  transcriptVersion?: string;
  transcriptProvider?: YoutubeTranscriptProvider;
  createdAt: string;
  updatedAt: string;
  errorMessage?: string;
};

export type YoutubeTranscriptSource = "youtube-manual" | "youtube-auto" | "asr" | "translation";

export type YoutubeTranscriptRecord = {
  id: string;
  videoId: string;
  lang: string;
  version: string;
  source: YoutubeTranscriptSource;
  segments: YoutubeSentenceTranscriptSegment[];
  segmentCount: number;
  createdAt: string;
  updatedAt: string;
};

export type YoutubeSentenceTranscriptSegment = {
  index: number;
  text: string;
  startMs: number;
  durationMs: number;
  endMs: number;
};

export type YoutubeTranscriptStatus = "missing" | "processing" | "ready" | "failed";

type YoutubeTranscriptStatusPayloadBase = {
  videoId: string;
  availableCaptionTracks: YoutubeCaptionTrack[];
  sourceLang?: string;
  nativeTargetLangs?: string[];
  transcriptVersion?: string;
  transcriptProvider?: YoutubeTranscriptProvider;
  canRetryTranscriptIngest?: boolean;
  createdAt?: string;
  updatedAt?: string;
  errorMessage?: string;
};

type YoutubeTranscriptReadyStatusPayload = YoutubeTranscriptStatusPayloadBase & {
  transcriptStatus: "ready";
  transcriptReady: true;
};

type YoutubeTranscriptMissingStatusPayload = YoutubeTranscriptStatusPayloadBase & {
  transcriptStatus: "missing";
  transcriptReady: false;
};

type YoutubeTranscriptProcessingStatusPayload = YoutubeTranscriptStatusPayloadBase & {
  transcriptStatus: "processing";
  transcriptReady: false;
};

type YoutubeTranscriptFailedStatusPayload = YoutubeTranscriptStatusPayloadBase & {
  transcriptStatus: "failed";
  transcriptReady: false;
};

export type YoutubeTranscriptStatusPayload =
  | YoutubeTranscriptReadyStatusPayload
  | YoutubeTranscriptMissingStatusPayload
  | YoutubeTranscriptProcessingStatusPayload
  | YoutubeTranscriptFailedStatusPayload;


export type YoutubeTranslationSegment = {
  index: number;
  text: string;
  startMs?: number;
  endMs?: number;
};

export type YoutubeTranslationRecord = {
  id: string;
  videoId: string;
  sourceLang: string;
  targetLang: string;
  transcriptVersion: string;
  segments: YoutubeTranslationSegment[];
  segmentCount: number;
  createdAt: string;
  updatedAt: string;
};

export type YoutubeHighlightItem = {
  id: string;
  title: string;
  quote: string;
  startMs: number;
  endMs: number;
  confidence?: number;
};

export type YoutubeHighlightRecord = {
  id: string;
  videoId: string;
  sourceLang: string;
  transcriptVersion: string;
  promptVersion: string;
  model: string;
  generationSource: "llm" | "local-fallback";
  items: YoutubeHighlightItem[];
  keywords?: string;
  createdAt: string;
  updatedAt: string;
};

import type { HighlightProfile } from "./highlights/profile-types";

export type YoutubeHighlightProfileRecord = {
  id: string;
  profile: HighlightProfile;
  version: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

export type YoutubeAnalysisStageStatus = "missing" | "ready" | "failed" | "stale";

export type YoutubeAnalysisStageDetail = {
  status: YoutubeAnalysisStageStatus;
  updatedAt?: string;
  count?: number;
  provider?: string;
  model?: string;
  canRefresh: boolean;
  canRetry: boolean;
  message?: string;
};

export type YoutubeAnalysisSnapshot = {
  videoId: string;
  video: YoutubeVideoRecord | null;
  status: YoutubeTranscriptStatusPayload;
  sourceTranscript: YoutubeTranscriptRecord | null;
  summary: YoutubeVideoSummaryRecord | null;
  translations: YoutubeTranslationRecord[];
  highlights: YoutubeHighlightRecord[];
  stages: {
    transcript: YoutubeAnalysisStageStatus;
    summary: YoutubeAnalysisStageStatus;
    translation: YoutubeAnalysisStageStatus;
    highlights: YoutubeAnalysisStageStatus;
  };
  stageDetails: {
    transcript: YoutubeAnalysisStageDetail;
    summary: YoutubeAnalysisStageDetail;
    translation: YoutubeAnalysisStageDetail;
    highlights: YoutubeAnalysisStageDetail;
  };
  diagnostics: {
    transcriptSegmentCount: number;
    translationCoveragePercent: number;
    highlightCount: number;
    summaryProvider?: string;
    summaryModel?: string;
    latestError?: string;
  };
};

export type YoutubeAnalysisSearchResult = {
  kind: "summary" | "transcript" | "translation" | "highlight";
  text: string;
  lang?: string;
  startMs?: number;
  endMs?: number;
  index?: number;
  title?: string;
};

export type YoutubeAnalysisSearchPayload = {
  videoId: string;
  query: string;
  results: YoutubeAnalysisSearchResult[];
};

export type YoutubeHighlightCandidateItem = {
  id: string;
  title: string;
  startMs: number;
  endMs: number;
  score: number;
  confidence: number;
  reasons: string[];
};

export type YoutubeHighlightCandidateRecord = {
  id: string;
  videoId: string;
  profileId: string;
  transcriptVersion: string;
  candidates: YoutubeHighlightCandidateItem[];
  createdAt: string;
  updatedAt: string;
};

export type YoutubeHighlightTimelineItem = {
  candidateId: string;
  title: string;
  startMs: number;
  endMs: number;
  enabled: boolean;
  order: number;
};

export type YoutubeHighlightTimelineRecord = {
  id: string;
  videoId: string;
  profileId: string;
  transcriptVersion: string;
  items: YoutubeHighlightTimelineItem[];
  createdAt: string;
  updatedAt: string;
};

export type LocalVideoRecord = {
  id: string;
  source: "local";
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  durationMs?: number;
  title: string;
  storagePath: string;
  transcriptStatus: "missing" | "ready" | "failed";
  version: number;
  createdAt: string;
  updatedAt: string;
};
