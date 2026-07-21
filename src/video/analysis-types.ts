export type VideoAnalysisStageStatus = "pending" | "running" | "completed" | "skipped" | "degraded" | "failed";

export type VideoAnalysisStageMetrics = {
  status: VideoAnalysisStageStatus;
  reason?: string;
  inputSize: number;
  cacheHit: boolean;
  costUnits: number;
  provider?: string;
  providerVersion?: string;
};

export type VideoAnalysisStageCosts = Record<string, VideoAnalysisStageMetrics>;

export type VideoAnalysisProviderVersions = Record<string, string>;

export type VideoAnalysisTechnicalMetadata = Record<string, unknown>;

export type VideoTranscriptSegment = {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  speaker?: string;
  confidence?: number;
  source?: "transcript" | "asr" | "ocr" | "derived";
};

export type VideoTranscriptQualityLabel = "missing" | "poor" | "fair" | "good" | "excellent";

export type VideoTranscriptQuality = {
  score: number;
  label: VideoTranscriptQualityLabel;
  subtitleCoverage: number;
  provider?: string;
  trackKind?: "manual" | "auto" | "asr";
  language?: string;
  coverageRatio?: number;
  timestampPrecision?: "none" | "segment" | "word" | "frame";
  gapRanges?: Array<{
    startMs: number;
    endMs: number;
    reason?: string;
  }>;
  issueFlags: string[];
};

export type VideoSemanticEvidenceKind = "transcript" | "asr" | "frameOcr" | "visual";

export type VideoSemanticSegment = {
  id: string;
  startMs: number;
  endMs: number;
  summary: string;
  evidenceIds: string[];
  label?: string;
  eventType?: string;
  entities?: string[];
  outcome?: string;
  valueDimensions?: string[];
  recommendedUses?: Array<"hook" | "context" | "proof" | "payoff" | "transition">;
  avoidReasons?: string[];
  confidence?: number;
  evidenceKinds?: VideoSemanticEvidenceKind[];
};

export type VideoAnalysisClassificationCandidate<TContentType = string, TObjective = string> = {
  contentType: TContentType;
  confidence: number;
  objective?: TObjective;
  reasons: string[];
  selectedProfileId?: string;
};

export type VideoAnalysisEntityCandidate = {
  id: string;
  label: string;
  entityType: string;
  confidence: number;
  mentions: string[];
};

export type VideoAnalysisQualityLabel = "poor" | "fair" | "good" | "excellent";

export type VideoAnalysisQuality = {
  score: number;
  confidence: number;
  label: VideoAnalysisQualityLabel;
};
