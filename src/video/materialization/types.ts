import type { VideoSource } from "../types";

export type MediaProtocol = "progressive" | "hls" | "dash";
export type MaterializationQuality = "720p" | "1080p";
export type MaterializedSegmentStatus =
  | "queued"
  | "resolving"
  | "fetching"
  | "normalizing"
  | "validating"
  | "ready"
  | "failed"
  | "cancelled";

export type MaterializationErrorCode =
  | "youtube_auth_required"
  | "cookie_file_unavailable"
  | "resolver_failed"
  | "media_unavailable"
  | "section_fetch_failed"
  | "video_stream_missing"
  | "audio_stream_missing"
  | "mux_failed"
  | "normalize_failed"
  | "duration_mismatch"
  | "content_alignment_failed"
  | "expired_media_url"
  | "policy_blocked";

export type ResolvedStream = {
  url: string;
  codec?: string;
  width?: number;
  height?: number;
  bitrate?: number;
};

export type ResolvedMedia = {
  source: VideoSource;
  sourceUrl: string;
  protocol: MediaProtocol;
  durationMs: number;
  videoStreams: ResolvedStream[];
  audioStreams: ResolvedStream[];
  expiresAt?: string;
  requestContextRef?: string;
};

export type OnlineMediaSourceAsset = {
  id: string;
  source: VideoSource;
  originalUrl: string;
};

export type OnlineMediaResolver = {
  source: VideoSource;
  version: string;
  resolve(asset: OnlineMediaSourceAsset): Promise<ResolvedMedia>;
};

export type MaterializedSegmentIdentity = {
  sourceAssetId: string;
  sourceRevision: string;
  sourceStartMs: number;
  sourceEndMs: number;
  quality: MaterializationQuality;
  normalizationProfile: string;
  resolverVersion: string;
};

export type MaterializedSegment = MaterializedSegmentIdentity & {
  id: string;
  fingerprint: string;
  status: MaterializedSegmentStatus;
  attempt: number;
  storagePath?: string;
  durationMs?: number;
  sizeBytes?: number;
  errorCode?: string;
  retryable?: boolean;
  startedAt?: string;
  heartbeatAt?: string;
  finishedAt?: string;
  lastAccessedAt?: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type MaterializationSliceSnapshot = {
  portraitSliceId: string;
  sourceAssetId: string;
  sourceStartMs: number;
  sourceEndMs: number;
  enabled: boolean;
  materializedSegmentId?: string;
};

export type MaterializationJob = {
  id: string;
  videoOpsJobId: string;
  portraitId: string;
  sliceSetRevision: string;
  slices: MaterializationSliceSnapshot[];
  status: "queued" | "running" | "ready" | "failed" | "cancelled";
  attempt: number;
  createdAt: string;
  updatedAt: string;
};

export type ClipMediaInput = {
  clipId: string;
  storagePath: string;
  sourceOriginMs: number;
  inputStartMs: number;
  inputEndMs: number;
};
