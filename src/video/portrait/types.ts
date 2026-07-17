import type { VideoContentType } from "../types";
import type { EntityProfileType } from "../entities/types";

export type VideoPortraitStatus = "draft" | "needs_confirmation" | "confirmed" | "stale";

export type VideoPortraitTimelineUnit = {
  id: string;
  sourceAssetId: string;
  analysisBundleId: string;
  semanticSegmentIds: string[];
  startMs: number;
  endMs: number;
  role: string;
  summary: string;
  evidenceIds: string[];
  valueDimensions: string[];
  riskFlags: string[];
};

export type VideoPortraitValue = {
  dimension: string;
  score: number;
  evidenceIds: string[];
};

export type VideoPortraitClipOpportunity = {
  id: string;
  timelineUnitIds: string[];
  role: string;
  reason: string;
  evidenceIds: string[];
  score: number;
};

export type VideoPortraitQuality = {
  score: number;
  completeness: number;
  timedEvidenceCoverage: number;
};

export type VideoPortrait = {
  id: string;
  jobId: string;
  version: number;
  sourceAssetIds: string[];
  analysisBundleIds: string[];
  evidenceIds: string[];
  entityProfileIds: string[];
  status: VideoPortraitStatus;
  contentIdentity: {
    contentType: VideoContentType;
    entityName: string;
    entityType: EntityProfileType;
    confidence: number;
  };
  summary: string;
  structure: string[];
  timelineUnits: VideoPortraitTimelineUnit[];
  valueMap: VideoPortraitValue[];
  clipOpportunities: VideoPortraitClipOpportunity[];
  integrityConstraints: string[];
  risks: string[];
  quality: VideoPortraitQuality;
  degradedReasons: string[];
  missingContext: string[];
  riskBoundaries: Array<{ code: string; summary: string; evidenceIds: string[] }>;
  generation: { mode: "llm" | "deterministic"; provider?: string; model?: string };
  dependencySnapshot: {
    analyses: Array<{ id: string; version: number }>;
    evidence: Array<{ id: string; updatedAt: string; isActive: boolean; adoptionState: string }>;
    entities: Array<{ id: string; updatedAt: string }>;
    confirmations: Array<{ analysisId: string; updatedAt: string }>;
  };
  confirmedBy?: string;
  confirmedAt?: string;
  staleReason?: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateVideoPortraitInput = Omit<
  VideoPortrait,
  "id" | "version" | "createdAt" | "updatedAt" | "confirmedBy" | "confirmedAt" | "staleReason"
>;

export type UpdateVideoPortraitInput = Partial<Pick<
  VideoPortrait,
  "contentIdentity" | "summary" | "structure" | "timelineUnits" | "valueMap" | "clipOpportunities" |
  "integrityConstraints" | "risks" | "quality" | "degradedReasons" | "missingContext" | "riskBoundaries"
>>;
