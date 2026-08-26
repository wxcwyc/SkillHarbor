import { execFile as nodeExecFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";

import { getVideoAsset } from "../asset-store";
import { resolveClipMediaInput } from "../materialization/clip-media-input";
import { getMaterializedSegment } from "../materialization/store";
import type { ClipMediaInput, MaterializedSegment } from "../materialization/types";
import { narrationCaptions } from "../output-plan/captions";
import { getOutputPlan } from "../output-plan/store";
import type { OutputPlan } from "../output-plan/types";
import { videoOpsStorePath } from "../persistence";
import { getVideoOpsJob, updateVideoOpsJob } from "../job-store";
import { buildOutputPlanFfmpegRenderPlan } from "../../youtube/highlights/render-ffmpeg";
import { executeFfmpegRenderPlan } from "../../youtube/highlights/render-runner";
import { createRenderArtifact, createRenderJob, findRenderJobByFingerprint, getRenderJob, updateRenderJob } from "./store";
import type { RenderAspectRatio, RenderJob, RenderRequest, SubtitleRenderMode } from "./types";
import { recordVideoAuditEventSafe } from "../audit/store";
import { isSafePublicHttpsUrl } from "../research/registry";
import { createNarrationVoiceoverFingerprint, synthesizeNarrationVoiceover, type VoiceoverAdapter, type VoiceoverArtifact } from "../voiceover/service";

export type RenderExecutionInput = {
  renderId: string;
  outputPlan: OutputPlan;
  aspectRatio: RenderAspectRatio;
  subtitleMode: SubtitleRenderMode;
  sourcePathByAssetId: Record<string, string>;
  clipMediaInputByClipId: Record<string, ClipMediaInput>;
  workDir: string;
  outputPath: string;
  signal: AbortSignal;
};

type ArtifactInfo = { sizeBytes: number; durationMs: number; width: number; height: number };
type RenderServiceDeps = {
  schedule?: (task: () => Promise<void>) => void;
  resolveSourcePath?: (assetId: string) => string | undefined;
  resolveAsset?: (assetId: string) => { id: string; inputType: "url" | "upload"; storagePath?: string } | null;
  resolveMaterializedSegment?: (segmentId: string) => Promise<MaterializedSegment | null>;
  mediaExists?: (storagePath: string) => boolean;
  executeRender?: (input: RenderExecutionInput) => Promise<{ outputPath: string }>;
  inspectArtifact?: (path: string) => Promise<ArtifactInfo>;
  voiceoverAdapter?: VoiceoverAdapter;
};

const execFile = promisify(nodeExecFile);
const activeRenders = new Map<string, AbortController>();
export const RENDER_PIPELINE_VERSION = "clip-media-input-v1";

function isPrivateAddress(address: string) {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168) || a === 0;
  }
  const normalized = address.toLowerCase();
  return normalized === "::1" || normalized === "::" || normalized.startsWith("fc") || normalized.startsWith("fd") || /^fe[89ab]/.test(normalized);
}

async function assertSafeBgmSource(value: string) {
  if (!isSafePublicHttpsUrl(value)) throw new Error("Unsafe BGM source: only public HTTPS URLs are allowed");
  const url = new URL(value);
  const addresses = await lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error("Unsafe BGM source: hostname resolves to a private address");
  }
}

async function defaultInspectArtifact(path: string): Promise<ArtifactInfo> {
  const [file, probe] = await Promise.all([
    stat(path),
    execFile("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,duration", "-of", "json", path]),
  ]);
  const parsed = JSON.parse(probe.stdout) as { streams?: Array<{ width?: number; height?: number; duration?: string }> };
  const stream = parsed.streams?.[0];
  return { sizeBytes: file.size, durationMs: Math.round(Number(stream?.duration ?? 0) * 1000), width: Number(stream?.width ?? 0), height: Number(stream?.height ?? 0) };
}

async function defaultExecuteRender(input: RenderExecutionInput) {
  const plan = buildOutputPlanFfmpegRenderPlan(input);
  if (!plan.available) throw new Error(plan.reason);
  const result = await executeFfmpegRenderPlan(plan, {}, input.signal, (progress) => {
    updateRenderJob(input.renderId, {
      stage: "ffmpeg",
      progress: 0.25 + progress * 0.6,
    });
  });
  if (result.status !== "rendered") throw new Error(result.reason);
  return { outputPath: result.outputPath };
}

