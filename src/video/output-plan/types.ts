import type { VideoContentType, VideoObjective, VideoSource } from "../types";
import type { CampaignNarrationGeneration } from "../campaign/narration";

export type OutputLanguage = "zh-CN" | "en-US";

export type OutputTimelineClip = {
  id: string;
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
  enabled: boolean;
};

export type OutputSubtitle = {
  id: string;
  clipId?: string;
  startMs: number;
  endMs: number;
  text: string;
  stylePreset: "clean" | "emphasis" | "minimal";
};

export type NarrationVoiceoverStatus = "queued" | "generating" | "ready" | "failed" | "degraded";

export type NarrationVoiceover = {
  status: NarrationVoiceoverStatus;
  generationId?: string;
  artifactId?: string;
  storagePath?: string;
  durationMs?: number;
  playbackRate?: number;
  startOffsetMs?: number;
  reason?: string;
};

export type NarrationItem = {
  id: string;
  clipId?: string;
  startMs: number;
  endMs: number;
  text: string;
  evidenceIds: string[];
  voiceover?: NarrationVoiceover;
};

export type VoiceoverMode = "original" | "commentary" | "replacement";

export type VoiceoverStrategy = {
  source: "system" | "user_override";
  version: string;
  contentType: VideoContentType;
  objective: VideoObjective;
  reason: string;
};

export type OutputAudioSettings = {
  originalVolume: number;
  voiceoverVolume: number;
  voiceoverMode?: VoiceoverMode;
  voiceoverStrategy?: VoiceoverStrategy;
  voice?: {
    language: "zh-CN" | "en-US";
    voice: string;
    speed: number;
  };
  bgm: null | {
    url: string;
    volume: number;
    startMs: number;
    endMs: number;
    fadeInMs: number;
    fadeOutMs: number;
  };
};

export type OutputTimelineV1 = {
  schemaVersion: 1;
  clips: OutputTimelineClip[];
  subtitles: OutputSubtitle[];
  narration: NarrationItem[];
  audio: OutputAudioSettings;
  subtitleStyle?: {
    preset: "clean" | "emphasis" | "minimal";
    fontColor: string;
    backgroundColor: string;
    position: "top" | "center" | "bottom";
    fontSize?: number;
    effect?: "outline" | "shadow" | "background" | "none";
    marginV?: number;
  };
};

export type OutputNarrationVariant = {
  language: OutputLanguage;
  narrationGeneration?: CampaignNarrationGeneration;
  subtitles: OutputSubtitle[];
  narration: NarrationItem[];
  voice: NonNullable<OutputAudioSettings["voice"]>;
};

export type OutputDeliveryMetadata = {
  title: string;
  alternativeTitles?: string[];
  coverText?: string;
  description: string;
  tags: string[];
  pinnedComment?: string;
  missingInformation?: string[];
  generation?: {
    status: "pending" | "succeeded" | "failed" | "stale";
    promptVersion: string;
    model?: string;
    validationErrors: Array<{ code: string; message: string }>;
  };
  aspectRatio: "16:9" | "9:16" | "1:1";
  subtitleMode: "burn_in" | "sidecar";
  publicationChecklist: string[];
};

export type OutputPlan = {
  id: string;
  campaignId: string;
  campaignVersion: number;
  jobId: string;
  revision: number;
  schemaVersion: 1;
  status: "active" | "deleted" | "stale";
  sourceAssetIds: string[];
  angle: string;
  hypothesis: string;
  targetPlatform: VideoSource;
  hook: string;
  storyline: string[];
  caption: string;
  cta: string;
  riskNotes: string[];
  diversityNotes: string[];
  narrationGeneration?: CampaignNarrationGeneration;
  activeLanguage: OutputLanguage;
  narrationVariants: Partial<Record<OutputLanguage, OutputNarrationVariant>>;
  timeline: OutputTimelineV1;
  delivery: OutputDeliveryMetadata;
  createdAt: string;
  updatedAt: string;
};

export type UpdateOutputPlanInput = Partial<Pick<
  OutputPlan,
  "angle" | "hypothesis" | "targetPlatform" | "hook" | "storyline" | "caption" | "cta" | "riskNotes" | "diversityNotes" | "narrationGeneration" | "activeLanguage" | "timeline" | "delivery"
>>;

export type OutputPlanVersion = {
  id: string;
  outputPlanId: string;
  version: number;
  revision: number;
  snapshot: OutputPlan;
  createdAt: string;
};

export type UpdateOutputPlanVoiceoversInput = {
  expectedRevision: number;
  updates: Array<{
    narrationId: string;
    expectedFingerprint: string;
    expectedGenerationId?: string;
    voiceover: NarrationVoiceover;
  }>;
};
