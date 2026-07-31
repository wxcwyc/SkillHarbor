import type { VideoObjective, VideoSource } from "../types";

export type CreativeBriefStatus = "needs_confirmation" | "confirmed" | "stale";
export type CreativeBriefStrategySource = "system_suggested" | "user_provided";

export type CreativeBrief = {
  id: string;
  jobId: string;
  version: number;
  videoPortraitId: string;
  videoPortraitVersion: number;
  status: CreativeBriefStatus;
  audience: string;
  objective: VideoObjective;
  targetPlatforms: VideoSource[];
  outputLanguage: "zh-CN" | "en-US";
  outputCount: 1 | 2 | 3;
  durationRangeMs: { min: number; max: number };
  focusPoints: string[];
  reuseMode: "same_source";
  maxCrossOutputOverlap: number;
  requiredExpressions: string[];
  forbiddenExpressions: string[];
  tone: string;
  accountPositioning?: string;
  operationStrategy?: string;
  strategyConnectionId?: string;
  strategyFormat?: string;
  appliedStrategyInsightIds: string[];
  strategyLearningSummary?: string;
  cta: string;
  strategySource: CreativeBriefStrategySource;
  suggestionVersion?: number;
  portraitUpdatedAt: string;
  confirmedBy?: string;
  confirmedAt?: string;
  staleReason?: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateCreativeBriefInput = Omit<
  CreativeBrief,
  "id" | "version" | "status" | "confirmedBy" | "confirmedAt" | "staleReason" | "createdAt" | "updatedAt" |
  "appliedStrategyInsightIds"
> & { appliedStrategyInsightIds?: string[] };

export type UpdateCreativeBriefInput = Partial<Pick<
  CreativeBrief,
  "audience" | "objective" | "targetPlatforms" | "outputCount" | "durationRangeMs" |
  "focusPoints" | "maxCrossOutputOverlap" | "requiredExpressions" | "forbiddenExpressions" | "tone" |
  "accountPositioning" | "operationStrategy" | "cta" | "outputLanguage"
>>;

export type CreateCreativeBriefRequest = {
  jobId: string;
  videoPortraitId: string;
  objective: VideoObjective;
  targetPlatforms: VideoSource[];
  outputLanguage?: "zh-CN" | "en-US";
  outputCount?: 1 | 2 | 3;
  durationRangeMs?: { min: number; max: number };
  audience?: string;
  focusPoints?: string[];
  reuseMode?: "same_source";
  maxCrossOutputOverlap?: number;
  requiredExpressions?: string[];
  forbiddenExpressions?: string[];
  tone?: string;
  accountPositioning?: string;
  operationStrategy?: string;
  cta?: string;
  strategyConnectionId?: string;
  strategyFormat?: string;
  strategyInsightIds?: string[];
};
