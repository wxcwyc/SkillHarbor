import { describe, expect, test } from "vitest";

import {
  recommendVoiceoverPolicy,
  type VoiceoverPolicyRecommendation,
} from "../../src/video/voiceover/policy";
import type { VideoContentType } from "../../src/video/types";

describe("voiceover policy", () => {
  test.each([
    ["game", "commentary", "coral", 1.05, 0.85, 0.9],
    ["short_drama", "original", "verse", 1, 1, 0],
    ["knowledge", "original", "sage", 0.95, 1, 0],
    ["tutorial", "original", "sage", 0.95, 1, 0],
    ["interview", "original", "cedar", 0.95, 1, 0],
    ["vlog", "original", "cedar", 1, 1, 0],
    ["seeding", "replacement", "nova", 1, 0.2, 1],
    ["product_review", "commentary", "nova", 1, 0.7, 0.95],
    ["local_life", "commentary", "coral", 1, 0.75, 0.9],
    ["unknown", "original", "alloy", 0.95, 1, 0],
  ] as const)("recommends the %s content defaults", (
    contentType,
    mode,
    voice,
    speed,
    originalVolume,
    voiceoverVolume,
  ) => {
    expect(recommendVoiceoverPolicy({
      contentType,
      confidence: 0.9,
      objective: "growth",
    })).toMatchObject({
      mode,
      voice: { language: "zh-CN", voice, speed },
      originalVolume,
      voiceoverVolume,
      strategy: { source: "system", contentType, objective: "growth" },
    });
  });

  test("applies only bounded objective modifiers", () => {
    expect(recommendVoiceoverPolicy({
      contentType: "game",
      confidence: 0.9,
      objective: "education",
    })).toMatchObject({
      mode: "original",
      voice: { voice: "sage", speed: 0.95 },
      originalVolume: 1,
      voiceoverVolume: 0,
    });
    expect(recommendVoiceoverPolicy({
      contentType: "local_life",
      confidence: 0.9,
      objective: "entertainment",
    }).voice.speed).toBe(1.05);
    expect(recommendVoiceoverPolicy({
      contentType: "product_review",
      confidence: 0.9,
      objective: "conversion",
    })).toMatchObject({ mode: "replacement", originalVolume: 0.2, voiceoverVolume: 1 });
    expect(recommendVoiceoverPolicy({
      contentType: "knowledge",
      confidence: 0.9,
      objective: "growth",
    }).mode).toBe("original");
    expect(recommendVoiceoverPolicy({
      contentType: "seeding",
      confidence: 0.9,
      objective: "brand",
    }).mode).toBe("commentary");
  });

  test.each([
    ["unknown" as VideoContentType, 0.99],
    ["game" as VideoContentType, 0.59],
  ])("keeps original audio for unknown or low-confidence content", (contentType, confidence) => {
    expect(recommendVoiceoverPolicy({
      contentType,
      confidence,
      objective: "conversion",
    })).toMatchObject({ mode: "original", originalVolume: 1, voiceoverVolume: 0 });
  });

  test("preserves a user override", () => {
    const override: VoiceoverPolicyRecommendation = {
      mode: "replacement",
      voice: { language: "zh-CN", voice: "marin", speed: 1.08 },
      originalVolume: 0.35,
      voiceoverVolume: 0.88,
      strategy: {
        source: "user_override",
        version: "voiceover-policy-v1",
        contentType: "tutorial",
        objective: "education",
        reason: "用户希望使用完整 AI 配音",
      },
    };

    expect(recommendVoiceoverPolicy({
      contentType: "game",
      confidence: 0.95,
      objective: "entertainment",
      current: override,
    })).toEqual(override);
  });
});
