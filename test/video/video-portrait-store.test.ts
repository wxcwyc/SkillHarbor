import { beforeEach, describe, expect, test } from "vitest";
import {
  __resetVideoPortraitStoreForTests,
  confirmVideoPortrait,
  getLatestVideoPortraitForJob,
  getVideoPortrait,
  saveVideoPortrait,
} from "../../src/video/portrait/store";
import type { VideoPortrait } from "../../src/video/portrait/types";

function portrait(version = 1): VideoPortrait {
  return {
    id: `portrait-${version}`,
    jobId: "job-1",
    version,
    status: "needs_confirmation",
    sourceAssetIds: ["asset-1"],
    analysisBundleIds: ["asset-1"],
    evidenceIds: ["asset-1:signal:0"],
    contentType: "game",
    summary: "一次连续战斗过程",
    timelineUnits: [{
      id: "unit-1",
      sourceAssetId: "asset-1",
      startMs: 1_000,
      endMs: 5_000,
      role: "event",
      summary: "高强度战斗",
      valueSignals: ["entertainment"],
      riskSignals: [],
      evidenceIds: ["asset-1:signal:0"],
    }],
    valueMap: { knowledge: 0, emotion: 0.4, entertainment: 0.9, practical: 0.2, commercial: 0 },
    clipOpportunities: [],
    integrityConstraints: [],
    riskBoundaries: [],
    quality: 0.8,
    degradedReasons: [],
    missingContext: [],
    createdAt: "2026-07-20T00:00:00.000Z",
  };
}

beforeEach(() => __resetVideoPortraitStoreForTests());

describe("video portrait store", () => {
  test("persists and returns the latest portrait version", () => {
    saveVideoPortrait(portrait(1));
    saveVideoPortrait(portrait(2));
    expect(getLatestVideoPortraitForJob("job-1")?.version).toBe(2);
    expect(getVideoPortrait("portrait-1")?.id).toBe("portrait-1");
  });

  test("confirms a portrait", () => {
    saveVideoPortrait(portrait());
    const confirmed = confirmVideoPortrait("portrait-1");
    expect(confirmed?.status).toBe("confirmed");
    expect(confirmed?.confirmedAt).toBeTruthy();
  });
});
