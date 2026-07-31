import type { HighlightSignal } from "../youtube/highlights/signals/types";
import type {
  VideoAnalysisClassificationCandidate,
  VideoAnalysisEntityCandidate,
  VideoAnalysisPartition,
  VideoAnalysisProviderVersions,
  VideoAnalysisQuality,
  VideoAnalysisStageCosts,
  VideoAnalysisTechnicalMetadata,
  VideoEventCandidate,
  VideoGlobalUnderstanding,
  VideoLocalEventObservation,
  VideoSemanticSegment,
  VideoTranscriptQuality,
  VideoTranscriptSegment,
} from "./analysis-types";

export const VIDEO_SOURCES = [
  "youtube",
  "bilibili",
  "tiktok",
  "douyin",
  "xiaohongshu",
  "shipinhao",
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
  metadataStatus?: VideoMetadataStatus;
  transcriptStatus?: VideoTranscriptStatus;
  mediaStatus?: VideoMediaStatus;
  capabilities?: VideoAssetCapabilities;
  warnings?: string[];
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

function hasAcquiredMetadata(asset: VideoAsset) {
  return (
    asset.title !== undefined ||
    asset.description !== undefined ||
    asset.author !== undefined ||
    asset.durationMs !== undefined ||
    asset.thumbnailUrl !== undefined
  );
}

function inferMetadataStatus(asset: VideoAsset): VideoMetadataStatus {
  if (asset.ingestStatus === "failed") {
    return "failed";
  }

  return hasAcquiredMetadata(asset) ? "ready" : "unavailable";
}

function inferTranscriptStatus(asset: VideoAsset): VideoTranscriptStatus {
  return asset.ingestStatus === "failed" ? "failed" : "unavailable";
}

function inferMediaStatus(asset: VideoAsset): VideoMediaStatus {
  if (asset.ingestStatus === "needs_upload") {
    return "needs_upload";
  }

  if (asset.ingestStatus === "failed") {
    return "failed";
  }

  if (asset.storagePath) {
    return "ready";
  }

  if (
    asset.source === "direct" &&
    (typeof asset.originalUrl === "string" ||
      typeof asset.platformMetadata?.playbackUrl === "string")
  ) {
    return "ready";
  }

  return "unavailable";
}

function normalizeWarnings(asset: VideoAsset) {
  const warnings = Array.isArray(asset.warnings)
    ? asset.warnings.filter((warning): warning is string => typeof warning === "string" && warning.trim().length > 0)
    : [];

  if (asset.lastError && !warnings.includes(asset.lastError)) {
    warnings.push(asset.lastError);
  }

  return warnings;
}

function hasMatchingCapabilities(
  asset: VideoAsset,
  metadataStatus: VideoMetadataStatus,
  transcriptStatus: VideoTranscriptStatus,
  mediaStatus: VideoMediaStatus,
) {
  return (
    asset.capabilities?.metadata === metadataStatus &&
    asset.capabilities?.transcript === transcriptStatus &&
    asset.capabilities?.media === mediaStatus
  );
}

function hasMatchingWarnings(asset: VideoAsset, warnings: string[]) {
  if (!asset.warnings) {
    return warnings.length === 0;
  }

  return (
    asset.warnings.length === warnings.length &&
    asset.warnings.every((warning, index) => warning === warnings[index])
  );
}

export function normalizeVideoAsset(asset: VideoAsset): VideoAsset {
  const metadataStatus =
    asset.metadataStatus ?? asset.capabilities?.metadata ?? inferMetadataStatus(asset);
  const transcriptStatus =
    asset.transcriptStatus ?? asset.capabilities?.transcript ?? inferTranscriptStatus(asset);
  const mediaStatus = asset.mediaStatus ?? asset.capabilities?.media ?? inferMediaStatus(asset);
  const warnings = normalizeWarnings(asset);
  const needsUpload = mediaStatus === "needs_upload";

  if (
    asset.metadataStatus === metadataStatus &&
    asset.transcriptStatus === transcriptStatus &&
    asset.mediaStatus === mediaStatus &&
    hasMatchingCapabilities(asset, metadataStatus, transcriptStatus, mediaStatus) &&
    hasMatchingWarnings(asset, warnings) &&
    asset.needsUpload === needsUpload
  ) {
    return asset;
  }

  return {
    ...asset,
    metadataStatus,
    transcriptStatus,
    mediaStatus,
    capabilities: {
      metadata: metadataStatus,
      transcript: transcriptStatus,
      media: mediaStatus,
    },
    warnings,
    needsUpload,
  };
}

export type VideoClassification = {
  contentType: VideoContentType;
  confidence: number;
  objective?: VideoObjective;
  reasons: string[];
  selectedProfileId?: string;
};

export type VideoAnalysisBundle = {
  id?: string;
  assetId: string;
  version?: number;
  pipelineVersion?: string;
  providerVersions?: VideoAnalysisProviderVersions;
  metadata: {
    title?: string;
    description?: string;
    durationMs?: number;
    source?: VideoSource;
  };
  technicalMetadata?: VideoAnalysisTechnicalMetadata;
  transcriptText?: string;
  transcriptSegments?: VideoTranscriptSegment[];
  transcriptQuality?: VideoTranscriptQuality;
  ocrText?: string[];
  visualSummary?: string;
  signals: HighlightSignal[];
  semanticSegments?: VideoSemanticSegment[];
  analysisPartitions?: VideoAnalysisPartition[];
  eventCandidates?: VideoEventCandidate[];
  localEventObservations?: VideoLocalEventObservation[];
  globalUnderstanding?: VideoGlobalUnderstanding;
  classification: VideoClassification;
  classificationCandidates?: VideoAnalysisClassificationCandidate<VideoContentType, VideoObjective>[];
  entityCandidates?: VideoAnalysisEntityCandidate[];
  riskSignals: string[];
  evidenceIds?: string[];
  quality?: VideoAnalysisQuality;
  degradedReasons?: string[];
  analysisPolicyVersion?: string;
  stageCosts?: VideoAnalysisStageCosts;
  totalCostUnits?: number;
  createdAt: string;
};

export type StoredVideoAnalysisBundle = VideoAnalysisBundle & {
  id: string;
  version: number;
  pipelineVersion: string;
  providerVersions: VideoAnalysisProviderVersions;
  technicalMetadata: VideoAnalysisTechnicalMetadata;
  transcriptSegments: VideoTranscriptSegment[];
  transcriptQuality: VideoTranscriptQuality;
  semanticSegments: VideoSemanticSegment[];
  classificationCandidates: VideoAnalysisClassificationCandidate<VideoContentType, VideoObjective>[];
  entityCandidates: VideoAnalysisEntityCandidate[];
  evidenceIds: string[];
  quality: VideoAnalysisQuality;
  degradedReasons: string[];
  analysisPolicyVersion: string;
  stageCosts: VideoAnalysisStageCosts;
  totalCostUnits: number;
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
  status: "ready" | "needs_review";
  needsReviewReason?: "no_timed_candidates";
  objective: VideoObjective;
  targetPlatform: VideoSource;
  contentType: VideoContentType;
  selectedProfileId?: string;
  sourcePortraitId?: string;
  sourcePortraitVersion?: number;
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
  | "portraiting"
  | "portrait_ready"
  | "portrait_confirmed"
  | "planned"
  | "rendering"
  | "rendered"
  | "failed";

export type VideoOpsJob = {
  id: string;
  analysisRunId?: string;
  sourceAssetIds: string[];
  objective?: VideoObjective;
  targetPlatform?: VideoSource;
  contentType?: VideoContentType;
  status: VideoOpsJobStatus;
  analysisBundleIds: string[];
  portraitIds?: string[];
  sliceIds?: string[];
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
