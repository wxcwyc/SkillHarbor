import { describe, expect, test } from "vitest";

import { mergeLocalEventObservations } from "../../src/video/analysis/event-merge";
import type { VideoLocalEventObservation } from "../../src/video/analysis-types";

function observation(id: string, overrides: Partial<VideoLocalEventObservation> = {}): VideoLocalEventObservation {
  return {
    id,
    eventCandidateId: `candidate_${id}`,
    partitionId: "partition_1",
    startMs: 10_000,
    peakMs: 12_000,
    endMs: 15_000,
    subject: "玩家",
    action: "击败敌人",
    result: "出现胜利提示",
    evidenceIds: [`evidence_${id}`],
    frameReferences: [{ timestampMs: 12_000, role: "peak", evidenceIds: [`evidence_${id}`], frameHash: "shared_hash" }],
    confidence: 0.8,
    uncertainty: [],
    ...overrides,
  };
}

describe("event merge", () => {
  test("collapses partition overlap duplicates and unions traceable evidence", () => {
    const merged = mergeLocalEventObservations([
      observation("left"),
      observation("right", { partitionId: "partition_2", startMs: 11_000, endMs: 16_000, evidenceIds: ["evidence_right"] }),
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0]?.evidenceIds).toEqual(["evidence_left", "evidence_right"]);
    expect(merged[0]?.frameReferences).toHaveLength(2);
  });

  test("does not merge unrelated overlapping events", () => {
    const merged = mergeLocalEventObservations([
      observation("combat"),
      observation("menu", {
        action: "打开菜单",
        result: "设置页面出现",
        evidenceIds: ["menu_evidence"],
        frameReferences: [{ timestampMs: 13_000, role: "peak", evidenceIds: ["menu_evidence"], frameHash: "menu_hash" }],
      }),
    ]);

    expect(merged).toHaveLength(2);
  });

  test("keeps same-partition overlapping events even when they share context evidence", () => {
    const merged = mergeLocalEventObservations([
      observation("turn", {
        action: "角色转向台阶",
        result: "镜头朝广场方向展开",
      }),
      observation("descent", {
        startMs: 12_000,
        endMs: 16_000,
        action: "角色沿台阶进入广场",
        result: "角色到达广场平地",
      }),
    ]);

    expect(merged).toHaveLength(2);
    expect(merged.map((event) => event.id)).toEqual(["turn", "descent"]);
  });

  test("keeps short-gap continuous movement as separate atomic events", () => {
    const merged = mergeLocalEventObservations([
      observation("indoors", {
        startMs: 144_000,
        peakMs: 147_000,
        endMs: 150_000,
        subject: "第三人称玩家角色",
        action: "从室内穿过门洞走到室外平台",
        result: "完成室内到室外的空间转换",
        eventType: "transition",
        evidenceIds: ["frame_indoor"],
        frameReferences: [{ timestampMs: 147_000, role: "peak", evidenceIds: ["frame_indoor"], frameHash: "indoor" }],
      }),
      observation("plaza", {
        startMs: 152_000,
        peakMs: 153_000,
        endMs: 155_000,
        subject: "第三人称玩家角色",
        action: "继续下台阶进入广场",
        result: "角色到达开阔广场",
        eventType: "traversal",
        evidenceIds: ["frame_plaza"],
        frameReferences: [{ timestampMs: 153_000, role: "peak", evidenceIds: ["frame_plaza"], frameHash: "plaza" }],
      }),
    ]);

    expect(merged).toHaveLength(2);
    expect(merged.map((event) => event.id)).toEqual(["indoors", "plaza"]);
    expect(merged.map((event) => event.evidenceIds)).toEqual([["frame_indoor"], ["frame_plaza"]]);
  });

  test("keeps overlapping scene transitions separate when their evidence differs", () => {
    const merged = mergeLocalEventObservations([
      observation("exit", {
        startMs: 145_375,
        peakMs: 147_000,
        endMs: 149_270,
        subject: "一名披甲角色与镜头前方经过的另一名角色",
        action: "披甲角色从室内木石结构区域朝外走出",
        result: "场景由室内过渡到室外平台",
        eventType: "场景过渡/角色移动",
        confidence: 0.81,
        evidenceIds: ["frame_exit"],
        frameReferences: [{ timestampMs: 147_000, role: "peak", evidenceIds: ["frame_exit"], frameHash: "exit" }],
      }),
      observation("stairs", {
        startMs: 150_400,
        peakMs: 152_000,
        endMs: 154_000,
        subject: "第三人称视角中的披风角色",
        action: "角色转向并沿台阶向广场移动",
        result: "镜头朝向广场方向展开",
        eventType: "移动/场景展示",
        confidence: 0.72,
        evidenceIds: ["frame_stairs"],
        frameReferences: [{ timestampMs: 152_000, role: "peak", evidenceIds: ["frame_stairs"], frameHash: "stairs" }],
      }),
      observation("plaza", {
        startMs: 152_875,
        peakMs: 154_000,
        endMs: 155_450,
        subject: "一名第三人称视角的角色",
        action: "角色继续下台阶进入广场",
        result: "角色到达开阔广场",
        eventType: "移动/过场",
        confidence: 0.89,
        evidenceIds: ["frame_plaza"],
        frameReferences: [{ timestampMs: 154_000, role: "peak", evidenceIds: ["frame_plaza"], frameHash: "plaza" }],
      }),
    ]);

    expect(merged).toHaveLength(3);
    expect(merged.map((event) => event.id)).toEqual(["exit", "stairs", "plaza"]);
    expect(merged.map((event) => event.confidence)).toEqual([0.81, 0.72, 0.89]);
  });

  test("does not merge a low-confidence observation into a representative movement chain", () => {
    const merged = mergeLocalEventObservations([
      observation("uncertain", {
        startMs: 140_875,
        endMs: 144_400,
        subject: "一名穿甲角色与室内多名人物",
        action: "镜头切换为室内大厅视角",
        result: "人物位置关系变得清晰",
        eventType: "场景切换/空间建立",
        confidence: 0.62,
      }),
      observation("exit", {
        startMs: 145_375,
        endMs: 149_270,
        subject: "一名披甲角色",
        action: "角色从室内走到室外平台",
        result: "完成室内外空间过渡",
        eventType: "场景过渡/角色移动",
        confidence: 0.81,
        evidenceIds: ["frame_exit"],
        frameReferences: [{ timestampMs: 147_000, role: "peak", evidenceIds: ["frame_exit"], frameHash: "exit" }],
      }),
    ]);

    expect(merged).toHaveLength(2);
    expect(merged.map((event) => event.confidence)).toEqual([0.62, 0.81]);
  });

  test("keeps adjacent events separate when their semantic families differ", () => {
    const merged = mergeLocalEventObservations([
      observation("movement", {
        startMs: 10_000,
        endMs: 15_000,
        action: "角色沿道路向前移动",
        result: "角色接近城门",
        eventType: "traversal",
      }),
      observation("combat", {
        startMs: 16_000,
        endMs: 19_000,
        action: "角色挥剑击败敌人",
        result: "敌人倒地并出现战利品",
        eventType: "combat",
        evidenceIds: ["combat"],
        frameReferences: [{ timestampMs: 17_000, role: "peak", evidenceIds: ["combat"], frameHash: "combat" }],
      }),
    ]);

    expect(merged).toHaveLength(2);
  });

  test("does not merge adjacent movement assigned to different non-player actors", () => {
    const merged = mergeLocalEventObservations([
      observation("knight", {
        startMs: 10_000,
        endMs: 14_000,
        subject: "披甲骑士",
        action: "沿走廊离开",
        result: "骑士走出画面",
        eventType: "movement",
      }),
      observation("merchant", {
        startMs: 15_000,
        endMs: 18_000,
        subject: "商人",
        action: "走入大厅",
        result: "商人来到柜台前",
        eventType: "movement",
        evidenceIds: ["merchant"],
        frameReferences: [{ timestampMs: 16_000, role: "peak", evidenceIds: ["merchant"], frameHash: "merchant" }],
      }),
    ]);

    expect(merged).toHaveLength(2);
  });

  test("does not merge different actors merely because both are described in third person", () => {
    const merged = mergeLocalEventObservations([
      observation("third_person_knight", {
        startMs: 10_000,
        endMs: 14_000,
        subject: "第三人称披甲骑士",
        action: "沿走廊离开",
        result: "骑士走出画面",
        eventType: "movement",
      }),
      observation("third_person_merchant", {
        startMs: 15_000,
        endMs: 18_000,
        subject: "第三人称商人",
        action: "走入大厅",
        result: "商人来到柜台前",
        eventType: "movement",
        evidenceIds: ["merchant"],
        frameReferences: [{ timestampMs: 16_000, role: "peak", evidenceIds: ["merchant"], frameHash: "merchant" }],
      }),
    ]);

    expect(merged).toHaveLength(2);
  });
});
