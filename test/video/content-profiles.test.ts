import { describe, expect, test } from "vitest";

import {
  DEFAULT_CONTENT_PROFILES,
  resolveContentProfile,
} from "../../src/video/content-profiles";

describe("content profiles", () => {
  test("keeps gameplay recognition guidance separate from observed video facts", () => {
    const profile = resolveContentProfile("game");

    expect(profile?.portrait).toMatchObject({
      recommendedRecognition: expect.arrayContaining(["战斗冲突", "受击危机", "反杀"]),
      disabledRecognition: expect.arrayContaining(["纯风景空镜", "长时间菜单", "无结果操作"]),
      uiSignals: expect.arrayContaining(["damage_numbers", "boss_health_bar", "loot_popup"]),
      misclassificationBoundaries: expect.arrayContaining(["不适合用作开头", "不适合紧张战斗场景"]),
    });
  });

  test("contains first-wave operating profiles", () => {
    expect(DEFAULT_CONTENT_PROFILES.map((profile) => profile.contentType)).toEqual(
      expect.arrayContaining([
        "game",
        "short_drama",
        "seeding",
        "knowledge",
        "local_life",
        "tutorial",
        "product_review",
        "interview",
        "vlog",
      ])
    );
  });

  test("resolves profile by content type", () => {
    expect(resolveContentProfile("short_drama")?.id).toBe("content.short_drama.default");
  });

  test("game profile points to existing game profile family", () => {
    expect(resolveContentProfile("game")?.baseProfileIds).toContain("genre.fps.default");
  });

  test("every profile provides bounded portrait guidance", () => {
    for (const profile of DEFAULT_CONTENT_PROFILES) {
      expect(profile.portrait.entityTypes.length).toBeGreaterThan(0);
      expect(profile.portrait.structureHints.length).toBeGreaterThan(0);
      expect(profile.portrait.timelineUnitRoles.length).toBeGreaterThan(0);
      expect(profile.portrait.valueDimensions.length).toBeGreaterThan(0);
      expect(profile.portrait.integrityConstraints.length).toBeGreaterThan(0);
      expect(profile.portrait.riskRules.length).toBeGreaterThan(0);
    }
  });

  test("every profile provides a content-specific slicing execution profile", () => {
    for (const profile of DEFAULT_CONTENT_PROFILES) {
      expect(profile.slicing.genre).toBe(profile.contentType);
      expect(profile.slicing.roles.length).toBeGreaterThan(0);
      expect(profile.slicing.signalWeights.transcript).toBeGreaterThanOrEqual(0);
      expect(profile.slicing.boundary.minClipMs).toBeGreaterThan(0);
      expect(profile.slicing.boundary.maxClipMs).toBeGreaterThanOrEqual(profile.slicing.boundary.minClipMs);
      expect(profile.slicing.objectiveWeights.growth).toBeTruthy();
      expect(profile.slicing.riskRules.length).toBeGreaterThan(0);
      expect(profile.slicing.platformConstraints.douyin?.aspectRatio).toBe("9:16");
    }
  });

  test("does not classify non-game slicing profiles as game", () => {
    expect(resolveContentProfile("knowledge")?.slicing.genre).toBe("knowledge");
    expect(resolveContentProfile("product_review")?.slicing.genre).toBe("product_review");
  });

  test("uses content-specific low-cost event recall weights", () => {
    const game = resolveContentProfile("game")!;
    const product = resolveContentProfile("seeding")!;

    expect(game.slicing.eventSignalWeights.motion).toBeGreaterThan(game.slicing.eventSignalWeights.quality);
    expect(game.slicing.eventSignalWeights.audio).toBeGreaterThan(product.slicing.eventSignalWeights.audio);
    expect(product.slicing.eventSignalWeights.quality).toBeGreaterThan(game.slicing.eventSignalWeights.quality);
    expect(product.slicing.eventSignalWeights.ocr).toBeGreaterThanOrEqual(product.slicing.eventSignalWeights.motion);
  });
});
