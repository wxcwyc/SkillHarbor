import { resolveContentProfile } from "./content-profiles";
import { runHighlightEngine, type HighlightCandidate } from "../youtube/highlights/engine";
import { refineCandidates, type RefinerLlmClient } from "../youtube/highlights/refiner";
import type { HighlightProfile } from "../youtube/highlights/profile-types";
import type {
  VideoAnalysisBundle,
  VideoEditClipRole,
  VideoEditPlan,
  VideoObjective,
  VideoSource,
} from "./types";

type BuildEditPlanOptions = {
  objective: VideoObjective;
  targetPlatform: VideoSource;
  keywords?: string;
  fallbackMode?: "uniform_summary";
};

function makeId() {
  return `edit_plan_${Math.random().toString(36).slice(2, 10)}`;
}

function aspectForPlatform(platform: VideoSource): "16:9" | "9:16" {
  return platform === "douyin" || platform === "tiktok" || platform === "xiaohongshu"
    ? "9:16"
    : "16:9";
}

function normalizeRole(role: string | undefined, index: number, count: number): VideoEditClipRole {
  if (role === "hook" || role === "proof" || role === "turning_point" || role === "payoff" || role === "cta" || role === "context") {
    return role;
  }
  if (index === 0) return "hook";
  if (index === count - 1) return "payoff";
  return "proof";
}

function splitKeywords(value: string | undefined) {
  return value?.split(/[，,、\s]+/).map((term) => term.trim()).filter(Boolean) ?? [];
}

function buildSignalProfile(
  bundle: VideoAnalysisBundle,
  options: BuildEditPlanOptions
): HighlightProfile | null {
  if (bundle.signals.length === 0) {
    return null;
  }

  const profile = resolveContentProfile(bundle.classification.contentType);
  const keywords = splitKeywords(options.keywords);
  const signalLabels = bundle.signals.flatMap((signal) => [
    ...(signal.labels ?? []),
    ...(signal.text ? splitKeywords(signal.text).slice(0, 8) : []),
  ]);
  const labels = [
    ...keywords,
    bundle.classification.contentType,
    ...(profile?.clipRoles ?? []),
    ...signalLabels,
  ];

  return {
    id: profile?.id ?? `content.${bundle.classification.contentType}.default`,
    name: profile?.name ?? "通用视频",
    scope: "video",
    genre: "game",
    gameTitle: null,
    priority: 1,
    classificationHints: {
      titleKeywords: labels,
      transcriptKeywords: labels,
      ocrKeywords: labels,
    },
    signals: {
      transcript: 0.28,
      metadata: 0.12,
      audioPeak: 0.24,
      silenceBreak: 0.18,
      subtitleDensity: 0.12,
      emotion: 0.18,
      sceneChange: 0.18,
      frameOcr: 0.24,
      hud: 0.16,
      commentsHeat: 0.08,
      manualMarkers: 1,
    },
    aiRefine: {
      enabled: true,
      topPercent: 100,
      maxCandidates: 8,
      tasks: ["rerank", "reason", "title"],
    },
    rules: [
      {
        id: "audio-peak",
        label: "音频峰值/强情绪点",
        when: { audioPeak: true },
        score: 0.84,
      },
      {
        id: "silence-break",
        label: "停顿后的信息爆点",
        when: { silenceBreak: true },
        score: 0.72,
      },
      {
        id: "scene-change",
        label: "画面切换/动作变化",
        when: { sceneChange: true },
        score: 0.7,
      },
      {
        id: "text-match",
        label: "文本/画面关键词命中",
        when: {
          transcriptAny: labels,
          ocrAny: labels,
          metadataAny: labels,
        },
        score: 0.82,
      },
    ],
    output: {
      targetCount: 5,
      minClipMs: 8_000,
      maxClipMs: 45_000,
      paddingBeforeMs: 3_500,
      paddingAfterMs: 5_000,
      mergeGapMs: 6_000,
    },
    highlightDefinition: [
      `Content type: ${bundle.classification.contentType}.`,
      `Objective: ${options.objective}.`,
      "Pick moments with clear hook, proof, payoff, or conversion value.",
      "Avoid low-value intro/outro or unsupported claims.",
    ].join(" "),
  };
}

