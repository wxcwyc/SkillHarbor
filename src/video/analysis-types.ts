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

export type VideoUseScores = {
  highlight: number;
  hook: number;
  proof: number;
  payoff: number;
  conversion: number;
  context: number;
};

export type VideoSegmentIntelligence = {
  contentTags?: string[];
  eventTags?: string[];
  emotionTags?: string[];
  operationalTags?: string[];
  useScores?: VideoUseScores;
  bestUse?: string;
  notGoodFor?: string[];
  editHint?: string;
};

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
} & VideoSegmentIntelligence;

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

export type VideoAnalysisPartition = {
  id: string;
  startMs: number;
  endMs: number;
  overlapBeforeMs: number;
  overlapAfterMs: number;
  status: "pending" | "running" | "completed" | "failed";
};

export type VideoFrameCandidateReason =
  | "uniform"
  | "scene"
  | "motion"
  | "ocr"
  | "audio"
  | "asr_keyword";

export type VideoFrameCandidateScores = {
  scene?: number;
  perceptualChange?: number;
  motion?: number;
  ocrChange?: number;
  audio?: number;
  quality?: number;
};

export type VideoEventCandidate = {
  id: string;
  partitionId: string;
  startMs: number;
  peakMs: number;
  endMs: number;
  score: number;
  signalScores: VideoFrameCandidateScores;
  reasons: VideoFrameCandidateReason[];
  evidenceIds: [string, ...string[]];
};

export type VideoEventFrameRole = "before" | "start" | "peak" | "after" | "confirmation";

export type VideoEventFrameReference = {
  timestampMs: number;
  role: VideoEventFrameRole;
  evidenceIds: [string, ...string[]];
  frameHash?: string;
  cacheKey?: string;
};

export type VideoLocalEventObservation = {
  id: string;
  eventCandidateId: string;
  partitionId: string;
  startMs: number;
  peakMs: number;
  endMs: number;
  subject: string;
  action: string;
  result: string;
  evidenceIds: [string, ...string[]];
  frameReferences: VideoEventFrameReference[];
  confidence: number;
  uncertainty: string[];
  eventType?: string;
  valueDimensions?: string[];
  recommendedUses?: Array<"hook" | "context" | "proof" | "payoff" | "transition">;
  avoidReasons?: string[];
} & VideoSegmentIntelligence;

export type VideoGlobalUnderstanding = {
  status: "completed" | "needs_review";
  theme: string;
  contentStructure: string[];
  entities: string[];
  keyEventIds: [string, ...string[]];
  climaxEventId?: string;
  ending?: string;
  valueOpportunities: string[];
  missingContext: string[];
  risks: string[];
  evidenceIds: [string, ...string[]];
  confidence: number;
};
