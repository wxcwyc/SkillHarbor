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
  outputCount: 1 | 2 | 3;
  durationRangeMs: { min: number; max: number };
  focusPoints: string[];
  reuseMode: "same_source";
  maxCrossOutputOverlap: number;
  requiredExpressions: string[];
  forbiddenExpressions: string[];
  tone: string;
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
  "id" | "version" | "status" | "confirmedBy" | "confirmedAt" | "staleReason" | "createdAt" | "updatedAt"
>;

export type UpdateCreativeBriefInput = Partial<Pick<
  CreativeBrief,
  "audience" | "objective" | "targetPlatforms" | "outputCount" | "durationRangeMs" |
  "focusPoints" | "maxCrossOutputOverlap" | "requiredExpressions" | "forbiddenExpressions" | "tone" | "cta"
>>;

export type CreateCreativeBriefRequest = {
  jobId: string;
  videoPortraitId: string;
  objective: VideoObjective;
  targetPlatforms: VideoSource[];
  outputCount?: 1 | 2 | 3;
  durationRangeMs?: { min: number; max: number };
  audience?: string;
  focusPoints?: string[];
  reuseMode?: "same_source";
  maxCrossOutputOverlap?: number;
  requiredExpressions?: string[];
  forbiddenExpressions?: string[];
  tone?: string;
  cta?: string;
};
