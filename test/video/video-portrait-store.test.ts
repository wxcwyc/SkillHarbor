import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetVideoPortraitStoreForTests,
  confirmVideoPortrait,
  createVideoPortrait,
  getLatestVideoPortraitForJob,
  getVideoPortrait,
  listVideoPortraits,
  markVideoPortraitStale,
  updateVideoPortrait,
} from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";

function input(overrides: Partial<CreateVideoPortraitInput> = {}): CreateVideoPortraitInput {
  return {
    jobId: "videoops_job_1",
    sourceAssetIds: ["video_asset_1"],
    analysisBundleIds: ["video_analysis_1"],
    evidenceIds: ["evidence_1"],
    entityProfileIds: ["entity_profile_1"],
    status: "needs_confirmation",
    contentIdentity: {
      contentType: "game",
      entityName: "Valorant",
      entityType: "game",
      confidence: 0.9,
    },
    summary: "一局排位中的关键反杀。",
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
      contentTags: ["战斗"],
      eventTags: ["反杀"],
      emotionTags: ["爽感"],
      operationalTags: ["高能混剪"],
      useScores: { highlight: 0.9, hook: 0.86, proof: 0.8, payoff: 0.92, conversion: 0.6, context: 0.4 },
      bestUse: "用作首屏钩子",
      notGoodFor: ["背景铺垫"],
      editHint: "保留击杀结果",
      riskFlags: [],
    }],
    valueMap: [{ dimension: "skill", score: 0.9, evidenceIds: ["evidence_1"] }],
    clipOpportunities: [{
      id: "opportunity_1",
      timelineUnitIds: ["unit_1"],
      role: "hook",
      reason: "开场冲突明确",
      evidenceIds: ["evidence_1"],
      score: 0.88,
    }],
    integrityConstraints: ["保留击杀前的交战上下文"],
    risks: [],
    quality: { score: 0.82, completeness: 0.8, timedEvidenceCoverage: 1 },
    degradedReasons: [],
    missingContext: [],
    riskBoundaries: [],
    generation: { mode: "deterministic" },
    dependencySnapshot: {
      analyses: [{ id: "video_analysis_1", version: 1 }],
      evidence: [{ id: "evidence_1", updatedAt: "2026-07-16T00:00:00.000Z", isActive: true, adoptionState: "adopted" }],
      entities: [{ id: "entity_profile_1", updatedAt: "2026-07-16T00:00:00.000Z" }],
      confirmations: [{ analysisId: "video_analysis_1", updatedAt: "2026-07-16T00:00:00.000Z" }],
    },
    ...overrides,
  };
}

beforeEach(() => {
  __resetVideoPortraitStoreForTests();
});

describe("video portrait store", () => {
  test("creates immutable versions and restores the latest portrait for a job", () => {
    const first = createVideoPortrait(input());
    const second = createVideoPortrait(input({ summary: "修订画像" }));

    expect(first.version).toBe(1);
    expect(second.version).toBe(2);
    expect(getLatestVideoPortraitForJob("videoops_job_1")?.id).toBe(second.id);
    expect(listVideoPortraits({ jobId: "videoops_job_1" }).map((item) => item.version)).toEqual([2, 1]);

    second.timelineUnits[0]!.summary = "mutated";
    expect(getVideoPortrait(second.id)?.timelineUnits[0]?.summary).toBe("残局反杀");
  });

  test("updates draft content, confirms it, and prevents confirmed content mutation", () => {
    const created = createVideoPortrait(input());
    const updated = updateVideoPortrait(created.id, { summary: "用户修正后的摘要" });
    const confirmed = confirmVideoPortrait(created.id, "operator_1");

    expect(updated?.summary).toBe("用户修正后的摘要");
    expect(confirmed).toMatchObject({ status: "confirmed", confirmedBy: "operator_1" });
    expect(confirmed?.confirmedAt).toBeTruthy();
    expect(() => updateVideoPortrait(created.id, { summary: "禁止修改" })).toThrow(/confirmed portrait/i);
  });

  test("does not allow create or generic update to bypass confirmation", () => {
    expect(() => createVideoPortrait(input({ status: "confirmed" }))).toThrow(/initial status/i);
    const created = createVideoPortrait(input());
    expect(() => updateVideoPortrait(created.id, { status: "confirmed" } as never)).toThrow(/status/i);
  });

  test("marks a confirmed portrait stale while preserving its provenance", () => {
    const created = createVideoPortrait(input());
    confirmVideoPortrait(created.id);
    const stale = markVideoPortraitStale(created.id, "evidence_changed");

    expect(stale).toMatchObject({
      status: "stale",
      staleReason: "evidence_changed",
      analysisBundleIds: ["video_analysis_1"],
      evidenceIds: ["evidence_1"],
    });
  });

  test("rejects timeline units outside source assets and invalid time bounds", () => {
    expect(() => createVideoPortrait(input({
      timelineUnits: [{
        ...input().timelineUnits[0]!,
        sourceAssetId: "video_asset_other",
      }],
    }))).toThrow(/source asset/i);

    expect(() => createVideoPortrait(input({
      timelineUnits: [{
        ...input().timelineUnits[0]!,
        startMs: 9_000,
        endMs: 8_000,
      }],
    }))).toThrow(/time bounds/i);
  });

  test("normalizes legacy portrait units without value intelligence fields", () => {
    const legacy = input();
    const [unit] = legacy.timelineUnits;
    legacy.timelineUnits = [{
      id: unit!.id,
      sourceAssetId: unit!.sourceAssetId,
      analysisBundleId: unit!.analysisBundleId,
      semanticSegmentIds: unit!.semanticSegmentIds,
      startMs: unit!.startMs,
      endMs: unit!.endMs,
      role: unit!.role,
      summary: unit!.summary,
      evidenceIds: unit!.evidenceIds,
      valueDimensions: unit!.valueDimensions,
      riskFlags: unit!.riskFlags,
    } as never];

    const created = createVideoPortrait(legacy);

    expect(created.timelineUnits[0]).toMatchObject({
      contentTags: [],
      eventTags: [],
      emotionTags: [],
      operationalTags: [],
      useScores: {
        highlight: expect.any(Number),
        hook: expect.any(Number),
        proof: expect.any(Number),
        payoff: expect.any(Number),
        conversion: expect.any(Number),
        context: expect.any(Number),
      },
      notGoodFor: [],
    });
  });
});
