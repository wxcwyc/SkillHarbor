import { describe, expect, test } from "vitest";

import {
  addSubtitle,
  deleteClip,
  reorderClip,
  splitClip,
  toggleClipEnabled,
  trimClip,
  updateAudio,
} from "../../src/ui/clip/output-plan-editor-state";
import type { OutputTimelineV1 } from "../../src/video/output-plan/types";

function timeline(): OutputTimelineV1 {
  return {
    schemaVersion: 1,
    clips: [
      { id: "clip_1", candidateId: "candidate_1", sourceAssetId: "asset_1", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_1"], evidenceIds: [], startMs: 1_000, endMs: 8_000, role: "hook", title: "片段1", reason: "", riskFlags: [], enabled: true },
      { id: "clip_2", candidateId: "candidate_2", sourceAssetId: "asset_1", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_2"], evidenceIds: [], startMs: 8_000, endMs: 16_000, role: "proof", title: "片段2", reason: "", riskFlags: [], enabled: true },
    ],
    subtitles: [],
    audio: { originalVolume: 1, bgm: null },
  };
}

describe("output plan editor state", () => {
  test("reorders, trims, toggles and deletes clips without losing provenance", () => {
    let next = reorderClip(timeline(), "clip_2", "clip_1");
    expect(next.clips.map((clip) => clip.id)).toEqual(["clip_2", "clip_1"]);
    next = trimClip(next, "clip_1", { startMs: 2_000, endMs: 7_000 });
    expect(next.clips[1]).toMatchObject({ candidateId: "candidate_1", sourceAssetId: "asset_1", startMs: 2_000, endMs: 7_000 });
    next = toggleClipEnabled(next, "clip_1");
    expect(next.clips[1]?.enabled).toBe(false);
    expect(deleteClip(next, "clip_1").clips.map((clip) => clip.id)).toEqual(["clip_2"]);
  });

  test("splits a clip at the playhead while preserving its source references", () => {
    const next = splitClip(timeline(), "clip_1", 4_000);
    expect(next.clips).toHaveLength(3);
    expect(next.clips.slice(0, 2)).toEqual([
      expect.objectContaining({ startMs: 1_000, endMs: 4_000, sourceAssetId: "asset_1", candidateId: "candidate_1" }),
      expect.objectContaining({ startMs: 4_000, endMs: 8_000, sourceAssetId: "asset_1", candidateId: "candidate_1" }),
    ]);
    expect(() => splitClip(timeline(), "clip_1", 1_200)).toThrow(/split point/i);
  });

  test("adds editable subtitles and persists bounded audio controls", () => {
    let next = addSubtitle(timeline(), { startMs: 1_000, endMs: 4_000, text: "关键操作", stylePreset: "emphasis" });
    expect(next.subtitles[0]).toMatchObject({ text: "关键操作", stylePreset: "emphasis" });
    next = updateAudio(next, { originalVolume: 0.7, bgm: { url: "https://cdn.example.com/bgm.mp3", volume: 0.3, startMs: 0, endMs: 16_000, fadeInMs: 500, fadeOutMs: 800 } });
    expect(next.audio).toMatchObject({ originalVolume: 0.7, bgm: { volume: 0.3, fadeOutMs: 800 } });
  });
});
