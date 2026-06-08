import { describe, expect, test } from "vitest";

import { DEFAULT_HIGHLIGHT_PROFILES } from "../../../src/youtube/highlights/default-profiles";
import { resolveHighlightProfile } from "../../../src/youtube/highlights/profile-resolver";

const fpsProfile = DEFAULT_HIGHLIGHT_PROFILES.find((profile) => profile.id === "genre.fps.default")!;
const mobaProfile = DEFAULT_HIGHLIGHT_PROFILES.find((profile) => profile.id === "genre.moba.default")!;
const genericGameProfile = DEFAULT_HIGHLIGHT_PROFILES.find((profile) => profile.id === "genre.game.default")!;
const genericVideoProfile = DEFAULT_HIGHLIGHT_PROFILES.find((profile) => profile.id === "video.generic.default")!;

describe("highlight profile resolver", () => {
  test("prefers video-level override over all other candidates", () => {
    const resolved = resolveHighlightProfile({
      profiles: DEFAULT_HIGHLIGHT_PROFILES,
      videoOverrideProfileId: fpsProfile.id,
      channelDefaultProfileId: mobaProfile.id,
      classifierRecommendation: {
        recommendedProfileId: genericGameProfile.id,
        confidence: 0.95
      },
      genericVideoFallbackProfileId: genericVideoProfile.id
    });

    expect(resolved.profile.id).toBe(fpsProfile.id);
    expect(resolved.reason).toBe("video-override");
  });

  test("uses channel or project default before classifier recommendation", () => {
    const resolved = resolveHighlightProfile({
      profiles: DEFAULT_HIGHLIGHT_PROFILES,
      channelDefaultProfileId: mobaProfile.id,
      classifierRecommendation: {
        recommendedProfileId: fpsProfile.id,
        confidence: 0.95
      },
      genericVideoFallbackProfileId: genericVideoProfile.id
    });

    expect(resolved.profile.id).toBe(mobaProfile.id);
    expect(resolved.reason).toBe("channel-default");
  });

  test("uses specific game profile before genre profile", () => {
    const gameProfile = {
      ...fpsProfile,
      id: "game.valorant.default",
      scope: "game" as const,
      gameTitle: "Valorant",
      priority: 200
    };
    const resolved = resolveHighlightProfile({
      profiles: [...DEFAULT_HIGHLIGHT_PROFILES, gameProfile],
      gameTitle: "Valorant",
      genre: "fps",
      genericVideoFallbackProfileId: genericVideoProfile.id
    });

    expect(resolved.profile.id).toBe("game.valorant.default");
    expect(resolved.reason).toBe("game-profile");
  });

  test("uses genre profile before classifier recommendation", () => {
    const resolved = resolveHighlightProfile({
      profiles: DEFAULT_HIGHLIGHT_PROFILES,
      genre: "moba",
      classifierRecommendation: {
        recommendedProfileId: fpsProfile.id,
        confidence: 0.95
      },
      genericVideoFallbackProfileId: genericVideoProfile.id
    });

    expect(resolved.profile.id).toBe(mobaProfile.id);
    expect(resolved.reason).toBe("genre-profile");
  });

  test("uses high-confidence classifier recommendation when no explicit match exists", () => {
    const resolved = resolveHighlightProfile({
      profiles: DEFAULT_HIGHLIGHT_PROFILES,
      classifierRecommendation: {
        recommendedProfileId: fpsProfile.id,
        confidence: 0.9
      },
      genericVideoFallbackProfileId: genericVideoProfile.id
    });

    expect(resolved.profile.id).toBe(fpsProfile.id);
    expect(resolved.reason).toBe("classifier-recommendation");
  });

  test("falls back to generic game before generic video when classifier is uncertain", () => {
    const resolved = resolveHighlightProfile({
      profiles: DEFAULT_HIGHLIGHT_PROFILES,
      classifierRecommendation: {
        recommendedProfileId: fpsProfile.id,
        confidence: 0.2
      },
      genericVideoFallbackProfileId: genericVideoProfile.id
    });

    expect(resolved.profile.id).toBe(genericGameProfile.id);
    expect(resolved.reason).toBe("generic-game-fallback");
  });
});