function fingerprint(request: RenderRequest, voiceoverKey: string) {
  return [
    RENDER_PIPELINE_VERSION,
    request.outputPlanId,
    request.expectedRevision,
    request.aspectRatio,
    request.subtitleMode,
    voiceoverKey,
  ].join(":");
}

function renderVoiceoverKey(outputPlan: OutputPlan, adapter?: VoiceoverAdapter) {
  if (outputPlan.timeline.audio.voiceoverMode === "original") return "none";
  const ready = outputPlan.timeline.narration
    .filter((item) => item.voiceover?.status === "ready" && item.voiceover.storagePath)
    .map((item) => ({
      fingerprint: createNarrationVoiceoverFingerprint(item, outputPlan.timeline.audio.voice),
      artifactId: item.voiceover!.artifactId,
      storagePath: item.voiceover!.storagePath,
    }));
  const missingCount = outputPlan.timeline.narration.length - ready.length;
  const provider = missingCount > 0 ? adapter?.id ?? (adapter ? "configured" : "unavailable") : "persisted";
  return ready.length > 0 ? JSON.stringify({ ready, provider }) : provider;
}

async function executeJob(renderId: string, deps: RenderServiceDeps) {
  const job = getRenderJob(renderId);
  if (!job || job.status === "cancelled") return;
  const outputPlan = getOutputPlan(job.outputPlanId);
  if (!outputPlan || outputPlan.revision !== job.outputPlanRevision) {
    updateRenderJob(renderId, { status: "failed", stage: "failed", retryable: true, error: "Output plan revision is no longer available" });
    return;
  }
  const controller = new AbortController();
  activeRenders.set(renderId, controller);
  if (getRenderJob(renderId)?.status === "cancelled") {
    activeRenders.delete(renderId);
    return;
  }
  try {
    updateRenderJob(renderId, { status: "running", stage: "preparing", progress: 0.1, retryable: false });
    const resolveSourcePath = deps.resolveSourcePath ?? ((assetId: string) => getVideoAsset(assetId)?.storagePath);
    const resolveAsset = deps.resolveAsset ?? getVideoAsset;
    const resolveMaterializedSegment = deps.resolveMaterializedSegment ?? getMaterializedSegment;
    const mediaExists = deps.mediaExists ?? existsSync;
    const sourcePathByAssetId: Record<string, string> = {};
    const clipMediaInputByClipId: Record<string, ClipMediaInput> = {};
    for (const clip of outputPlan.timeline.clips.filter((item) => item.enabled)) {
      const storedAsset = resolveAsset(clip.sourceAssetId);
      const isOnline = storedAsset?.inputType === "url" || Boolean(clip.materializedSegmentId);
      if (isOnline) {
        const segment = clip.materializedSegmentId
          ? await resolveMaterializedSegment(clip.materializedSegmentId)
          : null;
        if (segment?.storagePath && !mediaExists(segment.storagePath)) {
          throw new Error("segment_not_ready");
        }
        clipMediaInputByClipId[clip.id] = resolveClipMediaInput({
          clip,
          asset: { id: clip.sourceAssetId, inputType: "url" },
          segment: segment ?? undefined,
        });
        continue;
      }

      const sourcePath = resolveSourcePath(clip.sourceAssetId) ?? storedAsset?.storagePath;
      if (!sourcePath) throw new Error(`Missing source path for ${clip.sourceAssetId}`);
      sourcePathByAssetId[clip.sourceAssetId] = sourcePath;
      clipMediaInputByClipId[clip.id] = resolveClipMediaInput({
        clip,
        asset: { id: clip.sourceAssetId, inputType: "upload", storagePath: sourcePath },
      });
    }
    const workDir = videoOpsStorePath(join("media", "renders", renderId));
    const outputPath = join(workDir, "output.mp4");
    if (outputPlan.timeline.audio.bgm) await assertSafeBgmSource(outputPlan.timeline.audio.bgm.url);
    let voiceoverArtifacts: VoiceoverArtifact[] = [];
    const originalAudioOnly = outputPlan.timeline.audio.voiceoverMode === "original";
    let renderOutputPlan = originalAudioOnly
      ? { ...outputPlan, timeline: { ...outputPlan.timeline, narration: [], subtitles: [] } }
      : outputPlan;
    const enabledClipIds = new Set(outputPlan.timeline.clips.filter((clip) => clip.enabled).map((clip) => clip.id));
    const activeNarration = originalAudioOnly
      ? []
      : outputPlan.timeline.narration.filter((item) => !item.clipId || enabledClipIds.has(item.clipId));
    if (activeNarration.length > 0) {
      const missingNarration = activeNarration.filter((item) => item.voiceover?.status !== "ready" || !item.voiceover.storagePath);
      let degradedReason: string | undefined;
      const generatedById = new Map<string, OutputPlan["timeline"]["narration"][number]>();
      if (missingNarration.length > 0) {
        const voiceover = await synthesizeNarrationVoiceover({ outputPlan, narration: missingNarration, workDir }, deps.voiceoverAdapter);
        voiceoverArtifacts = voiceover.artifacts;
        degradedReason = voiceover.degradedReason;
        for (const item of voiceover.items) generatedById.set(item.id, item);
      }
      const narration = outputPlan.timeline.narration.map((item) => generatedById.get(item.id) ?? item);
      renderOutputPlan = { ...outputPlan, timeline: { ...outputPlan.timeline, narration } };
      const activeIds = new Set(activeNarration.map((item) => item.id));
      const statuses = narration.filter((item) => activeIds.has(item.id)).map((item) => item.voiceover?.status);
      updateRenderJob(renderId, {
        voiceoverStatus: statuses.every((status) => status === "ready") ? "ready" : statuses.some((status) => status === "failed") ? "failed" : "degraded",
        voiceoverReason: degradedReason,
      });
    }
    updateRenderJob(renderId, { stage: "ffmpeg", progress: 0.25 });
    const rendered = await (deps.executeRender ?? defaultExecuteRender)({ renderId, outputPlan: renderOutputPlan, aspectRatio: job.aspectRatio, subtitleMode: job.subtitleMode, sourcePathByAssetId, clipMediaInputByClipId, workDir, outputPath, signal: controller.signal });
    if (getRenderJob(renderId)?.status === "cancelled") return;
    updateRenderJob(renderId, { stage: "inspect", progress: 0.9 });
    const info = await (deps.inspectArtifact ?? defaultInspectArtifact)(rendered.outputPath);
    const subtitlePath = join(workDir, "subtitles.srt");
    const activeSubtitleCount = narrationCaptions(renderOutputPlan).filter((item) => !item.clipId || enabledClipIds.has(item.clipId)).length;
    const subtitleInfo = job.subtitleMode === "sidecar" && activeSubtitleCount
      ? await stat(subtitlePath)
      : null;
    await mkdir(workDir, { recursive: true });
    const deliveryPath = join(workDir, "delivery.json");
    const delivery = { ...outputPlan.delivery, aspectRatio: job.aspectRatio, subtitleMode: job.subtitleMode, outputPlanId: outputPlan.id, outputPlanRevision: outputPlan.revision };
    await writeFile(deliveryPath, JSON.stringify(delivery, null, 2), "utf8");
    const deliveryInfo = await stat(deliveryPath);
    if (getRenderJob(renderId)?.status === "cancelled") return;
    const artifact = createRenderArtifact({ kind: "video", renderId, outputPlanId: outputPlan.id, outputPlanRevision: outputPlan.revision, storagePath: rendered.outputPath, mimeType: "video/mp4", ...info });
    const artifactIds = [artifact.id];
    if (subtitleInfo) {
      const subtitle = createRenderArtifact({ kind: "subtitle", renderId, outputPlanId: outputPlan.id, outputPlanRevision: outputPlan.revision, storagePath: subtitlePath, mimeType: "application/x-subrip", sizeBytes: subtitleInfo.size, durationMs: info.durationMs, width: 0, height: 0 });
      artifactIds.push(subtitle.id);
    }
    for (const voiceoverArtifact of voiceoverArtifacts) {
      const voiceover = createRenderArtifact({
        kind: "voiceover", renderId, outputPlanId: outputPlan.id, outputPlanRevision: outputPlan.revision,
        storagePath: voiceoverArtifact.storagePath, mimeType: voiceoverArtifact.mimeType, sizeBytes: voiceoverArtifact.sizeBytes,
        durationMs: voiceoverArtifact.durationMs, width: 0, height: 0,
      });
      artifactIds.push(voiceover.id);
    }
    const deliveryArtifact = createRenderArtifact({
      kind: "delivery", renderId, outputPlanId: outputPlan.id, outputPlanRevision: outputPlan.revision,
      storagePath: deliveryPath, mimeType: "application/json", sizeBytes: deliveryInfo.size, durationMs: info.durationMs, width: 0, height: 0,
    });
    artifactIds.push(deliveryArtifact.id);
    updateRenderJob(renderId, { status: "completed", stage: "completed", progress: 1, artifactId: artifact.id, artifactIds, retryable: false, error: undefined });
    recordVideoAuditEventSafe({ action: "render.completed", status: "succeeded", jobId: outputPlan.jobId, outputPlanId: outputPlan.id, renderId, metadata: { revision: outputPlan.revision, aspectRatio: job.aspectRatio, artifactId: artifact.id, sizeBytes: artifact.sizeBytes } });
    const parent = getVideoOpsJob(outputPlan.jobId);
    if (parent) updateVideoOpsJob(parent.id, { status: "rendered", renderResultIds: [...parent.renderResultIds, artifact.id], lastError: undefined });
  } catch (error) {
    const current = getRenderJob(renderId);
    if (current?.status === "cancelled") return;
    updateRenderJob(renderId, { status: "failed", stage: current?.stage === "inspect" ? "inspect" : "ffmpeg", retryable: true, error: error instanceof Error ? error.message : "Video render failed" });
    recordVideoAuditEventSafe({ action: "render.failed", status: "failed", jobId: job.jobId, outputPlanId: job.outputPlanId, renderId, metadata: { stage: current?.stage, error: error instanceof Error ? error.message : "Video render failed" } });
    const parent = getVideoOpsJob(job.jobId);
    if (parent) updateVideoOpsJob(parent.id, { status: "failed", lastError: error instanceof Error ? error.message : "Video render failed" });
  } finally {
    activeRenders.delete(renderId);
  }
}

