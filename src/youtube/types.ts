export type YoutubeCaptionTrackKind = "manual" | "auto";

export type YoutubeCaptionTrackSource = "youtube";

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
  provider: "summarize-cli";
  promptVersion: string;
  createdAt: string;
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
  createdAt: string;
  updatedAt: string;
  errorMessage?: string;
};

export type YoutubeTranscriptSource = "youtube-manual" | "youtube-auto" | "asr";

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
  items: YoutubeHighlightItem[];
  createdAt: string;
  updatedAt: string;
};
