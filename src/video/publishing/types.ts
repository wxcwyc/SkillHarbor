export interface EncryptedSecret {
  version: 1;
  iv: string;
  ciphertext: string;
  tag: string;
}

export type YouTubeConnectionStatus =
  | "active"
  | "needs_reauth"
  | "revoked"
  | "error";

export type YouTubeConnectionErrorCategory =
  | "needs_reauth"
  | "revoked"
  | "quota"
  | "provider_error";

export type YouTubeConnectionDefaultPrivacyStatus =
  | "private"
  | "unlisted"
  | "public";

export type YouTubeConnectionDefaultScheduleMode = "immediate" | "future";

export interface YouTubeConnection {
  id: string;
  channelId: string;
  channelTitle: string;
  scopes: string[];
  encryptedRefreshToken: EncryptedSecret | null;
  accessTokenExpiresAt: string | null;
  status: YouTubeConnectionStatus;
  lastValidatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  defaultPrivacyStatus?: YouTubeConnectionDefaultPrivacyStatus;
  defaultScheduleMode?: YouTubeConnectionDefaultScheduleMode;
}

export interface YouTubeConnectionSummary {
  id: string;
  channelId: string;
  channelTitle: string;
  scopes: string[];
  status: YouTubeConnectionStatus;
  hasRefreshToken: boolean;
  lastValidatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  defaultPrivacyStatus: YouTubeConnectionDefaultPrivacyStatus;
  defaultScheduleMode: YouTubeConnectionDefaultScheduleMode;
}

export interface PublicationMetadataSnapshot {
  title: string;
  description: string;
  tags: string[];
  coverText: string;
  pinnedComment: string;
}

export interface PublicationStrategySnapshot {
  objective: string;
  strategy: string;
  targetAudience: string;
  contentType: string;
  entityId: string | null;
  entityName: string | null;
  segmentStructure: unknown;
  narration: string;
  cta?: string;
  titleAngle?: string;
  format: string;
  aspectRatio?: "16:9" | "9:16" | "1:1";
  enabledClipRoles?: string[];
  narrationStyle?: Record<string, unknown>;
  durationMs?: number;
  renderFingerprint?: string;
}

export type PublicationStatus =
  | "draft"
  | "queued"
  | "uploading"
  | "processing"
  | "published"
  | "failed"
  | "cancelled";

export interface Publication {
  id: string;
  outputPlanId: string;
  outputPlanRevision: number;
  renderArtifactId: string;
  renderArtifactFingerprint?: string;
  connectionId: string;
  platform: "youtube";
  metadataSnapshot: PublicationMetadataSnapshot;
  strategySnapshot: PublicationStrategySnapshot;
  privacyStatus: "private" | "unlisted" | "public";
  scheduledAt: string | null;
  publishedAt: string | null;
  providerVideoId: string | null;
  providerUrl: string | null;
  status: PublicationStatus;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export type PublishingJobStatus =
  | "queued"
  | "running"
  | "retry_wait"
  | "completed"
  | "failed"
  | "cancelled";

export interface PublishingJob {
  id: string;
  publicationId: string;
  kind: string;
  status: PublishingJobStatus;
  stage: string;
  progress: number;
  attempt: number;
  nextAttemptAt: string | null;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  resumableSessionUrl: string | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  retryable?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PerformanceWindow = "24h" | "72h" | "7d";

export interface PerformanceMetrics {
  views: number | null;
  engagedViews: number | null;
  averageViewDuration: number | null;
  averageViewPercentage: number | null;
  estimatedMinutesWatched: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  subscribersGained: number | null;
  subscribersLost: number | null;
}

export interface PerformanceSnapshot {
  id: string;
  publicationId: string;
  window: PerformanceWindow;
  capturedAt: string;
  dataThroughDate: string | null;
  status: "ready" | "data_pending" | "partial" | "failed";
  metrics: PerformanceMetrics;
  rawResponseRef: string | null;
}

export interface StrategyEvaluation {
  id: string;
  publicationId: string;
  snapshotWindow: PerformanceWindow;
  baselineScope: Record<string, unknown>;
  baselineSampleSize: number;
  dataQuality: Record<string, unknown>;
  objective: string;
  scores: Record<string, number | null>;
  deltas: Record<string, number | null>;
  components: Array<{
    metric: string;
    value: number | null;
    baseline: number | null;
    index: number | null;
    weight: number;
    availability:
      | "available"
      | "metric_unavailable"
      | "baseline_unavailable";
  }>;
  objectiveScore: number | null;
  limitations: string[];
  status: "descriptive" | "low_confidence" | "evaluable";
  finalized: boolean;
  createdAt: string;
}

export interface StrategyInsightScope {
  connectionId: string;
  platform: "youtube";
  objective: string;
  contentType: string;
  entityId: string | null;
  entityName: string | null;
  format: string;
  audience: string | null;
}

export type StrategyInsightStatus =
  | "proposed"
  | "accepted"
  | "rejected"
  | "superseded";

export type StrategyInsightVariable =
  | "duration"
  | "clip_structure"
  | "narration"
  | "cta"
  | "title_angle"
  | "description"
  | "tags"
  | "publish_time"
  | "format";

export interface StrategyInsightVariableChange {
  variable: StrategyInsightVariable;
  currentObservation: string;
  nextVideoChange: string;
}

export interface StrategyInsight {
  id: string;
  evaluationId: string;
  scope: StrategyInsightScope;
  finding: string;
  recommendation: string;
  variablesToChange: StrategyInsightVariableChange[];
  supportingPublicationIds: string[];
  confidence: number;
  confidenceExplanation: string;
  limitations: string[];
  status: StrategyInsightStatus;
  acceptedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