export function requestOutputPlanRender(request: RenderRequest, deps: RenderServiceDeps = {}): { job: RenderJob; reused: boolean } {
  const outputPlan = getOutputPlan(request.outputPlanId);
  if (!outputPlan) throw new Error("Output plan not found");
  if (outputPlan.status !== "active") throw new Error("Only active output plans can be rendered");
  if (outputPlan.revision !== request.expectedRevision) throw new Error(`Output plan revision conflict: expected ${request.expectedRevision}, current ${outputPlan.revision}`);
  if (!outputPlan.timeline.clips.some((clip) => clip.enabled)) throw new Error("Output plan has no enabled clips");
  const voiceoverKey = outputPlan.timeline.narration.length ? renderVoiceoverKey(outputPlan, deps.voiceoverAdapter) : "none";
  const key = fingerprint(request, voiceoverKey);
  const existing = findRenderJobByFingerprint(key);
  if (existing) return { job: existing, reused: true };
  const job = createRenderJob({ outputPlanId: outputPlan.id, outputPlanRevision: outputPlan.revision, jobId: outputPlan.jobId, fingerprint: key, aspectRatio: request.aspectRatio, subtitleMode: request.subtitleMode, status: "queued", stage: "queued", progress: 0, retryable: false });
  recordVideoAuditEventSafe({ action: "render.queued", status: "succeeded", jobId: outputPlan.jobId, outputPlanId: outputPlan.id, renderId: job.id, metadata: { revision: outputPlan.revision, aspectRatio: request.aspectRatio, subtitleMode: request.subtitleMode } });
  const parent = getVideoOpsJob(outputPlan.jobId);
  if (parent) updateVideoOpsJob(parent.id, { status: "rendering" });
  const task = () => executeJob(job.id, deps);
  (deps.schedule ?? ((callback) => { queueMicrotask(() => void callback()); }))(task);
  return { job, reused: false };
}

export function cancelRenderJob(id: string) {
  const job = getRenderJob(id);
  if (!job) return null;
  if (job.status !== "queued" && job.status !== "running") throw new Error("Only queued or running renders can be cancelled");
  const cancelled = updateRenderJob(id, { status: "cancelled", stage: "cancelled", retryable: true, error: "cancelled_by_user" });
  activeRenders.get(id)?.abort();
  recordVideoAuditEventSafe({ action: "render.cancelled", status: "user_action", jobId: job.jobId, outputPlanId: job.outputPlanId, renderId: id });
  return cancelled;
}

export function retryRenderJob(id: string, deps: RenderServiceDeps = {}) {
  const previous = getRenderJob(id);
  if (!previous) return null;
  if (previous.status !== "failed" && previous.status !== "cancelled") throw new Error("Only failed or cancelled renders can be retried");
  const result = requestOutputPlanRender({ outputPlanId: previous.outputPlanId, expectedRevision: previous.outputPlanRevision, aspectRatio: previous.aspectRatio, subtitleMode: previous.subtitleMode }, deps);
  return updateRenderJob(result.job.id, { retryOf: previous.id });
}
