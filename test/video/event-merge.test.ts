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
});
