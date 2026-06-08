import { resolveContentProfile } from "./content-profiles";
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
};

function makeId() {
  return `edit_plan_${Math.random().toString(36).slice(2, 10)}`;
}

function aspectForPlatform(platform: VideoSource): "16:9" | "9:16" {
  return platform === "douyin" || platform === "tiktok" || platform === "xiaohongshu"
    ? "9:16"
    : "16:9";
}

export function buildVideoEditPlan(
  bundle: VideoAnalysisBundle,
  options: BuildEditPlanOptions
): VideoEditPlan {
  const durationMs = bundle.metadata.durationMs ?? 60_000;
  const profile = resolveContentProfile(bundle.classification.contentType);
  const clipRoles = profile?.clipRoles.length ? profile.clipRoles : ["hook", "proof", "payoff"];
  const clipCount = Math.min(3, clipRoles.length);
  const segmentMs = Math.max(8_000, Math.floor(durationMs / (clipCount + 1)));

  const clips = Array.from({ length: clipCount }, (_, index) => {
    const startMs = Math.max(0, segmentMs * index);
    const endMs = Math.min(durationMs, startMs + Math.min(30_000, segmentMs));
    const role: VideoEditClipRole =
      clipRoles[index] === "hook" ? "hook" : index === clipCount - 1 ? "payoff" : "proof";
    return {
      id: `clip_${index + 1}`,
      sourceAssetId: bundle.assetId,
      startMs,
      endMs,
      title: `${profile?.name ?? "视频"}片段 ${index + 1}`,
      reason: `Matches ${clipRoles[index] ?? "highlight"} role for ${bundle.classification.contentType}`,
      role,
      enabled: true,
    };
  });

  const riskNotes = [...bundle.riskSignals];
  if (bundle.classification.contentType === "seeding") {
    riskNotes.push("避免虚假功效、医疗金融夸大、虚假折扣或绝对化承诺。");
  }

  return {
    id: makeId(),
    assetId: bundle.assetId,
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
