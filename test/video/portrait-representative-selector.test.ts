import { describe, expect, test } from "vitest";

import { selectPortraitRepresentatives } from "../../src/video/portrait/representative-selector";
import type { VideoPortraitTimelineUnit } from "../../src/video/portrait/types";

function unit(
  id: string,
  startMs: number,
  endMs: number,
  role: string,
  score: number,
  overrides: Partial<VideoPortraitTimelineUnit> = {},
): VideoPortraitTimelineUnit {
  return {
    id,
    sourceAssetId: "video_asset_1",
    analysisBundleId: "video_analysis_1",
    semanticSegmentIds: [`semantic_${id}`],
    startMs,
    endMs,
    role,
    summary: `片段 ${id}`,
    evidenceIds: [`evidence_${id}`],
    eventType: "movement",
    entities: ["披甲角色"],
    valueDimensions: ["environment"],
    contentTags: ["中世纪城镇"],
    eventTags: ["路线推进"],
    emotionTags: [],
    operationalTags: ["环境展示"],
    useScores: {
      highlight: score,
      hook: score,
      proof: score,
      payoff: score,
      conversion: score,
      context: Math.max(score, 0.58),
    },
    confidence: 0.82,
    riskFlags: [],
    ...overrides,
  };
}

describe("portrait representative selector", () => {
  test("recommends a compact and diverse set instead of selecting every unit", () => {
    const units = [
      unit("opening", 2_000, 6_000, "setup", 0.42),
      unit("road", 44_000, 62_000, "action", 0.42),
      unit("hall", 140_000, 146_000, "context", 0.38),
      unit("door", 145_000, 149_000, "transition", 0.36, { summary: "角色穿过门口，画面右侧存在遮挡" }),
      unit("square", 152_000, 156_000, "action", 0.4, { eventTags: ["进入广场"] }),
      unit("arcade", 190_000, 196_000, "setup", 0.36, { eventTags: ["接近拱廊"] }),
      unit("lighthouse", 208_000, 220_000, "action", 0.44, { eventTags: ["进入海边栈道"] }),
      unit("balcony", 292_000, 296_000, "payoff", 0.38, { eventTags: ["高处观察"] }),
      unit("tower", 296_000, 306_000, "payoff", 0.46, { eventTags: ["转向塔楼火盆"] }),
    ];

    const selection = selectPortraitRepresentatives(units, 315_000);

    expect(selection.recommendedUnitIds).toHaveLength(5);
    expect(selection.recommendedUnitIds).toContain("opening");
    expect(selection.recommendedUnitIds).toContain("road");
    expect(selection.recommendedUnitIds).toContain("square");
    expect(selection.recommendedUnitIds).toContain("lighthouse");
    expect(selection.recommendedUnitIds).toContain("tower");
    expect(selection.recommendedUnitIds).not.toContain("arcade");
    expect(selection.recommendedUnitIds).not.toEqual(units.map((item) => item.id));
    expect(Object.keys(selection.reasons)).toEqual(expect.arrayContaining(units.map((item) => item.id)));
    expect(selection.reasons.arcade).toContain("路线片段内容重复");
  });

  test("groups overlapping or continuous same-subject alternatives without merging the units", () => {
    const units = [
      unit("hall", 140_000, 146_000, "context", 0.38),
      unit("door", 145_000, 149_000, "transition", 0.44),
      unit("balcony", 292_000, 296_000, "payoff", 0.38),
      unit("tower", 296_000, 306_000, "payoff", 0.46),
    ];

    const selection = selectPortraitRepresentatives(units, 315_000);

    expect(selection.groups).toEqual(expect.arrayContaining([
      expect.objectContaining({ unitIds: ["hall", "door"], recommendedUnitId: "door" }),
      expect.objectContaining({ unitIds: ["balcony", "tower"], recommendedUnitId: "tower" }),
    ]));
    expect(selection.recommendedUnitIds).not.toContain("hall");
    expect(selection.recommendedUnitIds).not.toContain("balcony");
    expect(selection.reasons.hall).toContain("同一时段候选");
    expect(selection.reasons.balcony).toContain("同一时段候选");
  });

  test("does not treat nearby movement through different locations as the same route", () => {
    const units = [
      unit("market", 40_000, 50_000, "action", 0.4, {
        summary: "角色穿过市场并观察摊位",
        eventTags: ["市场探索"],
      }),
      unit("forest", 62_000, 76_000, "action", 0.46, {
        summary: "角色进入树林并沿山路前进",
        eventTags: ["森林探索"],
      }),
      unit("closing", 90_000, 100_000, "payoff", 0.5),
    ];

    const selection = selectPortraitRepresentatives(units, 120_000);

    expect(selection.reasons.market).not.toContain("路线片段内容重复");
  });

  test("does not group adjacent events assigned to different entities", () => {
    const units = [
      unit("knight", 10_000, 15_000, "action", 0.6, { entities: ["骑士"] }),
      unit("merchant", 15_300, 19_000, "action", 0.58, { entities: ["商人"] }),
    ];

    const selection = selectPortraitRepresentatives(units, 60_000);

    expect(selection.groups).toEqual([]);
    expect(selection.recommendedUnitIds).toEqual(expect.arrayContaining(["knight", "merchant"]));
  });

  test("covers more than one source asset when several videos are available", () => {
    const units = [
      unit("source_1_opening", 2_000, 8_000, "setup", 0.9),
      unit("source_1_action", 20_000, 28_000, "action", 0.82),
      unit("source_1_closing", 48_000, 56_000, "payoff", 0.76),
      unit("source_2_action", 18_000, 26_000, "action", 0.4, {
        sourceAssetId: "video_asset_2",
        analysisBundleId: "video_analysis_2",
        contentTags: ["海边城镇"],
        eventTags: ["进入灯塔"],
      }),
    ];

    const selection = selectPortraitRepresentatives(units, 120_000);

    expect(selection.recommendedUnitIds).toContain("source_2_action");
  });
});
