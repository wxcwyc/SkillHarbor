import type { VideoMetadataStatus, VideoSource, VideoTranscriptStatus, VideoMediaStatus } from "../types";

export type SourceMetadata = {
  title?: string;
  description?: string;
  author?: string;
  publishedAt?: string;
  durationMs?: number;
  thumbnailUrl?: string;
  platformMetadata?: Record<string, unknown>;
};

export type TimedTranscriptSegment = {
  text: string;
  startMs: number;
  endMs: number;
};

export type TimedTranscript = {
  lang: string;
  text: string;
  provider: string;
  segments: TimedTranscriptSegment[];
};

export type SourcePlayback = {
  kind: "iframe" | "direct" | "local";
  url: string;
};

export type SourceMedia = {
  localPath?: string;
  authorizedRemoteUrl?: string;
};

export type SourceAcquisitionCapabilities = {
  metadata: VideoMetadataStatus;
  transcript: VideoTranscriptStatus;
  media: VideoMediaStatus;
};

export type SourceAcquisitionRequest = {
  source: VideoSource;
  normalizedUrl: string;
  platformVideoId?: string;
  storagePath?: string;
  title?: string;
  description?: string;
  author?: string;
  publishedAt?: string;
  durationMs?: number;
  thumbnailUrl?: string;
  platformMetadata?: Record<string, unknown>;
};

export type SourceAcquisitionResult = {
  source: VideoSource;
  normalizedUrl: string;
  platformVideoId?: string;
  metadata?: SourceMetadata;
  transcript?: TimedTranscript;
  playback?: SourcePlayback;
  media?: SourceMedia;
  capabilities: SourceAcquisitionCapabilities;
  warnings: string[];
};

export type SourceAdapter = {
  source: VideoSource;
  acquire(input: SourceAcquisitionRequest): Promise<SourceAcquisitionResult>;
};

