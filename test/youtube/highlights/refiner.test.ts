import { describe, expect, it } from "vitest";
import { refineCandidates } from "../../../src/youtube/highlights/refiner";
import type { RefinerLlmClient, RefinerInput } from "../../../src/youtube/highlights/refiner";
import type { HighlightCandidate } from "../../../src/youtube/highlights/engine";
import type { HighlightProfile } from "../../../src/youtube/highlights/profile-types";

function makeProfile(aiRefine?: HighlightProfile["aiRefine"]): HighlightProfile {
  return {
    id: "test-profile",
    name: "Test",
    scope: "genre",
    genre: "fps",
    priority: 1,
    classificationHints: {},
    signals: {},
    rules: [],
    output: {
      targetCount: 5,
      minClipMs: 3000,
      maxClipMs: 60_000,
      paddingBeforeMs: 1000,
      paddingAfterMs: 1000,
      mergeGapMs: 5000
    },
    aiRefine
  };
}

function makeCandidate(id: string, score: number): HighlightCandidate {
  return {
    id,
    title: `Candidate ${id}`,
    startMs: 0,
    endMs: 10000,
    score,
    confidence: score,
    profileId: "test-profile",
    reasons: ["Hit"],
    matchedSignals: []
  };
}

function makeLlmClient(response: object, ok = true): RefinerLlmClient {
  return {
    requestStructuredJson: async <T>() =>
      (ok
        ? { ok: true as const, data: response as T }
        : { ok: false as const, error: "LLM error" })
  };
}

describe("candidate refiner", () => {
  it("skips refinement when aiRefine is disabled", async () => {
    const input: RefinerInput = {
      videoId: "v1",
      profile: makeProfile({ enabled: false, topPercent: 50, maxCandidates: 3, tasks: ["title"] }),
      candidates: [makeCandidate("c1", 0.8)]
    };
    const result = await refineCandidates(input);
    expect(result.skipped).toBe(true);
    expect(result.candidates[0].id).toBe("c1");
  });

  it("skips refinement when no tasks are configured", async () => {
    const input: RefinerInput = {
      videoId: "v1",
      profile: makeProfile({ enabled: true, topPercent: 100, maxCandidates: 5, tasks: [] }),
      candidates: [makeCandidate("c1", 0.8)]
    };
    const result = await refineCandidates(input);
    expect(result.skipped).toBe(true);
  });

  it("skips when no LLM client is provided", async () => {
    const input: RefinerInput = {
      videoId: "v1",
      profile: makeProfile({ enabled: true, topPercent: 100, maxCandidates: 5, tasks: ["title"] }),
      candidates: [makeCandidate("c1", 0.8)]
    };
    const result = await refineCandidates(input);
    expect(result.skipped).toBe(true);
    expect(result.warning).toBeDefined();
  });

  it("adds refined title from LLM response", async () => {
    const candidates = [makeCandidate("c1", 0.8)];
    const input: RefinerInput = {
      videoId: "v1",
      profile: makeProfile({ enabled: true, topPercent: 100, maxCandidates: 5, tasks: ["title"] }),
      candidates
    };
    const client = makeLlmClient({
      candidates: [{ id: "c1", title: "Epic Headshot Moment" }]
    });

    const result = await refineCandidates(input, client);
    expect(result.skipped).toBe(false);
    expect(result.candidates[0].refinedTitle).toBe("Epic Headshot Moment");
  });

  it("reranks candidates when rerank task is included", async () => {
    const candidates = [makeCandidate("c1", 0.5), makeCandidate("c2", 0.9)];
    const input: RefinerInput = {
      videoId: "v1",
      profile: makeProfile({
        enabled: true,
        topPercent: 100,
        maxCandidates: 10,
        tasks: ["rerank"]
      }),
      candidates
    };
    const client = makeLlmClient({
      candidates: [
        { id: "c1", score: 0.95 },
        { id: "c2", score: 0.3 }
      ]
    });

    const result = await refineCandidates(input, client);
    expect(result.candidates[0].id).toBe("c1");
    expect(result.candidates[0].rerankedScore).toBeCloseTo(0.95);
  });

  it("only sends top candidates to LLM, not full list", async () => {
    let capturedInput: unknown;
    const client: RefinerLlmClient = {
      requestStructuredJson: async <T>(input: unknown) => {
        capturedInput = input;
        return {
          ok: true as const,
          data: { candidates: [] } as unknown as T
        };
      }
    };

    const candidates = [
      makeCandidate("c1", 0.9),
      makeCandidate("c2", 0.7),
      makeCandidate("c3", 0.5),
      makeCandidate("c4", 0.3)
    ];
    const input: RefinerInput = {
      videoId: "v1",
      profile: makeProfile({
        enabled: true,
        topPercent: 50,
        maxCandidates: 2,
        tasks: ["reason"]
      }),
      candidates
    };

    await refineCandidates(input, client);
    const sentInput = capturedInput as { candidates: unknown[] };
    expect(sentInput.candidates.length).toBeLessThanOrEqual(2);
  });

  it("returns original candidates with a warning on model failure", async () => {
    const candidates = [makeCandidate("c1", 0.8)];
    const input: RefinerInput = {
      videoId: "v1",
      profile: makeProfile({ enabled: true, topPercent: 100, maxCandidates: 5, tasks: ["title"] }),
      candidates
    };
    const client = makeLlmClient({}, false);

    const result = await refineCandidates(input, client);
    expect(result.skipped).toBe(false);
    expect(result.warning).toBeDefined();
    expect(result.candidates[0].id).toBe("c1");
  });

  it("generates voiceover text when voiceover task is included", async () => {
    const candidates = [makeCandidate("c1", 0.8)];
    const input: RefinerInput = {
      videoId: "v1",
      profile: makeProfile({
        enabled: true,
        topPercent: 100,
        maxCandidates: 5,
        tasks: ["voiceover"]
      }),
      candidates
    };
    const client = makeLlmClient({
      candidates: [{ id: "c1", voiceoverText: "And he gets the headshot!" }]
    });

    const result = await refineCandidates(input, client);
    expect(result.candidates[0].voiceoverText).toBe("And he gets the headshot!");
  });
});
