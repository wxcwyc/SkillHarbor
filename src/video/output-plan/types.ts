import type { VideoSource } from "../types";

export type OutputTimelineClip = {
  id: string;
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

export type OutputAudioSettings = {
  originalVolume: number;
  voiceoverVolume: number;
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
  };
};

export type OutputDeliveryMetadata = {
  title: string;
  description: string;
  tags: string[];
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
  timeline: OutputTimelineV1;
  delivery: OutputDeliveryMetadata;
  createdAt: string;
  updatedAt: string;
};

export type UpdateOutputPlanInput = Partial<Pick<
  OutputPlan,
  "angle" | "hypothesis" | "targetPlatform" | "hook" | "storyline" | "caption" | "cta" | "riskNotes" | "diversityNotes" | "timeline" | "delivery"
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
