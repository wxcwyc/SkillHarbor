import type { VoiceoverMode, VoiceoverStrategy } from "../output-plan/types";
import type { VideoContentType, VideoObjective } from "../types";

export const VOICEOVER_POLICY_VERSION = "voiceover-policy-v1";
export const VOICEOVER_MIN_CONTENT_CONFIDENCE = 0.6;

export type VoiceoverPolicyRecommendation = {
  mode: VoiceoverMode;
  voice: {
    language: "zh-CN" | "en-US";
    voice: string;
    speed: number;
  };
  originalVolume: number;
  voiceoverVolume: number;
  strategy: VoiceoverStrategy;
};

type PolicyDefaults = Omit<VoiceoverPolicyRecommendation, "strategy">;

const CONTENT_DEFAULTS: Record<VideoContentType, PolicyDefaults> = {
  game: recommendation("commentary", "coral", 1.05, 0.85, 0.9),
  short_drama: recommendation("original", "verse", 1, 1, 0),
  knowledge: recommendation("original", "sage", 0.95, 1, 0),
  tutorial: recommendation("original", "sage", 0.95, 1, 0),
  interview: recommendation("original", "cedar", 0.95, 1, 0),
  vlog: recommendation("original", "cedar", 1, 1, 0),
  seeding: recommendation("replacement", "nova", 1, 0.2, 1),
  product_review: recommendation("commentary", "nova", 1, 0.7, 0.95),
  local_life: recommendation("commentary", "coral", 1, 0.75, 0.9),
  unknown: recommendation("original", "alloy", 0.95, 1, 0),
};

function recommendation(
  mode: VoiceoverMode,
  voice: string,
  speed: number,
  originalVolume: number,
  voiceoverVolume: number,
): PolicyDefaults {
  return {
    mode,
    voice: { language: "zh-CN", voice, speed },
    originalVolume,
    voiceoverVolume,
  };
}

function withMode(defaults: PolicyDefaults, mode: VoiceoverMode): PolicyDefaults {
  if (mode === "original") {
    return { ...defaults, mode, originalVolume: 1, voiceoverVolume: 0 };
  }
  if (mode === "replacement") {
    return { ...defaults, mode, originalVolume: 0.2, voiceoverVolume: 1 };
  }
  return {
    ...defaults,
    mode,
    originalVolume: defaults.mode === "commentary" ? defaults.originalVolume : 0.7,
    voiceoverVolume: defaults.mode === "commentary" ? defaults.voiceoverVolume : 0.95,
  };
}

export function recommendVoiceoverPolicy(input: {
  contentType: VideoContentType;
  confidence: number;
  objective: VideoObjective;
  language?: "zh-CN" | "en-US";
  current?: VoiceoverPolicyRecommendation;
}): VoiceoverPolicyRecommendation {
  if (input.current?.strategy.source === "user_override") {
    return structuredClone(input.current);
  }

  const uncertain = input.contentType === "unknown"
    || !Number.isFinite(input.confidence)
    || input.confidence < VOICEOVER_MIN_CONTENT_CONFIDENCE;
  let defaults = structuredClone(CONTENT_DEFAULTS[uncertain ? "unknown" : input.contentType]);
  const reasons: string[] = [];

  if (uncertain) {
    reasons.push("内容类型未知或置信度不足，优先保留原声");
  } else {
    reasons.push(`根据 ${input.contentType} 内容类型推荐`);
    if (input.objective === "education") {
      defaults = withMode(defaults, "original");
      defaults.voice = { ...defaults.voice, voice: "sage", speed: 0.95 };
      reasons.push("教育目标优先保持讲解原声");
    } else if (
      input.objective === "entertainment"
      && (input.contentType === "game" || input.contentType === "local_life")
    ) {
      defaults.voice.speed = 1.05;
      reasons.push("娱乐目标使用稍快节奏");
    } else if (
      (input.objective === "conversion" || input.objective === "seeding")
      && input.contentType === "product_review"
    ) {
      defaults = withMode(defaults, "replacement");
      reasons.push("商业转化内容使用连续配音");
    } else if (input.objective === "brand" && defaults.mode === "replacement") {
      defaults = withMode(defaults, "commentary");
      reasons.push("品牌目标不默认替换人物声音");
    }
  }

  defaults.voice.language = input.language ?? "zh-CN";
  return {
    ...defaults,
    strategy: {
      source: "system",
      version: VOICEOVER_POLICY_VERSION,
      contentType: uncertain ? "unknown" : input.contentType,
      objective: input.objective,
      reason: reasons.join("；"),
    },
  };
}
