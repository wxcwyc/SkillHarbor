import type { VideoSource } from "../types";
import type { VoiceoverMode, VoiceoverStrategy } from "../output-plan/types";
import type { CampaignNarrationGeneration } from "./narration";

export type CampaignNarrationLanguage = "zh-CN" | "en-US";

export type CampaignNarrationVariant = {
  language: CampaignNarrationLanguage;
  narration: Array<{
    candidateId: string;
    text: string;
  }>;
  fullNarration: string;
  narrationGeneration: CampaignNarrationGeneration;
  voice: {
    language: CampaignNarrationLanguage;
    voice: string;
    speed: number;
  };
};

export type CampaignTimelineClip = {
  candidateId: string;
  sourceAssetId: string;
  materializedSegmentId?: string;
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
  fullNarration?: string;
  narrationGeneration?: CampaignNarrationGeneration;
  narrationVariants?: Partial<Record<CampaignNarrationLanguage, CampaignNarrationVariant>>;
  voice?: {
    language: CampaignNarrationLanguage;
    voice: string;
    speed: number;
  };
  voiceoverMode?: VoiceoverMode;
  voiceoverStrategy?: VoiceoverStrategy;
  originalVolume?: number;
  voiceoverVolume?: number;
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
  needsReviewReason?: "no_timed_candidates" | "strategy_validation_failed" | "narration_generation_failed";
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
