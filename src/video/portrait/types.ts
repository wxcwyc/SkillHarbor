import type { VideoContentType } from "../types";

export type VideoPortraitStatus = "draft" | "needs_confirmation" | "confirmed" | "stale";
export type VideoPortraitValue = "knowledge" | "emotion" | "entertainment" | "practical" | "commercial";
export type VideoPortraitDegradedReason = "needs_review" | "no_semantic_evidence" | "no_timeline_evidence";

export type VideoPortraitTimelineUnit = {
  id: string;
  sourceAssetId: string;
  startMs: number;
  endMs: number;
  role: string;
  summary: string;
  valueSignals: VideoPortraitValue[];
  riskSignals: string[];
  evidenceIds: string[];
};

export type VideoPortraitClipOpportunity = {
  timelineUnitId: string;
  reason: string;
  score: number;
  evidenceIds: string[];
};

export type VideoPortrait = {
  id: string;
  jobId: string;
  version: number;
  status: VideoPortraitStatus;
  sourceAssetIds: string[];
  analysisBundleIds: string[];
  evidenceIds: string[];
  contentType: VideoContentType;
  summary: string;
  timelineUnits: VideoPortraitTimelineUnit[];
  valueMap: Record<VideoPortraitValue, number>;
  clipOpportunities: VideoPortraitClipOpportunity[];
  integrityConstraints: string[];
  riskBoundaries: string[];
  quality: number;
  degradedReasons: VideoPortraitDegradedReason[];
  missingContext: string[];
  createdAt: string;
  confirmedAt?: string;
};
