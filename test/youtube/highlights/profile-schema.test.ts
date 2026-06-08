import { describe, expect, test } from "vitest";

import { DEFAULT_HIGHLIGHT_PROFILES } from "../../../src/youtube/highlights/default-profiles";
import { validateHighlightProfile } from "../../../src/youtube/highlights/profile-schema";

const fpsProfile = DEFAULT_HIGHLIGHT_PROFILES.find((profile) => profile.id === "genre.fps.default");

describe("highlight profile schema", () => {
  test("accepts the built-in FPS genre profile", () => {
    expect(fpsProfile).toBeDefined();
    const result = validateHighlightProfile(fpsProfile);

    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  test("rejects unsupported rule operators", () => {
    const result = validateHighlightProfile({
      ...fpsProfile,
      rules: [
        {
          id: "bad-rule",
          label: "Bad rule",
          when: {
            unsupportedOperator: true
          },
          score: 0.5
        }
      ]
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("unsupported rule operator");
  });

  test("rejects profiles missing output settings", () => {
    const { output: _output, ...profileWithoutOutput } = fpsProfile ?? {};

    const result = validateHighlightProfile(profileWithoutOutput);

    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("output");
  });

  test("rejects unknown signal keys", () => {
    const result = validateHighlightProfile({
      ...fpsProfile,
      signals: {
        ...fpsProfile?.signals,
        unknownSignal: 0.4
      }
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("unknown signal");
  });

  test("rejects invalid aiRefine top percent", () => {
    const result = validateHighlightProfile({
      ...fpsProfile,
      aiRefine: {
        enabled: true,
        topPercent: 120,
        maxCandidates: 24,
        tasks: ["rerank"]
      }
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("topPercent");
  });

  test("rejects profiles where min clip is longer than max clip", () => {
    const result = validateHighlightProfile({
      ...fpsProfile,
      output: {
        targetCount: 8,
        minClipMs: 60_000,
        maxClipMs: 30_000,
        paddingBeforeMs: 2_000,
        paddingAfterMs: 2_000,
        mergeGapMs: 5_000
      }
    });

    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toContain("minClipMs");
  });
});
