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
  OutputLanguage,
  OutputNarrationVariant,
  OutputPlan,
  OutputPlanVersion,
  OutputTimelineClip,
  OutputTimelineV1,
  UpdateOutputPlanInput,
  UpdateOutputPlanVoiceoversInput,
  VoiceoverMode,
  VoiceoverStrategy,
} from "./types";

const STORE_PATH = videoOpsStorePath("output-plans.json");
const VERSION_STORE_PATH = videoOpsStorePath("output-plan-versions.json");
const plans = new Map<string, OutputPlan>();
const versions = new Map<string, OutputPlanVersion>();
let loaded = false;
const DEFAULT_VOICE = { language: "zh-CN" as const, voice: "alloy", speed: 1 };
const VOICEOVER_STATUSES = new Set(["queued", "generating", "ready", "failed", "degraded"]);
const VOICEOVER_MODES = new Set<VoiceoverMode>(["original", "commentary", "replacement"]);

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

function legacyVoiceoverStrategy(): VoiceoverStrategy {
  return {
    source: "system",
    version: "voiceover-policy-legacy",
    contentType: "unknown",
    objective: "growth",
    reason: "根据旧工程是否包含解说轨推断配音模式",
  };
}

function normalizeVoiceoverStrategy(value: unknown): VoiceoverStrategy {
  if (!value || typeof value !== "object") return legacyVoiceoverStrategy();
  const strategy = value as Partial<VoiceoverStrategy>;
  if (
    (strategy.source !== "system" && strategy.source !== "user_override")
    || typeof strategy.version !== "string"
    || typeof strategy.contentType !== "string"
    || typeof strategy.objective !== "string"
    || typeof strategy.reason !== "string"
  ) return legacyVoiceoverStrategy();
  return clone(strategy as VoiceoverStrategy);
}

