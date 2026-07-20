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
  startMs: number;
  endMs: number;
  text: string;
  stylePreset: "clean" | "emphasis" | "minimal";
};

export type OutputAudioSettings = {
  originalVolume: number;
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
  audio: OutputAudioSettings;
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
  createdAt: string;
  updatedAt: string;
};

export type UpdateOutputPlanInput = Partial<Pick<
  OutputPlan,
  "angle" | "hypothesis" | "targetPlatform" | "hook" | "storyline" | "caption" | "cta" | "riskNotes" | "diversityNotes" | "timeline"
>>;

export type OutputPlanVersion = {
  id: string;
  outputPlanId: string;
  version: number;
  revision: number;
  snapshot: OutputPlan;
  createdAt: string;
};
