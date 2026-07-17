import { describe, expect, test } from "vitest";

import {
  DEFAULT_CONTENT_PROFILES,
  resolveContentProfile,
} from "../../src/video/content-profiles";

describe("content profiles", () => {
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
});
