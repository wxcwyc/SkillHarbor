export type RenderAspectRatio = "16:9" | "9:16" | "1:1";
export type SubtitleRenderMode = "burn_in" | "sidecar";

export type RenderJob = {
  id: string;
  outputPlanId: string;
  outputPlanRevision: number;
  jobId: string;
  fingerprint: string;
  aspectRatio: RenderAspectRatio;
  subtitleMode: SubtitleRenderMode;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  stage: "queued" | "preparing" | "ffmpeg" | "inspect" | "completed" | "failed" | "cancelled";
  progress: number;
  retryable: boolean;
  artifactId?: string;
  artifactIds?: string[];
  error?: string;
  retryOf?: string;
  createdAt: string;
  updatedAt: string;
};

export type RenderArtifact = {
  id: string;
  kind: "video" | "subtitle";
  renderId: string;
  outputPlanId: string;
  outputPlanRevision: number;
  storagePath: string;
  mimeType: "video/mp4" | "application/x-subrip";
  sizeBytes: number;
  durationMs: number;
  width: number;
  height: number;
  createdAt: string;
};

export type RenderRequest = {
  outputPlanId: string;
  expectedRevision: number;
  aspectRatio: RenderAspectRatio;
  subtitleMode: SubtitleRenderMode;
};