function normalizeVoiceoverMode(value: unknown, hasNarration: boolean): VoiceoverMode {
  return typeof value === "string" && VOICEOVER_MODES.has(value as VoiceoverMode)
    ? value as VoiceoverMode
    : hasNarration ? "replacement" : "original";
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
      ...(Number.isFinite(record.durationMs) && Number(record.durationMs) > 0 ? { durationMs: Number(record.durationMs) } : {}),
      ...(Number.isFinite(record.playbackRate) && Number(record.playbackRate) > 0 ? { playbackRate: Number(record.playbackRate) } : {}),
      ...(Number.isFinite(record.startOffsetMs) && Number(record.startOffsetMs) >= 0 ? { startOffsetMs: Number(record.startOffsetMs) } : {}),
    };
  }
  if (rawStatus === "failed" || rawStatus === "degraded") {
    return typeof record.reason === "string" && record.reason.trim()
      ? { status: rawStatus, reason: record.reason.trim() }
      : { status: rawStatus };
  }
  if (rawStatus === "queued" || rawStatus === "generating") {
    return queuedVoiceover();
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

function publicationContentFingerprint(plan: Pick<
  OutputPlan,
  "activeLanguage" | "targetPlatform" | "angle" | "hypothesis" | "caption" | "riskNotes" | "timeline"
>) {
  return JSON.stringify({
    activeLanguage: plan.activeLanguage,
    targetPlatform: plan.targetPlatform,
    angle: plan.angle,
    hypothesis: plan.hypothesis,
    caption: plan.caption,
    riskNotes: sortedUnique(plan.riskNotes),
    clips: plan.timeline.clips.filter((clip) => clip.enabled).map((clip) => ({
      id: clip.id,
      startMs: clip.startMs,
      endMs: clip.endMs,
    })),
    narration: plan.timeline.narration.map((item) => ({
      id: item.id,
      text: item.text,
      startMs: item.startMs,
      endMs: item.endMs,
    })),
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
        ...(Number.isFinite(value.durationMs) && value.durationMs! > 0 ? { durationMs: value.durationMs } : {}),
        ...(Number.isFinite(value.playbackRate) && value.playbackRate! > 0 ? { playbackRate: value.playbackRate } : {}),
        ...(Number.isFinite(value.startOffsetMs) && value.startOffsetMs! >= 0 ? { startOffsetMs: value.startOffsetMs } : {}),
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
      fontSize: 46,
      effect: "outline",
      marginV: 72,
    },
  };
}

function languageKey(language: OutputLanguage) {
  return language.replace("-", "_");
}

function variantFromTimeline(
  timeline: OutputPlan["timeline"],
  language: OutputLanguage,
  narrationGeneration?: OutputPlan["narrationGeneration"],
): OutputNarrationVariant {
  return {
    language,
    narrationGeneration: narrationGeneration ? clone(narrationGeneration) : undefined,
    subtitles: clone(timeline.subtitles),
    narration: clone(timeline.narration),
    voice: normalizeVoice(timeline.audio.voice ?? { language }),
  };
}

function projectVariant(
  timeline: OutputPlan["timeline"],
  variant: OutputNarrationVariant,
): OutputPlan["timeline"] {
  let cursorMs = 0;
  const clipBounds = new Map<string, { startMs: number; endMs: number }>();
  for (const clip of timeline.clips) {
    if (!clip.enabled) continue;
    const startMs = cursorMs;
    cursorMs += Math.max(0, clip.endMs - clip.startMs);
    clipBounds.set(clip.id, { startMs, endMs: cursorMs });
  }
  const continuousNarrationEndMs = timeline.audio.voiceoverMode === "commentary"
    ? Math.round(cursorMs * 0.65)
    : cursorMs;
  const subtitles = variant.subtitles.map((item) => {
    const bounds = item.clipId ? clipBounds.get(item.clipId) : undefined;
    return bounds ? { ...clone(item), ...bounds } : clone(item);
  });
  const narration = variant.narration.map((item) => {
    const bounds = item.clipId ? clipBounds.get(item.clipId) : undefined;
    const nextBounds = bounds ?? (variant.narration.length === 1
      ? { startMs: 0, endMs: continuousNarrationEndMs }
      : null);
    if (!nextBounds) return clone(item);
    const timingChanged = item.startMs !== nextBounds.startMs || item.endMs !== nextBounds.endMs;
    return {
      ...clone(item),
      ...nextBounds,
      voiceover: timingChanged ? queuedVoiceover() : clone(item.voiceover),
    };
  });
  return {
    ...clone(timeline),
    subtitles,
    narration,
    audio: {
      ...clone(timeline.audio),
      voice: clone(variant.voice),
    },
  };
}

function campaignVariantToOutput(
  outputId: string,
  clips: OutputTimelineClip[],
  variant: NonNullable<NonNullable<CampaignPlan["outputs"][number]["narrationVariants"]>[OutputLanguage]>,
): OutputNarrationVariant {
  const narrationFailed = variant.narrationGeneration.status === "failed";
  const draftByCandidate = new Map(variant.narration.map((item) => [item.candidateId, item.text.trim()]));
  let outputCursorMs = 0;
  const subtitles: OutputNarrationVariant["subtitles"] = [];
  for (const clip of clips) {
    const startMs = outputCursorMs;
    const endMs = startMs + Math.max(0, clip.endMs - clip.startMs);
    outputCursorMs = endMs;
    const text = draftByCandidate.get(clip.candidateId) || (narrationFailed ? "" : clip.title);
    if (!text) continue;
    subtitles.push({
      id: `subtitle_${clip.id}_${languageKey(variant.language)}`,
      clipId: clip.id,
      startMs,
      endMs,
      text,
      stylePreset: "clean",
    });
  }
  const fullNarration = variant.fullNarration.trim()
    || variant.narration.map((item) => item.text.trim()).filter(Boolean).join("");
  return {
    language: variant.language,
    narrationGeneration: clone(variant.narrationGeneration),
    subtitles: narrationFailed ? [] : subtitles,
    narration: !narrationFailed && fullNarration
      ? [{
        id: `narration_full_${outputId}_${languageKey(variant.language)}`,
        startMs: 0,
        endMs: outputCursorMs,
        text: fullNarration,
        evidenceIds: unique(clips.flatMap((clip) => clip.evidenceIds)),
        voiceover: queuedVoiceover(),
      }]
      : [],
    voice: normalizeVoice(variant.voice),
  };
}

function defaultDelivery(record: Record<string, unknown>, targetPlatform: OutputPlan["targetPlatform"]): OutputPlan["delivery"] {
  const raw = record.delivery && typeof record.delivery === "object" ? record.delivery as Record<string, unknown> : {};
  const rawGeneration = raw.generation && typeof raw.generation === "object"
    ? raw.generation as Record<string, unknown>
    : null;
  const vertical = targetPlatform === "douyin" || targetPlatform === "tiktok" || targetPlatform === "xiaohongshu";
  return {
    title: String(raw.title ?? record.caption ?? record.hook ?? "待发布视频"),
    alternativeTitles: Array.isArray(raw.alternativeTitles)
      ? raw.alternativeTitles.filter((item): item is string => typeof item === "string")
      : [],
    coverText: String(raw.coverText ?? ""),
    description: String(raw.description ?? record.caption ?? ""),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((item): item is string => typeof item === "string") : [],
    pinnedComment: String(raw.pinnedComment ?? ""),
    missingInformation: Array.isArray(raw.missingInformation)
      ? raw.missingInformation.filter((item): item is string => typeof item === "string")
      : [],
    generation: rawGeneration && (
      rawGeneration.status === "pending"
      || rawGeneration.status === "succeeded"
      || rawGeneration.status === "failed"
      || rawGeneration.status === "stale"
    ) ? {
      status: rawGeneration.status,
      promptVersion: String(rawGeneration.promptVersion ?? "publication-legacy"),
      model: typeof rawGeneration.model === "string" ? rawGeneration.model : undefined,
      validationErrors: Array.isArray(rawGeneration.validationErrors)
        ? rawGeneration.validationErrors.flatMap((item) => {
            if (!item || typeof item !== "object") return [];
            const value = item as Record<string, unknown>;
            return typeof value.code === "string" && typeof value.message === "string"
              ? [{ code: value.code, message: value.message }]
              : [];
          })
        : [],
    } : undefined,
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
      materializedSegmentId: typeof clip.materializedSegmentId === "string"
        ? clip.materializedSegmentId
        : undefined,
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
  const subtitleStyleRecord = timelineRecord?.subtitleStyle
    && !Array.isArray(timelineRecord.subtitleStyle)
    && typeof timelineRecord.subtitleStyle === "object"
    ? timelineRecord.subtitleStyle as Record<string, unknown>
    : null;
  const timeline: OutputPlan["timeline"] = timelineRecord ? {
    schemaVersion: 1,
    clips,
    subtitles: Array.isArray(timelineRecord.subtitles) ? clone(timelineRecord.subtitles) as OutputPlan["timeline"]["subtitles"] : [],
    narration,
    audio: timelineRecord.audio && typeof timelineRecord.audio === "object"
      ? (() => {
        const rawAudio = clone(timelineRecord.audio) as Partial<OutputPlan["timeline"]["audio"]>;
        const voiceoverMode = normalizeVoiceoverMode(rawAudio.voiceoverMode, narration.length > 0);
        return {
          originalVolume: rawAudio.originalVolume ?? 1,
          voiceoverVolume: rawAudio.voiceoverVolume ?? (voiceoverMode === "original" ? 0 : 1),
          voiceoverMode,
          voiceoverStrategy: normalizeVoiceoverStrategy(rawAudio.voiceoverStrategy),
          voice: normalizeVoice(rawAudio.voice),
          bgm: rawAudio.bgm ?? null,
        };
      })()
      : {
        originalVolume: 1,
        voiceoverVolume: narration.length > 0 ? 1 : 0,
        voiceoverMode: narration.length > 0 ? "replacement" : "original",
        voiceoverStrategy: legacyVoiceoverStrategy(),
        voice: { language: "zh-CN", voice: "alloy", speed: 1 },
        bgm: null,
      },
    subtitleStyle: subtitleStyleRecord
      ? {
        preset: subtitleStyleRecord.preset === "emphasis" || subtitleStyleRecord.preset === "minimal"
          ? subtitleStyleRecord.preset
          : "clean",
        fontColor: typeof subtitleStyleRecord.fontColor === "string"
          ? subtitleStyleRecord.fontColor
          : "#FFFFFF",
        backgroundColor: typeof subtitleStyleRecord.backgroundColor === "string"
          ? subtitleStyleRecord.backgroundColor
          : "#000000",
        position: subtitleStyleRecord.position === "top" || subtitleStyleRecord.position === "center"
          ? subtitleStyleRecord.position
          : "bottom",
        fontSize: typeof subtitleStyleRecord.fontSize === "number"
          ? Math.max(24, Math.min(72, subtitleStyleRecord.fontSize))
          : 46,
        effect: subtitleStyleRecord.effect === "shadow"
          || subtitleStyleRecord.effect === "background"
          || subtitleStyleRecord.effect === "none"
          ? subtitleStyleRecord.effect
          : "outline",
        marginV: typeof subtitleStyleRecord.marginV === "number"
          ? Math.max(24, Math.min(240, subtitleStyleRecord.marginV))
          : 72,
      }
      : {
        preset: "clean",
        fontColor: "#FFFFFF",
        backgroundColor: "#000000",
        position: "bottom",
        fontSize: 46,
        effect: "outline",
        marginV: 72,
      },
  } : defaultTimeline(clips);
  const activeLanguage: OutputLanguage = record.activeLanguage === "en-US"
    ? "en-US"
    : timeline.audio.voice?.language === "en-US"
      ? "en-US"
      : "zh-CN";
  const rawVariants = record.narrationVariants && typeof record.narrationVariants === "object"
    ? record.narrationVariants as Partial<Record<OutputLanguage, OutputNarrationVariant>>
    : {};
  const narrationVariants: OutputPlan["narrationVariants"] = {};
  for (const language of ["zh-CN", "en-US"] as const) {
    const rawVariant = rawVariants[language];
    if (!rawVariant || typeof rawVariant !== "object") continue;
    narrationVariants[language] = {
      language,
      narrationGeneration: rawVariant.narrationGeneration ? clone(rawVariant.narrationGeneration) : undefined,
      subtitles: Array.isArray(rawVariant.subtitles) ? clone(rawVariant.subtitles) : [],
      narration: Array.isArray(rawVariant.narration)
        ? rawVariant.narration.map((item) => ({
          ...clone(item),
          voiceover: normalizeMigratedVoiceover(item.voiceover, String(record.id ?? "")),
        }))
        : [],
      voice: normalizeVoice(rawVariant.voice ?? { language }),
    };
  }
  if (!narrationVariants[activeLanguage]) {
    narrationVariants[activeLanguage] = variantFromTimeline(
      timeline,
      activeLanguage,
      record.narrationGeneration && typeof record.narrationGeneration === "object"
        ? clone(record.narrationGeneration) as OutputPlan["narrationGeneration"]
        : undefined,
    );
  }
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
    narrationGeneration: record.narrationGeneration && typeof record.narrationGeneration === "object"
      ? clone(record.narrationGeneration) as OutputPlan["narrationGeneration"]
      : undefined,
    activeLanguage,
    narrationVariants,
    timeline,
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
  if (!plan.narrationVariants[plan.activeLanguage]) throw new Error("Active narration language is unavailable");
  if (audio.voice?.language !== plan.activeLanguage) throw new Error("Active narration language does not match timeline voice");
  for (const language of ["zh-CN", "en-US"] as const) {
    const variant = plan.narrationVariants[language];
    if (!variant) continue;
    if (variant.language !== language || variant.voice.language !== language) throw new Error("Narration language variant is invalid");
    for (const subtitle of variant.subtitles) {
      if (!subtitle.text.trim() || subtitle.startMs < 0 || subtitle.endMs <= subtitle.startMs) throw new Error("Output subtitle is invalid");
      if (subtitle.clipId && !plan.timeline.clips.some((clip) => clip.id === subtitle.clipId)) throw new Error("Output subtitle clip is outside the plan boundary");
    }
    for (const narrationItem of variant.narration) {
      if (!narrationItem.text.trim() || narrationItem.startMs < 0 || narrationItem.endMs <= narrationItem.startMs) throw new Error("Output narration is invalid");
      if (!narrationItem.evidenceIds.length || narrationItem.evidenceIds.some((id) => !allowedEvidenceIds.has(id))) throw new Error("Output narration evidence is outside the plan boundary");
      validateVoiceover(narrationItem.voiceover, plan.id);
    }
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
    const narrationCues = output.voiceoverMode === "original" ? [] : output.narration ?? [];
    const draftByCandidate = new Map(narrationCues.map((item) => [item.candidateId, item.text.trim()]));
    const narrationFailed = output.narrationGeneration?.status === "failed";
    let outputCursorMs = 0;
    const subtitles: OutputPlan["timeline"]["subtitles"] = [];
    for (const clip of clips) {
      const startMs = outputCursorMs;
      const endMs = startMs + Math.max(0, clip.endMs - clip.startMs);
      outputCursorMs = endMs;
      const text = draftByCandidate.get(clip.candidateId) || (narrationFailed ? "" : clip.title);
      if (!text) continue;
      subtitles.push({
        id: `subtitle_${clip.id}`,
        clipId: clip.id,
        startMs,
        endMs,
        text,
        stylePreset: "clean",
      });
    }
    const fullNarration = output.fullNarration?.trim()
      || narrationCues.map((item) => item.text.trim()).filter(Boolean).join("");
    const narration: OutputPlan["timeline"]["narration"] = !narrationFailed && fullNarration
      ? [{
        id: `narration_full_${output.id}`,
        startMs: 0,
        endMs: outputCursorMs,
        text: fullNarration,
        evidenceIds: unique(clips.flatMap((clip) => clip.evidenceIds)),
        voiceover: queuedVoiceover(),
      }]
      : [];
    let timeline = defaultTimeline(clips);
    timeline.narration = narration;
    timeline.subtitles = narrationFailed ? [] : subtitles;
    timeline.audio.voice = output.voice ?? timeline.audio.voice;
    timeline.audio.voiceoverMode = output.voiceoverMode ?? (narration.length > 0 ? "replacement" : "original");
    timeline.audio.voiceoverStrategy = output.voiceoverStrategy
      ? clone(output.voiceoverStrategy)
      : legacyVoiceoverStrategy();
    timeline.audio.originalVolume = output.originalVolume ?? 1;
    timeline.audio.voiceoverVolume = output.voiceoverVolume
      ?? (timeline.audio.voiceoverMode === "original" ? 0 : 1);
    const activeLanguage: OutputLanguage = output.voice?.language === "en-US" ? "en-US" : "zh-CN";
    const narrationVariants: OutputPlan["narrationVariants"] = {};
    for (const language of ["zh-CN", "en-US"] as const) {
      const campaignVariant = output.narrationVariants?.[language];
      if (!campaignVariant) continue;
      narrationVariants[language] = campaignVariantToOutput(output.id, clips, campaignVariant);
    }
    if (!narrationVariants[activeLanguage]) {
      narrationVariants[activeLanguage] = variantFromTimeline(timeline, activeLanguage, output.narrationGeneration);
    }
    timeline = projectVariant(timeline, narrationVariants[activeLanguage]!);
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
      narrationGeneration: output.narrationGeneration
        ? structuredClone(output.narrationGeneration)
        : undefined,
      activeLanguage,
      narrationVariants,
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
  let timeline = clone(update.timeline ?? existing.timeline);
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
  const narrationVariants = clone(existing.narrationVariants);
  const currentGeneration = clone(update.narrationGeneration ?? existing.narrationGeneration);
  narrationVariants[existing.activeLanguage] = variantFromTimeline(
    timeline,
    existing.activeLanguage,
    currentGeneration,
  );
  const activeLanguage = update.activeLanguage ?? existing.activeLanguage;
  if (activeLanguage !== existing.activeLanguage) {
    const targetVariant = narrationVariants[activeLanguage];
    if (!targetVariant) throw new Error(`Narration language variant is unavailable: ${activeLanguage}`);
    timeline = projectVariant(timeline, targetVariant);
  }
  const activeGeneration = narrationVariants[activeLanguage]?.narrationGeneration;
  const publicationContentChanged = publicationContentFingerprint(existing)
    !== publicationContentFingerprint({
      activeLanguage,
      targetPlatform: update.targetPlatform ?? existing.targetPlatform,
      angle: update.angle ?? existing.angle,
      hypothesis: update.hypothesis ?? existing.hypothesis,
      caption: update.caption ?? existing.caption,
      riskNotes: update.riskNotes ?? existing.riskNotes,
      timeline,
    });
  const delivery = clone(update.delivery ?? existing.delivery);
  if (publicationContentChanged && delivery.generation) {
    delivery.generation = {
      ...delivery.generation,
      status: "stale",
      validationErrors: [],
    };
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
    narrationGeneration: activeGeneration ? clone(activeGeneration) : undefined,
    activeLanguage,
    narrationVariants,
    timeline,
    delivery,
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

  const updates = new Map(input.updates.map((item) => [item.narrationId, item]));
  const narrationLocations = new Map<string, {
    language: OutputLanguage;
    narration: NarrationItem;
    voice: NonNullable<OutputPlan["timeline"]["audio"]["voice"]>;
  }>();
  for (const language of ["zh-CN", "en-US"] as const) {
    const variant = existing.narrationVariants[language];
    if (!variant) continue;
    for (const narration of variant.narration) {
      narrationLocations.set(narration.id, { language, narration, voice: variant.voice });
    }
  }
  for (const update of input.updates) {
    const location = narrationLocations.get(update.narrationId);
    if (!location) throw new Error(`Narration id is outside the output plan boundary: ${update.narrationId}`);
    const currentFingerprint = createNarrationVoiceoverFingerprint(location.narration, location.voice);
    if (currentFingerprint !== update.expectedFingerprint) {
      throw new Error(`Narration voiceover fingerprint conflict: ${update.narrationId}`);
    }
    if (update.voiceover.status !== "queued" && update.voiceover.status !== "generating") {
      if (
        !update.expectedGenerationId
        || location.narration.voiceover?.status !== "generating"
        || location.narration.voiceover.generationId !== update.expectedGenerationId
      ) {
        throw new Error(`Narration voiceover generation conflict: ${update.narrationId}`);
      }
    }
    sanitizeServerVoiceoverUpdate(existing.id, update.voiceover);
  }

  const narrationVariants = clone(existing.narrationVariants);
  for (const language of ["zh-CN", "en-US"] as const) {
    const variant = narrationVariants[language];
    if (!variant) continue;
    variant.narration = variant.narration.map((item) => {
      const update = updates.get(item.id);
      if (!update) return item;
      return { ...item, voiceover: sanitizeServerVoiceoverUpdate(existing.id, update.voiceover) };
    });
  }
  const activeNarration = narrationVariants[existing.activeLanguage]?.narration
    ?? existing.timeline.narration;

  const updated: OutputPlan = {
    ...existing,
    timeline: {
      ...clone(existing.timeline),
      narration: clone(activeNarration),
    },
    narrationVariants,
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
