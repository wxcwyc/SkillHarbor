import { describe, expect, test } from "vitest";

import {
  buildTerminologyScopeKey,
  matchTerminologyHints,
  normalizeTerminologyHint,
  normalizeTerminologyText,
  type TerminologyHint,
} from "../../src/video/terminology";

function makeHint(overrides: Partial<TerminologyHint> = {}): TerminologyHint {
  return {
    canonical: "Apex Legends",
    aliases: ["Apex", "APEX", " apex legends "],
    category: "entity",
    source: "content_profile",
    jobId: "job_1",
    ...overrides,
  };
}

describe("video terminology", () => {
  test("normalizes text and hint variants deterministically", () => {
    expect(normalizeTerminologyText("  Apex－Legends!!! 第1赛季  ")).toBe("apex legends 第1赛季");

    expect(normalizeTerminologyHint(makeHint())).toMatchObject({
      canonical: "Apex Legends",
      aliases: ["Apex", "APEX", " apex legends "],
      normalizedCanonical: "apex legends",
      normalizedAliases: ["apex", "apex legends"],
      negativeSignals: [],
      evidenceIds: [],
      scopeKey: "job:job_1",
    });
  });

  test("matches only hints from the same task scope", () => {
    const text = "APEX 决赛圈的这一波拉枪线太关键了";
    const hints = [
      makeHint({ jobId: "job_1", aliases: ["APEX"] }),
      makeHint({ jobId: "job_2", aliases: ["APEX"], canonical: "Wrong Scope" }),
      makeHint({ analysisId: "analysis_1", jobId: undefined, aliases: ["APEX"], canonical: "Wrong Analysis" }),
    ];

    expect(matchTerminologyHints({
      text,
      hints,
      jobId: "job_1",
      evidenceIds: ["transcript_seg_1"],
    })).toEqual([
      expect.objectContaining({
        canonical: "Apex Legends",
        matchedText: "apex",
        scopeKey: "job:job_1",
        evidenceIds: ["transcript_seg_1"],
      }),
    ]);
  });

  test("negative signals suppress positive alias hits", () => {
    const hints = [
      makeHint({
        aliases: ["吃鸡"],
        canonical: "PUBG",
        negativeSignals: ["和平精英"],
      }),
    ];

    expect(matchTerminologyHints({
      text: "这期其实讲的是和平精英，不是吃鸡端游",
      hints,
      jobId: "job_1",
      evidenceIds: ["transcript_seg_2"],
    })).toEqual([]);
  });

  test("requires evidence-backed matches and preserves hint evidence for analysis and user sources", () => {
    const hints = [
      makeHint({
        canonical: "Hot Drop",
        aliases: ["hot drop"],
        category: "event",
        source: "current_analysis",
        analysisId: "analysis_9",
        jobId: undefined,
        evidenceIds: ["analysis_evidence_1"],
      }),
      makeHint({
        canonical: "扳机死区",
        aliases: ["死区"],
        category: "ui_signal",
        source: "user",
        analysisId: "analysis_9",
        jobId: undefined,
        evidenceIds: ["user_note_1"],
      }),
      makeHint({
        canonical: "Ranked",
        aliases: ["ranked"],
        category: "scene",
        source: "content_profile",
        analysisId: "analysis_9",
        jobId: undefined,
      }),
    ];

    expect(matchTerminologyHints({
      text: "这一把是 hot drop，记得把死区调低。",
      hints,
      analysisId: "analysis_9",
    })).toEqual([
      expect.objectContaining({
        canonical: "Hot Drop",
        source: "current_analysis",
        evidenceIds: ["analysis_evidence_1"],
        scopeKey: "analysis:analysis_9",
      }),
      expect.objectContaining({
        canonical: "扳机死区",
        source: "user",
        evidenceIds: ["user_note_1"],
        scopeKey: "analysis:analysis_9",
      }),
    ]);

    expect(matchTerminologyHints({
      text: "这是 ranked 对局",
      hints,
      analysisId: "analysis_9",
    })).toEqual([]);

    expect(buildTerminologyScopeKey({ analysisId: "analysis_9" })).toBe("analysis:analysis_9");
  });

  test("deduplicates repeated canonical matches while merging their evidence", () => {
    const hints = [
      makeHint({ source: "current_analysis", evidenceIds: ["evidence_1"] }),
      makeHint({ source: "current_analysis", aliases: ["APEX"], evidenceIds: ["evidence_2"] }),
    ];

    expect(matchTerminologyHints({ text: "APEX", hints, jobId: "job_1" })).toEqual([
      expect.objectContaining({
        canonical: "Apex Legends",
        evidenceIds: ["evidence_1", "evidence_2"],
      }),
    ]);
  });
});
