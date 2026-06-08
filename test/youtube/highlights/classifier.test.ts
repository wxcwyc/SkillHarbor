import { describe, expect, test } from "vitest";

import { classifyHighlightProfile } from "../../../src/youtube/highlights/classifier";
import { DEFAULT_HIGHLIGHT_PROFILES } from "../../../src/youtube/highlights/default-profiles";

describe("highlight game classifier", () => {
  test("classifies FPS videos from title, OCR, and transcript hints", () => {
    const result = classifyHighlightProfile({
      profiles: DEFAULT_HIGHLIGHT_PROFILES,
      title: "Valorant ranked clutch ace with insane headshot",
      description: "A clean FPS montage.",
      transcriptSnippets: ["last player, one versus three, this is a clutch"],
      ocrTexts: ["ACE", "HEADSHOT", "VICTORY"]
    });

    expect(result.genre).toBe("fps");
    expect(result.recommendedProfileId).toBe("genre.fps.default");
    expect(result.confidence).toBeGreaterThanOrEqual(0.72);
    expect(result.reasons.join(" ")).toContain("title");
    expect(result.reasons.join(" ")).toContain("ocr");
  });

  test("classifies MOBA videos from objective and team fight hints", () => {
    const result = classifyHighlightProfile({
      profiles: DEFAULT_HIGHLIGHT_PROFILES,
      title: "League of Legends ranked comeback",
      description: "Baron steal and final team fight.",
      transcriptSnippets: ["we can still steal the dragon before the team fight"],
      ocrTexts: ["BARON", "DOUBLE KILL", "VICTORY"]
    });

    expect(result.genre).toBe("moba");
    expect(result.recommendedProfileId).toBe("genre.moba.default");
    expect(result.confidence).toBeGreaterThanOrEqual(0.72);
  });

  test("returns generic game fallback with low confidence for ambiguous game videos", () => {
    const result = classifyHighlightProfile({
      profiles: DEFAULT_HIGHLIGHT_PROFILES,
      title: "Random gameplay moments",
      description: "A few clips from last night.",
      transcriptSnippets: ["that was a strange moment"],
      ocrTexts: []
    });

    expect(result.genre).toBe("game");
    expect(result.recommendedProfileId).toBe("genre.game.default");
    expect(result.confidence).toBeLessThan(0.72);
    expect(result.reasons.join(" ")).toContain("fallback");
  });

  test("explicit profile bypasses classifier recommendation", () => {
    const result = classifyHighlightProfile({
      profiles: DEFAULT_HIGHLIGHT_PROFILES,
      explicitProfileId: "genre.moba.default",
      title: "Valorant clutch ace",
      description: "FPS montage",
      transcriptSnippets: ["headshot clutch"],
      ocrTexts: ["ACE"]
    });

    expect(result.genre).toBe("moba");
    expect(result.recommendedProfileId).toBe("genre.moba.default");
    expect(result.confidence).toBe(1);
    expect(result.reasons).toEqual(["explicit profile selected"]);
  });
});
