import type { VideoSource } from "../types";

export type CampaignTimelineClip = {
  candidateId: string;
  sourceAssetId: string;
  videoPortraitId: string;
  portraitTimelineUnitIds: string[];
  evidenceIds: string[];
  startMs: number;
  endMs: number;
  role: string;
  title: string;
  reason: string;
  riskFlags: string[];
};

export type CampaignOutputPlan = {
  id: string;
  angle: string;
  hypothesis: string;
  targetPlatform: VideoSource;
  durationTargetMs: number;
  timeline: CampaignTimelineClip[];
  hook: string;
  storyline: string[];
  narration?: Array<{
    candidateId: string;
    text: string;
  }>;
  voice?: {
    language: "zh-CN" | "en-US";
    voice: string;
    speed: number;
  };
  caption: string;
  cta: string;
  riskNotes: string[];
  diversityNotes: string[];
};

export type CampaignPlan = {
  id: string;
  jobId: string;
  version: number;
  status: "ready" | "needs_review" | "stale";
  needsReviewReason?: "no_timed_candidates" | "strategy_validation_failed";
  videoPortraitId: string;
  videoPortraitVersion: number;
  creativeBriefId: string;
  creativeBriefVersion: number;
  candidateIds: string[];
  outputs: CampaignOutputPlan[];
  generation: { mode: "llm" | "deterministic"; provider?: string; model?: string };
  degradedReasons: string[];
  staleReason?: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateCampaignPlanInput = Omit<CampaignPlan, "id" | "version" | "staleReason" | "createdAt" | "updatedAt">;
