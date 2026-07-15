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

export type VideoCapabilityStatus = "pending" | "ready" | "needs_upload" | "unavailable" | "failed";

export type VideoMetadataStatus = Exclude<VideoCapabilityStatus, "needs_upload">;

export type VideoTranscriptStatus = Exclude<VideoCapabilityStatus, "needs_upload">;

export type VideoMediaStatus = VideoCapabilityStatus;

export type VideoAssetCapabilities = {
  metadata: VideoMetadataStatus;
  transcript: VideoTranscriptStatus;
  media: VideoMediaStatus;
};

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

export type VideoReuseScope = "asset" | "domain" | "global";

export type VideoAsset = {
  id: string;
  source: VideoSource;
  inputType: VideoInputType;
  ingestStatus: VideoIngestStatus;
  capabilities?: VideoAssetCapabilities;
  needsUpload: boolean;
  contentType?: VideoContentType;
  domainKey?: string;
  domainLabel?: string;
  reuseScope?: VideoReuseScope;
  tags?: string[];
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

export type VideoOpsJobStatus =
  | "pending"
  | "analyzing"
  | "analyzed"
  | "planned"
  | "rendering"
  | "rendered"
  | "failed";

export type VideoOpsJob = {
  id: string;
  sourceAssetIds: string[];
  objective: VideoObjective;
  targetPlatform: VideoSource;
  contentType: VideoContentType;
  status: VideoOpsJobStatus;
  analysisBundleIds: string[];
  clipAssetIds: string[];
  planIds: string[];
  renderResultIds: string[];
  createdAt: string;
  updatedAt: string;
  lastError?: string;
};

export type ClipAsset = {
  id: string;
  sourceAssetId: string;
  generatedFromJobId?: string;
  sourcePlanId?: string;
  startMs: number;
  endMs: number;
  title: string;
  role: VideoEditClipRole;
  contentType: VideoContentType;
  objective: VideoObjective;
  targetPlatform: VideoSource;
  domainKey?: string;
  domainLabel?: string;
  reuseScope?: VideoReuseScope;
  tags?: string[];
  reason: string;
  evidence: string[];
  hookScore: number;
  proofScore: number;
  payoffScore: number;
  conversionScore: number;
  riskScore: number;
  usedInPlanIds: string[];
  createdAt: string;
  updatedAt: string;
};
