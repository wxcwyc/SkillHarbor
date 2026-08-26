import { describe, expect, test } from "vitest";

import {
  addSubtitle,
  addNarration,
  deleteNarration,
  deleteClip,
  reorderClip,
  splitClip,
  toggleClipEnabled,
  trimClip,
  updateAudio,
  updateNarration,
  updateVoiceoverMode,
} from "../../src/ui/clip/output-plan-editor-state";
import type { OutputTimelineV1 } from "../../src/video/output-plan/types";

function timeline(): OutputTimelineV1 {
  return {
    schemaVersion: 1,
    clips: [
      { id: "clip_1", candidateId: "candidate_1", sourceAssetId: "asset_1", materializedSegmentId: "segment-1", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_1"], evidenceIds: [], startMs: 1_000, endMs: 8_000, role: "hook", title: "片段1", reason: "", riskFlags: [], enabled: true },
      { id: "clip_2", candidateId: "candidate_2", sourceAssetId: "asset_1", videoPortraitId: "portrait_1", portraitTimelineUnitIds: ["unit_2"], evidenceIds: [], startMs: 8_000, endMs: 16_000, role: "proof", title: "片段2", reason: "", riskFlags: [], enabled: true },
    ],
    subtitles: [],
    narration: [],
    audio: { originalVolume: 1, voiceoverVolume: 1, bgm: null },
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

  test("keeps generated narration and subtitles aligned to their clip after timeline edits", () => {
    const value = timeline();
    value.subtitles = [
      { id: "subtitle_1", clipId: "clip_1", startMs: 0, endMs: 7_000, text: "片段一", stylePreset: "clean" },
      { id: "subtitle_2", clipId: "clip_2", startMs: 7_000, endMs: 15_000, text: "片段二", stylePreset: "clean" },
    ];
    value.narration = [
      { id: "narration_1", clipId: "clip_1", startMs: 0, endMs: 7_000, text: "片段一", evidenceIds: ["evidence_1"] },
      { id: "narration_2", clipId: "clip_2", startMs: 7_000, endMs: 15_000, text: "片段二", evidenceIds: ["evidence_2"] },
    ];

    let next = reorderClip(value, "clip_2", "clip_1");
    expect(next.subtitles).toEqual([
      expect.objectContaining({ clipId: "clip_1", startMs: 8_000, endMs: 15_000 }),
      expect.objectContaining({ clipId: "clip_2", startMs: 0, endMs: 8_000 }),
    ]);
    expect(next.narration).toEqual([
      expect.objectContaining({ clipId: "clip_1", startMs: 8_000, endMs: 15_000 }),
      expect.objectContaining({ clipId: "clip_2", startMs: 0, endMs: 8_000 }),
    ]);

    next = trimClip(next, "clip_2", { endMs: 14_000 });
    expect(next.subtitles.find((item) => item.clipId === "clip_1")).toMatchObject({ startMs: 6_000, endMs: 13_000 });
    expect(deleteClip(next, "clip_2").subtitles.map((item) => item.clipId)).toEqual(["clip_1"]);
  });

  test("splits a clip at the playhead while preserving its source references", () => {
    const next = splitClip(timeline(), "clip_1", 4_000);
    expect(next.clips).toHaveLength(3);
    expect(next.clips.slice(0, 2)).toEqual([
      expect.objectContaining({ startMs: 1_000, endMs: 4_000, sourceAssetId: "asset_1", candidateId: "candidate_1", materializedSegmentId: "segment-1" }),
      expect.objectContaining({ startMs: 4_000, endMs: 8_000, sourceAssetId: "asset_1", candidateId: "candidate_1", materializedSegmentId: "segment-1" }),
    ]);
    expect(() => splitClip(timeline(), "clip_1", 1_200)).toThrow(/split point/i);
  });

  test("adds editable subtitles and persists bounded audio controls", () => {
    let next = addSubtitle(timeline(), { startMs: 1_000, endMs: 4_000, text: "关键操作", stylePreset: "emphasis" });
    expect(next.subtitles[0]).toMatchObject({ text: "关键操作", stylePreset: "emphasis" });
    next.audio.voiceoverMode = "commentary";
    next.audio.voiceoverStrategy = { source: "system", version: "voiceover-policy-v1", contentType: "game", objective: "growth", reason: "游戏短评" };
    next = updateAudio(next, { originalVolume: 0.7, bgm: { url: "https://cdn.example.com/bgm.mp3", volume: 0.3, startMs: 0, endMs: 16_000, fadeInMs: 500, fadeOutMs: 800 } });
    expect(next.audio).toMatchObject({ originalVolume: 0.7, bgm: { volume: 0.3, fadeOutMs: 800 } });
    expect(next.audio).toMatchObject({ voiceoverMode: "commentary", voiceoverStrategy: { source: "system" } });
  });

  test("adds and edits evidence-backed narration without losing provenance", () => {
    let next = addNarration(timeline(), { startMs: 1_000, endMs: 4_000, text: "关键操作改变局面", evidenceIds: ["evidence_1"] });
    const id = next.narration[0]!.id;
    expect(next.narration[0]).toMatchObject({ text: "关键操作改变局面", evidenceIds: ["evidence_1"], voiceover: { status: "queued" } });
    next = updateNarration(next, id, { text: "关键操作完成反转" });
    expect(next.narration[0]?.text).toBe("关键操作完成反转");
    expect(deleteNarration(next, id).narration).toEqual([]);
  });

  test("marks manual voiceover mode changes as user overrides with safe mix defaults", () => {
    const value = timeline();
    value.audio.voiceoverStrategy = { source: "system", version: "voiceover-policy-v1", contentType: "game", objective: "growth", reason: "系统推荐" };
    value.narration = [{ id: "narration_1", startMs: 0, endMs: 5_000, text: "短评", evidenceIds: ["evidence_1"] }];

    const commentary = updateVoiceoverMode(value, "commentary");
    expect(commentary.audio).toMatchObject({
      voiceoverMode: "commentary",
      originalVolume: 0.8,
      voiceoverVolume: 0.9,
      voiceoverStrategy: { source: "user_override", contentType: "game", objective: "growth" },
    });

    const original = updateVoiceoverMode(value, "original");
    expect(original.audio).toMatchObject({ voiceoverMode: "original", originalVolume: 1, voiceoverVolume: 0 });
    expect(original.narration).toEqual([]);
    expect(original.subtitles).toEqual([]);
  });

  test("keeps one continuous narration across the composed duration and realigns subtitle cues after editing", () => {
    const value = timeline();
    value.narration = [{
      id: "narration_full",
      startMs: 0,
      endMs: 15_000,
      text: "第一句完整口播。第二句继续介绍。",
      evidenceIds: ["evidence_1", "evidence_2"],
    }];
    value.subtitles = [
      { id: "subtitle_1", clipId: "clip_1", startMs: 0, endMs: 7_000, text: "第一句完整口播。", stylePreset: "clean" },
      { id: "subtitle_2", clipId: "clip_2", startMs: 7_000, endMs: 15_000, text: "第二句继续介绍。", stylePreset: "clean" },
    ];

    const edited = updateNarration(value, "narration_full", { text: "朋友式开场自然一些，中间继续把这个游戏值得看的地方讲清楚，最后再邀请关注。" });
    expect(edited.subtitles.map((item) => item.text).join("")).toBe(edited.narration[0]!.text);
    expect(edited.narration[0]?.voiceover).toEqual({ status: "queued" });

    const trimmed = trimClip(edited, "clip_2", { endMs: 14_000 });
    expect(trimmed.narration[0]).toMatchObject({ startMs: 0, endMs: 13_000 });
  });
});
