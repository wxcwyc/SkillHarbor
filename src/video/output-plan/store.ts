import type { CampaignPlan } from "../campaign/types";
import { isAbsolute, relative, resolve } from "node:path";
import {
  VIDEOOPS_DATA_DIR,
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";
import { createNarrationVoiceoverFingerprint } from "../voiceover/service";
import type {
  NarrationItem,
  NarrationVoiceover,
  OutputPlan,
  OutputPlanVersion,
  OutputTimelineClip,
  UpdateOutputPlanInput,
  UpdateOutputPlanVoiceoversInput,
} from "./types";

const STORE_PATH = videoOpsStorePath("output-plans.json");
const VERSION_STORE_PATH = videoOpsStorePath("output-plan-versions.json");
const plans = new Map<string, OutputPlan>();
const versions = new Map<string, OutputPlanVersion>();
let loaded = false;
const DEFAULT_VOICE = { language: "zh-CN" as const, voice: "alloy", speed: 1 };
const VOICEOVER_STATUSES = new Set(["queued", "generating", "ready", "failed", "degraded"]);

function clone<T>(value: T): T {
  return structuredClone(value);
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function sortedUnique(values: string[]) {
  return unique(values).sort();
}

function queuedVoiceover(): NarrationVoiceover {
  return { status: "queued" };
}

function normalizeVoice(voice?: Partial<OutputPlan["timeline"]["audio"]["voice"]> | null) {
  const language = voice?.language;
  const voiceName = voice?.voice;
  const speed = voice?.speed;
  return {
    language: language === "en-US" ? "en-US" as const : "zh-CN" as const,
    voice: typeof voiceName === "string" && voiceName.trim() ? voiceName.trim() : DEFAULT_VOICE.voice,
    speed: Number.isFinite(speed) ? Number(speed) : DEFAULT_VOICE.speed,
  };
}

function voiceSettingsKey(voice?: Partial<OutputPlan["timeline"]["audio"]["voice"]> | null) {
  const normalized = normalizeVoice(voice);
  return `${normalized.language}\0${normalized.voice}\0${normalized.speed}`;
}

function isVoiceoverStoragePath(value: unknown, outputPlanId: string): value is string {
  if (typeof value !== "string" || !value.trim() || value.includes("\0")) return false;
  const root = resolve(VIDEOOPS_DATA_DIR, "media", "voiceovers", outputPlanId);
  const candidate = resolve(value);
  const child = relative(root, candidate);
  return Boolean(child) && !child.startsWith("..") && !isAbsolute(child);
}

function normalizeMigratedVoiceover(value: unknown, outputPlanId: string): NarrationVoiceover {
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const rawStatus = record.status;
  if (
    rawStatus === "ready" &&
    typeof record.artifactId === "string" &&
    record.artifactId.trim() &&
    isVoiceoverStoragePath(record.storagePath, outputPlanId)
  ) {
    return {
      status: "ready",
      artifactId: record.artifactId.trim(),
      storagePath: record.storagePath.trim(),
    };
  }
  if (rawStatus === "failed" || rawStatus === "degraded") {
    return typeof record.reason === "string" && record.reason.trim()
      ? { status: rawStatus, reason: record.reason.trim() }
      : { status: rawStatus };
  }
  return queuedVoiceover();
}

function validateVoiceover(voiceover: NarrationVoiceover | undefined, outputPlanId: string) {
  if (!voiceover) return;
  if (!VOICEOVER_STATUSES.has(voiceover.status)) throw new Error("Output narration voiceover status is invalid");
  if (voiceover.status === "generating" && !voiceover.generationId?.trim()) {
    throw new Error("Generating narration voiceover requires generationId");
  }
  if (voiceover.status === "ready" && (!voiceover.artifactId?.trim() || !isVoiceoverStoragePath(voiceover.storagePath, outputPlanId))) {
    throw new Error("Ready narration voiceover requires artifact metadata");
  }
}

function narrationContentFingerprint(narration: Pick<NarrationItem, "id" | "text" | "startMs" | "endMs" | "evidenceIds">) {
  return JSON.stringify({
    narrationId: narration.id,
    text: narration.text,
    startMs: narration.startMs,
    endMs: narration.endMs,
    evidenceIds: sortedUnique(narration.evidenceIds),
  });
}

function sanitizeServerVoiceoverUpdate(outputPlanId: string, value: NarrationVoiceover): NarrationVoiceover {
  switch (value.status) {
    case "queued":
      return { status: "queued" };
    case "generating":
      if (!value.generationId?.trim()) throw new Error("Generating narration voiceover requires generationId");
      return { status: "generating", generationId: value.generationId.trim() };
    case "failed":
    case "degraded":
      return typeof value.reason === "string" && value.reason.trim()
        ? { status: value.status, reason: value.reason.trim() }
        : { status: value.status };
    case "ready":
      if (!value.artifactId?.trim() || !isVoiceoverStoragePath(value.storagePath, outputPlanId)) {
        throw new Error("Ready narration voiceover requires valid artifactId and storagePath");
      }
      return {
        status: "ready",
        artifactId: value.artifactId.trim(),
        storagePath: value.storagePath.trim(),
        ...(typeof value.reason === "string" && value.reason.trim() ? { reason: value.reason.trim() } : {}),
      };
  }
}

function defaultTimeline(clips: OutputTimelineClip[] = []): OutputPlan["timeline"] {
  return {
    schemaVersion: 1,
    clips,
    subtitles: [],
    narration: [],
    audio: {
      originalVolume: 1,
      voiceoverVolume: 1,
      voice: { language: "zh-CN", voice: "alloy", speed: 1 },
      bgm: null,
    },
    subtitleStyle: {
      preset: "clean",
      fontColor: "#FFFFFF",
      backgroundColor: "#000000",
      position: "bottom",
    },
  };
}

function defaultDelivery(record: Record<string, unknown>, targetPlatform: OutputPlan["targetPlatform"]): OutputPlan["delivery"] {
  const raw = record.delivery && typeof record.delivery === "object" ? record.delivery as Record<string, unknown> : {};
  const vertical = targetPlatform === "douyin" || targetPlatform === "tiktok" || targetPlatform === "xiaohongshu";
  return {
    title: String(raw.title ?? record.caption ?? record.hook ?? "待发布视频"),
    description: String(raw.description ?? record.caption ?? ""),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((item): item is string => typeof item === "string") : [],
    aspectRatio: raw.aspectRatio === "16:9" || raw.aspectRatio === "1:1" || raw.aspectRatio === "9:16" ? raw.aspectRatio : vertical ? "9:16" : "16:9",
    subtitleMode: raw.subtitleMode === "sidecar" ? "sidecar" : "burn_in",
    publicationChecklist: Array.isArray(raw.publicationChecklist)
      ? raw.publicationChecklist.filter((item): item is string => typeof item === "string")
      : ["确认画面与音乐版权", "检查事实与平台合规", "确认标题、封面和发布时间"],
  };
}

export function migrateOutputPlan(value: unknown): OutputPlan {
  const record = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const rawTimeline = record.timeline;
  const timelineRecord = rawTimeline && !Array.isArray(rawTimeline) && typeof rawTimeline === "object"
    ? rawTimeline as Record<string, unknown>
    : null;
  const rawClips = Array.isArray(rawTimeline) ? rawTimeline : Array.isArray(timelineRecord?.clips) ? timelineRecord.clips : [];
  const clips = rawClips.map((item, index): OutputTimelineClip => {
    const clip = item as Record<string, unknown>;
    const candidateId = String(clip.candidateId ?? clip.id ?? `legacy_candidate_${index + 1}`);
    return {
      id: String(clip.id ?? candidateId),
      candidateId,
      sourceAssetId: String(clip.sourceAssetId ?? ""),
      videoPortraitId: String(clip.videoPortraitId ?? ""),
      portraitTimelineUnitIds: Array.isArray(clip.portraitTimelineUnitIds) ? clip.portraitTimelineUnitIds.filter((id): id is string => typeof id === "string") : [],
      evidenceIds: Array.isArray(clip.evidenceIds) ? clip.evidenceIds.filter((id): id is string => typeof id === "string") : [],
      startMs: Number(clip.startMs ?? 0),
      endMs: Number(clip.endMs ?? 0),
      role: String(clip.role ?? "context"),
      title: String(clip.title ?? `片段 ${index + 1}`),
      reason: String(clip.reason ?? ""),
      riskFlags: Array.isArray(clip.riskFlags) ? clip.riskFlags.filter((flag): flag is string => typeof flag === "string") : [],
      enabled: clip.enabled !== false,
    };
  });
  const timestamp = typeof record.updatedAt === "string" ? record.updatedAt : new Date().toISOString();
  const targetPlatform = (record.targetPlatform ?? "unknown") as OutputPlan["targetPlatform"];
  const narration = Array.isArray(timelineRecord?.narration) ? timelineRecord.narration.map((item, index) => {
    const value = item && typeof item === "object" ? item as Record<string, unknown> : {};
    return {
      id: String(value.id ?? `narration_${index + 1}`),
      clipId: typeof value.clipId === "string" ? value.clipId : undefined,
      startMs: Number(value.startMs ?? 0),
      endMs: Number(value.endMs ?? 0),
      text: String(value.text ?? ""),
      evidenceIds: Array.isArray(value.evidenceIds) ? value.evidenceIds.filter((id): id is string => typeof id === "string") : [],
      voiceover: normalizeMigratedVoiceover(value.voiceover, String(record.id ?? "")),
    };
  }) : [];
  return {
    id: String(record.id ?? ""),
    campaignId: String(record.campaignId ?? ""),
    campaignVersion: Number(record.campaignVersion ?? 1),
    jobId: String(record.jobId ?? ""),
    revision: Number(record.revision ?? 1),
    schemaVersion: 1,
    status: record.status === "deleted" || record.status === "stale" ? record.status : "active",
    sourceAssetIds: unique(Array.isArray(record.sourceAssetIds) ? record.sourceAssetIds.filter((id): id is string => typeof id === "string") : clips.map((clip) => clip.sourceAssetId)),
    angle: String(record.angle ?? ""),
    hypothesis: String(record.hypothesis ?? ""),
    targetPlatform,
    hook: String(record.hook ?? ""),
    storyline: Array.isArray(record.storyline) ? record.storyline.filter((item): item is string => typeof item === "string") : [],
    caption: String(record.caption ?? ""),
    cta: String(record.cta ?? ""),
    riskNotes: Array.isArray(record.riskNotes) ? record.riskNotes.filter((item): item is string => typeof item === "string") : [],
    diversityNotes: Array.isArray(record.diversityNotes) ? record.diversityNotes.filter((item): item is string => typeof item === "string") : [],
    timeline: timelineRecord ? {
      schemaVersion: 1,
      clips,
      subtitles: Array.isArray(timelineRecord.subtitles) ? clone(timelineRecord.subtitles) as OutputPlan["timeline"]["subtitles"] : [],
      narration,
      audio: timelineRecord.audio && typeof timelineRecord.audio === "object"
        ? (() => {
          const rawAudio = clone(timelineRecord.audio) as Partial<OutputPlan["timeline"]["audio"]>;
          return {
            originalVolume: rawAudio.originalVolume ?? 1,
            voiceoverVolume: rawAudio.voiceoverVolume ?? 1,
            voice: rawAudio.voice ?? { language: "zh-CN", voice: "alloy", speed: 1 },
            bgm: rawAudio.bgm ?? null,
          };
        })()
        : { originalVolume: 1, voiceoverVolume: 1, voice: { language: "zh-CN", voice: "alloy", speed: 1 }, bgm: null },
      subtitleStyle: timelineRecord.subtitleStyle && typeof timelineRecord.subtitleStyle === "object"
        ? clone(timelineRecord.subtitleStyle) as OutputPlan["timeline"]["subtitleStyle"]
        : { preset: "clean", fontColor: "#FFFFFF", backgroundColor: "#000000", position: "bottom" },
    } : defaultTimeline(clips),
    delivery: defaultDelivery(record, targetPlatform),
    createdAt: typeof record.createdAt === "string" ? record.createdAt : timestamp,
    updatedAt: timestamp,
  };
}

function validate(plan: OutputPlan) {
  if (!plan.id || !plan.campaignId || !plan.jobId) throw new Error("Output plan identity is required");
  if (plan.timeline.schemaVersion !== 1) throw new Error("Unsupported output timeline schema");
  for (const clip of plan.timeline.clips) {
    if (!plan.sourceAssetIds.includes(clip.sourceAssetId)) throw new Error("Output clip source asset is outside the plan boundary");
    if (!Number.isFinite(clip.startMs) || !Number.isFinite(clip.endMs) || clip.startMs < 0 || clip.endMs <= clip.startMs) throw new Error("Output clip time bounds are invalid");
  }
  for (const subtitle of plan.timeline.subtitles) {
    if (!subtitle.text.trim() || subtitle.startMs < 0 || subtitle.endMs <= subtitle.startMs) throw new Error("Output subtitle is invalid");
    if (subtitle.clipId && !plan.timeline.clips.some((clip) => clip.id === subtitle.clipId)) throw new Error("Output subtitle clip is outside the plan boundary");
  }
  const allowedEvidenceIds = new Set(plan.timeline.clips.flatMap((clip) => clip.evidenceIds));
  for (const narration of plan.timeline.narration) {
    if (!narration.text.trim() || narration.startMs < 0 || narration.endMs <= narration.startMs) throw new Error("Output narration is invalid");
    if (narration.clipId && !plan.timeline.clips.some((clip) => clip.id === narration.clipId)) throw new Error("Output narration clip is outside the plan boundary");
    if (!narration.evidenceIds.length || narration.evidenceIds.some((id) => !allowedEvidenceIds.has(id))) throw new Error("Output narration evidence is outside the plan boundary");
    validateVoiceover(narration.voiceover, plan.id);
  }
  const audio = plan.timeline.audio;
  if (audio.originalVolume < 0 || audio.originalVolume > 1) throw new Error("Original volume must be between 0 and 1");
  if (audio.voiceoverVolume < 0 || audio.voiceoverVolume > 1) throw new Error("Voiceover volume must be between 0 and 1");
  if (audio.voice && (!["zh-CN", "en-US"].includes(audio.voice.language) || !audio.voice.voice.trim() || audio.voice.speed < 0.5 || audio.voice.speed > 2)) {
    throw new Error("Voiceover settings are invalid");
  }
  if (audio.bgm && (audio.bgm.volume < 0 || audio.bgm.volume > 1 || audio.bgm.endMs <= audio.bgm.startMs)) throw new Error("BGM settings are invalid");
  if (!plan.delivery.title.trim() || !["16:9", "9:16", "1:1"].includes(plan.delivery.aspectRatio) || !["burn_in", "sidecar"].includes(plan.delivery.subtitleMode)) throw new Error("Output delivery metadata is invalid");
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  for (const value of Object.values(readJsonRecordFile<OutputPlan>(STORE_PATH))) {
    const plan = migrateOutputPlan(value);
    plans.set(plan.id, plan);
  }
  for (const version of Object.values(readJsonRecordFile<OutputPlanVersion>(VERSION_STORE_PATH))) versions.set(version.id, clone(version));
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries([...plans.entries()].map(([id, plan]) => [id, clone(plan)])));
  writeJsonRecordFile(VERSION_STORE_PATH, Object.fromEntries([...versions.entries()].map(([id, version]) => [id, clone(version)])));
}

export function createOutputPlansForCampaign(campaign: CampaignPlan) {
  ensureLoaded();
  const stored = campaign.outputs.map((output): OutputPlan => {
    const timestamp = new Date().toISOString();
    const clips = output.timeline.map((clip): OutputTimelineClip => ({
      ...clone(clip), id: clip.candidateId, enabled: true,
    }));
    const draftByCandidate = new Map((output.narration ?? []).map((item) => [item.candidateId, item.text.trim()]));
    let outputCursorMs = 0;
    const narration: OutputPlan["timeline"]["narration"] = [];
    for (const clip of clips) {
      const startMs = outputCursorMs;
      const endMs = startMs + Math.max(0, clip.endMs - clip.startMs);
      outputCursorMs = endMs;
      const text = draftByCandidate.get(clip.candidateId) || clip.title;
      narration.push({
        id: `narration_${clip.id}`,
        clipId: clip.id,
        startMs,
        endMs,
        text,
        evidenceIds: [...clip.evidenceIds],
        voiceover: queuedVoiceover(),
      });
    }
    const timeline = defaultTimeline(clips);
    timeline.narration = narration;
    timeline.audio.voice = output.voice ?? timeline.audio.voice;
    const plan: OutputPlan = {
      id: output.id,
      campaignId: campaign.id,
      campaignVersion: campaign.version,
      jobId: campaign.jobId,
      revision: 1,
      schemaVersion: 1,
      status: campaign.status === "stale" ? "stale" : "active",
      sourceAssetIds: unique(clips.map((clip) => clip.sourceAssetId)),
      angle: output.angle,
      hypothesis: output.hypothesis,
      targetPlatform: output.targetPlatform,
      hook: output.hook,
      storyline: [...output.storyline],
      caption: output.caption,
      cta: output.cta,
      riskNotes: [...output.riskNotes],
      diversityNotes: [...output.diversityNotes],
      timeline,
      delivery: defaultDelivery({ caption: output.caption, hook: output.hook }, output.targetPlatform),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    validate(plan);
    plans.set(plan.id, plan);
    return clone(plan);
  });
  persist();
  return stored;
}

export function getOutputPlan(id: string) {
  ensureLoaded();
  const plan = plans.get(id);
  return plan ? clone(plan) : null;
}

export function listOutputPlans(filter: { campaignId?: string; jobId?: string } = {}) {
  ensureLoaded();
  return [...plans.values()]
    .filter((plan) => !filter.campaignId || plan.campaignId === filter.campaignId)
    .filter((plan) => !filter.jobId || plan.jobId === filter.jobId)
    .filter((plan) => plan.status !== "deleted")
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .map(clone);
}

export function duplicateOutputPlan(id: string) {
  ensureLoaded();
  const existing = plans.get(id);
  if (!existing || existing.status === "deleted") return null;
  const timestamp = new Date().toISOString();
  const duplicate: OutputPlan = {
    ...clone(existing),
    id: `${existing.campaignId}_output_copy_${Math.random().toString(36).slice(2, 10)}`,
    revision: 1,
    status: "active",
    angle: `${existing.angle}（副本）`,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  validate(duplicate);
  plans.set(duplicate.id, duplicate);
  persist();
  return clone(duplicate);
}

export function deleteOutputPlan(id: string, expectedRevision: number) {
  ensureLoaded();
  const existing = plans.get(id);
  if (!existing) return null;
  if (existing.revision !== expectedRevision) throw new Error(`Output plan revision conflict: expected ${expectedRevision}, current ${existing.revision}`);
  if (existing.status !== "active") throw new Error("Only active output plans can be deleted");
  const deleted: OutputPlan = { ...existing, status: "deleted", revision: existing.revision + 1, updatedAt: new Date().toISOString() };
  plans.set(id, deleted);
  persist();
  return clone(deleted);
}

export function markOutputPlansStaleByCampaign(campaignId: string) {
  ensureLoaded();
  let changed = false;
  for (const [id, plan] of plans) {
    if (plan.campaignId !== campaignId || plan.status === "stale") continue;
    plans.set(id, { ...plan, status: "stale", updatedAt: new Date().toISOString() });
    changed = true;
  }
  if (changed) persist();
  return listOutputPlans({ campaignId });
}

export function updateOutputPlan(id: string, expectedRevision: number, update: UpdateOutputPlanInput) {
  ensureLoaded();
  const existing = plans.get(id);
  if (!existing) return null;
  if (existing.revision !== expectedRevision) throw new Error(`Output plan revision conflict: expected ${expectedRevision}, current ${existing.revision}`);
  if (existing.status !== "active") throw new Error("Only active output plans can be updated");
  const timeline = clone(update.timeline ?? existing.timeline);
  if (update.timeline) {
    const existingNarration = new Map(existing.timeline.narration.map((item) => [item.id, item]));
    const resetAllVoiceovers = voiceSettingsKey(existing.timeline.audio.voice) !== voiceSettingsKey(timeline.audio.voice);
    timeline.narration = timeline.narration.map((item) => {
      const previous = existingNarration.get(item.id);
      const unchanged = previous && narrationContentFingerprint(previous) === narrationContentFingerprint(item);
      return {
        ...item,
        voiceover: !resetAllVoiceovers && unchanged ? clone(previous.voiceover ?? queuedVoiceover()) : queuedVoiceover(),
      };
    });
  }
  const updated: OutputPlan = {
    ...existing,
    angle: update.angle ?? existing.angle,
    hypothesis: update.hypothesis ?? existing.hypothesis,
    targetPlatform: update.targetPlatform ?? existing.targetPlatform,
    hook: update.hook ?? existing.hook,
    storyline: clone(update.storyline ?? existing.storyline),
    caption: update.caption ?? existing.caption,
    cta: update.cta ?? existing.cta,
    riskNotes: clone(update.riskNotes ?? existing.riskNotes),
    diversityNotes: clone(update.diversityNotes ?? existing.diversityNotes),
    timeline,
    delivery: clone(update.delivery ?? existing.delivery),
    revision: existing.revision + 1,
    updatedAt: new Date().toISOString(),
  };
  validate(updated);
  plans.set(id, updated);
  persist();
  return clone(updated);
}

export function updateOutputPlanVoiceovers(id: string, input: UpdateOutputPlanVoiceoversInput) {
  ensureLoaded();
  const existing = plans.get(id);
  if (!existing) return null;
  if (existing.revision !== input.expectedRevision) throw new Error(`Output plan revision conflict: expected ${input.expectedRevision}, current ${existing.revision}`);
  if (existing.status !== "active") throw new Error("Only active output plans can be updated");

  const existingNarration = new Map(existing.timeline.narration.map((item) => [item.id, item]));
  const updates = new Map(input.updates.map((item) => [item.narrationId, item]));
  for (const update of input.updates) {
    const narration = existingNarration.get(update.narrationId);
    if (!narration) throw new Error(`Narration id is outside the output plan boundary: ${update.narrationId}`);
    const currentFingerprint = createNarrationVoiceoverFingerprint(narration, existing.timeline.audio.voice);
    if (currentFingerprint !== update.expectedFingerprint) {
      throw new Error(`Narration voiceover fingerprint conflict: ${update.narrationId}`);
    }
    if (update.voiceover.status !== "queued" && update.voiceover.status !== "generating") {
      if (!update.expectedGenerationId || narration.voiceover?.status !== "generating" || narration.voiceover.generationId !== update.expectedGenerationId) {
        throw new Error(`Narration voiceover generation conflict: ${update.narrationId}`);
      }
    }
    sanitizeServerVoiceoverUpdate(existing.id, update.voiceover);
  }

  const updatedNarration = existing.timeline.narration.map((item) => {
    const update = updates.get(item.id);
    if (!update) return clone(item);
    return { ...clone(item), voiceover: sanitizeServerVoiceoverUpdate(existing.id, update.voiceover) };
  });

  const updated: OutputPlan = {
    ...existing,
    timeline: {
      ...clone(existing.timeline),
      narration: updatedNarration,
    },
    updatedAt: new Date().toISOString(),
  };
  validate(updated);
  plans.set(id, updated);
  persist();
  return clone(updated);
}

export function createOutputPlanVersion(id: string, expectedRevision?: number) {
  ensureLoaded();
  const plan = plans.get(id);
  if (!plan) return null;
  if (expectedRevision !== undefined && plan.revision !== expectedRevision) throw new Error(`Output plan revision conflict: expected ${expectedRevision}, current ${plan.revision}`);
  const version = Math.max(0, ...[...versions.values()].filter((item) => item.outputPlanId === id).map((item) => item.version)) + 1;
  const record: OutputPlanVersion = {
    id: `output_plan_version_${Math.random().toString(36).slice(2, 10)}`,
    outputPlanId: id,
    version,
    revision: plan.revision,
    snapshot: clone(plan),
    createdAt: new Date().toISOString(),
  };
  versions.set(record.id, record);
  persist();
  return clone(record);
}

export function restoreOutputPlanVersion(id: string, versionId: string, expectedRevision: number) {
  ensureLoaded();
  const existing = plans.get(id);
  const version = versions.get(versionId);
  if (!existing || !version || version.outputPlanId !== id) return null;
  if (existing.revision !== expectedRevision) throw new Error(`Output plan revision conflict: expected ${expectedRevision}, current ${existing.revision}`);
  const restored: OutputPlan = {
    ...clone(version.snapshot),
    id,
    revision: existing.revision + 1,
    status: "active",
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString(),
  };
  validate(restored);
  plans.set(id, restored);
  persist();
  return clone(restored);
}

export function listOutputPlanVersions(outputPlanId: string) {
  ensureLoaded();
  return [...versions.values()].filter((version) => version.outputPlanId === outputPlanId).sort((left, right) => right.version - left.version).map(clone);
}

export function __resetOutputPlanStoreForTests() {
  plans.clear();
  versions.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
  removeJsonRecordFile(VERSION_STORE_PATH);
}
