import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetCreativeBriefStoreForTests,
  confirmCreativeBrief,
  getCreativeBrief,
  updateCreativeBrief,
} from "../../src/video/brief/store";
import { createCreativeBrief, refreshCreativeBriefStaleness } from "../../src/video/brief/service";
import {
  __resetVideoPortraitStoreForTests,
  confirmVideoPortrait,
  createVideoPortrait,
  markVideoPortraitStale,
} from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";

function portraitInput(summary = "一局排位中的关键反杀"): CreateVideoPortraitInput {
  return {
    jobId: "videoops_job_1",
    sourceAssetIds: ["video_asset_1"],
    analysisBundleIds: ["video_analysis_1"],
    evidenceIds: ["evidence_1"],
    entityProfileIds: ["entity_profile_1"],
    status: "needs_confirmation",
    contentIdentity: { contentType: "game", entityName: "Valorant", entityType: "game", confidence: 0.9 },
    summary,
    structure: ["setup", "conflict", "payoff"],
    timelineUnits: [{
      id: "unit_1",
      sourceAssetId: "video_asset_1",
      analysisBundleId: "video_analysis_1",
      semanticSegmentIds: ["semantic_1"],
      startMs: 1_000,
      endMs: 8_000,
      role: "payoff",
      summary: "残局反杀",
      evidenceIds: ["evidence_1"],
      valueDimensions: ["skill", "emotion"],
      riskFlags: [],
    }],
    valueMap: [{ dimension: "skill", score: 0.9, evidenceIds: ["evidence_1"] }],
    clipOpportunities: [{ id: "opportunity_1", timelineUnitIds: ["unit_1"], role: "hook", reason: "冲突明确", evidenceIds: ["evidence_1"], score: 0.88 }],
    integrityConstraints: ["保留交战上下文"],
    risks: [],
    quality: { score: 0.82, completeness: 0.8, timedEvidenceCoverage: 1 },
    degradedReasons: [],
    missingContext: [],
    riskBoundaries: [],
    generation: { mode: "deterministic" },
    dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
}

beforeEach(() => {
  __resetCreativeBriefStoreForTests();
  __resetVideoPortraitStoreForTests();
});

describe("creative brief service", () => {
  test("creates a suggested brief from a confirmed portrait and records its fixed version", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);

    const brief = createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    });

    expect(brief).toMatchObject({
      videoPortraitId: portrait.id,
      videoPortraitVersion: 1,
      status: "needs_confirmation",
      objective: "growth",
      targetPlatforms: ["douyin"],
      outputCount: 1,
      reuseMode: "same_source",
      strategySource: "system_suggested",
    });
    expect(brief.audience.length).toBeGreaterThan(0);
    expect(brief.focusPoints.length).toBeGreaterThan(0);
  });

  test("records user strategy, validates same-source mode and output limits", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);

    const brief = createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "conversion",
      targetPlatforms: ["douyin", "tiktok"],
      outputCount: 3,
      audience: "战术射击玩家",
      focusPoints: ["残局决策", "操作证明"],
      tone: "紧凑、可信",
      cta: "关注获取完整复盘",
      reuseMode: "same_source",
    });

    expect(brief.strategySource).toBe("user_provided");
    expect(brief.outputCount).toBe(3);
    expect(() => createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
      outputCount: 4 as 1,
    })).toThrow(/output count/i);
    expect(() => createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
      reuseMode: "entity" as "same_source",
    })).toThrow(/same_source/i);
  });

  test("rejects an unconfirmed portrait and a portrait outside the requested job", () => {
    const draft = createVideoPortrait(portraitInput());
    expect(() => createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: draft.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    })).toThrow(/confirmed portrait/i);

    confirmVideoPortrait(draft.id);
    expect(() => createCreativeBrief({
      jobId: "videoops_job_other",
      videoPortraitId: draft.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    })).toThrow(/job/i);
  });

  test("confirms a brief and marks it stale when its portrait changes", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);
    const brief = createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    });
    expect(confirmCreativeBrief(brief.id)?.status).toBe("confirmed");

    markVideoPortraitStale(portrait.id, "evidence_changed");
    expect(refreshCreativeBriefStaleness(brief.id)).toMatchObject({
      status: "stale",
      staleReason: "portrait_stale",
    });
    expect(getCreativeBrief(brief.id)?.videoPortraitVersion).toBe(1);
  });

  test("does not allow generic updates to bypass confirmation", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);
    const brief = createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    });

    const updated = updateCreativeBrief(brief.id, { status: "confirmed", audience: "新受众" } as never);
    expect(updated).toMatchObject({ status: "needs_confirmation", audience: "新受众" });
  });
});