function candidatesToClips(
  candidates: HighlightCandidate[],
  bundle: VideoAnalysisBundle,
  options: BuildEditPlanOptions
) {
  const profile = resolveContentProfile(bundle.classification.contentType);
  const roles = profile?.clipRoles.length ? profile.clipRoles : ["hook", "proof", "payoff"];
  return candidates.map((candidate, index) => ({
    id: `clip_${index + 1}`,
    sourceAssetId: bundle.assetId,
    startMs: candidate.startMs,
    endMs: candidate.endMs,
    title: "refinedTitle" in candidate && typeof candidate.refinedTitle === "string"
      ? candidate.refinedTitle
      : candidate.title,
    reason: [
      candidate.reasons.join(" / "),
      `signals: ${candidate.matchedSignals.map((signal) => signal.kind).join(", ")}`,
      "rerankedScore" in candidate && typeof candidate.rerankedScore === "number" ? "LLM reranked" : "",
    ].filter(Boolean).join(" | "),
    role: normalizeRole(roles[index], index, candidates.length),
    enabled: true,
  }));
}

function buildUniformClips(bundle: VideoAnalysisBundle) {
  const durationMs = bundle.metadata.durationMs ?? 60_000;
  const profile = resolveContentProfile(bundle.classification.contentType);
  const clipRoles = profile?.clipRoles.length ? profile.clipRoles : ["hook", "proof", "payoff"];
  const clipCount = Math.min(3, clipRoles.length);
  const segmentMs = Math.max(8_000, Math.floor(durationMs / (clipCount + 1)));

  return Array.from({ length: clipCount }, (_, index) => {
    const startMs = Math.max(0, segmentMs * index);
    const endMs = Math.min(durationMs, startMs + Math.min(30_000, segmentMs));
    return {
      id: `clip_${index + 1}`,
      sourceAssetId: bundle.assetId,
      startMs,
      endMs,
      title: `${profile?.name ?? "视频"}片段 ${index + 1}`,
      reason: `Matches ${clipRoles[index] ?? "highlight"} role for ${bundle.classification.contentType}`,
      role: normalizeRole(clipRoles[index], index, clipCount),
      enabled: true,
    };
  });
}

function buildPlanFromClips(
  bundle: VideoAnalysisBundle,
  options: BuildEditPlanOptions,
  clips: ReturnType<typeof buildUniformClips>,
  needsReviewReason?: VideoEditPlan["needsReviewReason"],
): VideoEditPlan {
  const profile = resolveContentProfile(bundle.classification.contentType);
  const riskNotes = [...bundle.riskSignals];
  if (bundle.classification.contentType === "seeding") {
    riskNotes.push("避免虚假功效、医疗金融夸大、虚假折扣或绝对化承诺。");
  }

  return {
    id: makeId(),
    assetId: bundle.assetId,
    status: needsReviewReason ? "needs_review" : "ready",
    needsReviewReason,
    objective: options.objective,
    targetPlatform: options.targetPlatform,
    contentType: bundle.classification.contentType,
    selectedProfileId: bundle.classification.selectedProfileId,
    clips,
    hook: options.keywords ? `围绕 ${options.keywords} 先给结论` : "先用最高价值片段建立注意力",
    storyline: profile?.operatingStructure ?? ["hook", "proof", "payoff"],
    captionPlan: ["用短句突出关键结论，避免遮挡主体画面。"],
    ctaPlan: ["使用合规 CTA，引导关注、收藏或查看完整内容。"],
    riskNotes,
    platformVariants: [
      {
        targetPlatform: options.targetPlatform,
        aspectRatio: aspectForPlatform(options.targetPlatform),
      },
    ],
    createdAt: new Date().toISOString(),
  };
}

export function buildVideoEditPlan(
  bundle: VideoAnalysisBundle,
  options: BuildEditPlanOptions
): VideoEditPlan {
  const signalProfile = buildSignalProfile(bundle, options);
  const signalCandidates = signalProfile ? runHighlightEngine(signalProfile, bundle.signals) : [];
  if (signalCandidates.length > 0) {
    return buildPlanFromClips(bundle, options, candidatesToClips(signalCandidates, bundle, options));
  }
  if (options.fallbackMode === "uniform_summary") {
    return buildPlanFromClips(bundle, options, buildUniformClips(bundle));
  }
  return buildPlanFromClips(bundle, options, [], "no_timed_candidates");
}

export async function buildVideoEditPlanWithRefinement(
  bundle: VideoAnalysisBundle,
  options: BuildEditPlanOptions,
  llmClient?: RefinerLlmClient
): Promise<VideoEditPlan> {
  const signalProfile = buildSignalProfile(bundle, options);
  const signalCandidates = signalProfile ? runHighlightEngine(signalProfile, bundle.signals) : [];
  if (!signalProfile || signalCandidates.length === 0) {
    return buildVideoEditPlan(bundle, options);
  }

  const refined = await refineCandidates(
    {
      videoId: bundle.assetId,
      profile: signalProfile,
      candidates: signalCandidates,
    },
    llmClient
  );
  return buildPlanFromClips(bundle, options, candidatesToClips(refined.candidates, bundle, options));
}
