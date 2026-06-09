import type { HighlightSignal } from "../youtube/highlights/signals/types";

export const VIDEO_SOURCES = [
  "youtube",
  "bilibili",
  "tiktok",
  "douyin",
  "xiaohongshu",
  "direct",
  "local",
  "unknown",
] as const;

export type VideoSource = (typeof VIDEO_SOURCES)[number];

export type VideoInputType = "url" | "upload";

export type VideoIngestStatus = "pending" | "ready" | "needs_upload" | "failed";

export type VideoContentType =
  | "game"
  | "short_drama"
  | "knowledge"
  | "seeding"
  | "local_life"
  | "tutorial"
  | "product_review"
  | "interview"
  | "vlog"
  | "unknown";

export type VideoObjective =
  | "growth"
  | "conversion"
  | "seeding"
  | "education"
  | "entertainment"
  | "brand";

export type VideoAsset = {
  id: string;
  source: VideoSource;
  inputType: VideoInputType;
  ingestStatus: VideoIngestStatus;
  needsUpload: boolean;
  originalUrl?: string;
  storagePath?: string;
  platformVideoId?: string;
  title?: string;
  description?: string;
  author?: string;
  durationMs?: number;
  thumbnailUrl?: string;
  platformMetadata?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
};

export type VideoClassification = {
  contentType: VideoContentType;
  confidence: number;
  objective?: VideoObjective;
  reasons: string[];
  selectedProfileId?: string;
};

export type VideoAnalysisBundle = {
  assetId: string;
  metadata: {
    title?: string;
    description?: string;
    durationMs?: number;
    source?: VideoSource;
  };
  transcriptText?: string;
  ocrText?: string[];
  visualSummary?: string;
  signals: HighlightSignal[];
  classification: VideoClassification;
  riskSignals: string[];
  createdAt: string;
};

export type VideoEditClipRole =
  | "hook"
  | "proof"
  | "turning_point"
  | "payoff"
  | "cta"
  | "context";

export type VideoEditClip = {
  id: string;
  sourceAssetId: string;
  startMs: number;
  endMs: number;
  title: string;
  reason: string;
  role: VideoEditClipRole;
  enabled: boolean;
};

export type VideoPlatformVariant = {
  targetPlatform: VideoSource;
  aspectRatio: "16:9" | "9:16" | "1:1";
  title?: string;
  captions?: string[];
  cta?: string;
};

export type VideoEditPlan = {
  id: string;
  assetId: string;
  objective: VideoObjective;
  targetPlatform: VideoSource;
  contentType: VideoContentType;
  selectedProfileId?: string;
  clips: VideoEditClip[];
  hook: string;
  storyline: string[];
  captionPlan: string[];
  ctaPlan: string[];
  riskNotes: string[];
  platformVariants: VideoPlatformVariant[];
  createdAt: string;
};
