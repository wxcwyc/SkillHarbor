import { describe, expect, test } from "vitest";

import {
  buildCompositionSegments,
  compositionPositionToSource,
  materializedLocalTime,
  sourcePositionToComposition,
} from "../../src/video/output-plan/composition";
import type { OutputTimelineClip } from "../../src/video/output-plan/types";

function clip(id: string, startMs: number, endMs: number, enabled = true): OutputTimelineClip {
  return {
    id,
    candidateId: id,
    sourceAssetId: "asset_1",
    videoPortraitId: "portrait_1",
    portraitTimelineUnitIds: [],
    evidenceIds: ["evidence_1"],
    startMs,
    endMs,
    role: "process",
    title: id,
    reason: "",
    riskFlags: [],
    enabled,
  };
}

describe("output composition time mapping", () => {
  test("lays enabled source clips out contiguously in output time", () => {
    const segments = buildCompositionSegments([
      clip("clip_1", 10_000, 13_000),
      clip("clip_disabled", 20_000, 24_000, false),
      clip("clip_2", 30_000, 35_000),
    ]);

    expect(segments).toEqual([
      expect.objectContaining({ clipId: "clip_1", sourceStartMs: 10_000, sourceEndMs: 13_000, outputStartMs: 0, outputEndMs: 3_000 }),
      expect.objectContaining({ clipId: "clip_2", sourceStartMs: 30_000, sourceEndMs: 35_000, outputStartMs: 3_000, outputEndMs: 8_000 }),
    ]);
  });

  test("maps output seeks and source playback positions without mixing time domains", () => {
    const segments = buildCompositionSegments([
      clip("clip_1", 10_000, 13_000),
      clip("clip_2", 30_000, 35_000),
    ]);

    expect(compositionPositionToSource(segments, 4_500)).toEqual({
      clipId: "clip_2",
      sourceAssetId: "asset_1",
      sourceMs: 31_500,
      outputMs: 4_500,
      segmentIndex: 1,
    });
    expect(sourcePositionToComposition(segments, "clip_2", 32_000)).toBe(5_000);
    expect(compositionPositionToSource(segments, 8_000)?.sourceMs).toBe(35_000);
  });

  test("keeps materialized identity and maps source time into the local segment", () => {
    const segments = buildCompositionSegments([{
      ...clip("clip_online", 12_000, 18_000),
      materializedSegmentId: "segment_online",
    }]);

    expect(segments[0]).toMatchObject({ materializedSegmentId: "segment_online" });
    expect(materializedLocalTime(12_000, 10_000, 22_000)).toBe(2_000);
    expect(materializedLocalTime(9_000, 10_000, 22_000)).toBe(0);
    expect(materializedLocalTime(25_000, 10_000, 22_000)).toBe(12_000);
  });
});
