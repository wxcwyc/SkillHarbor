import { describe, expect, test, vi } from "vitest";

import {
  createNarrationVoiceoverFingerprint,
  fitVoiceoverToNarrationWindow,
  probeAudioDurationMs,
  SUPPORTED_TTS_VOICES,
  synthesizeNarrationVoiceover,
} from "../../src/video/voiceover/service";
import type { NarrationItem, OutputPlan } from "../../src/video/output-plan/types";

function narration(): NarrationItem {
  return { id: "narration_1", startMs: 0, endMs: 2_000, text: "关键操作改变了局面", evidenceIds: ["evidence_1"], voiceover: { status: "queued" } };
}

const plan = {
  id: "output_1",
  jobId: "job_1",
  timeline: {
    audio: {
      voice: { language: "zh-CN", voice: "nova", speed: 1.2 },
    },
  },
} as OutputPlan;

describe("voiceover service", () => {
  test("includes OpenAI's recommended high-quality voices", () => {
    expect(SUPPORTED_TTS_VOICES).toEqual(expect.arrayContaining(["marin", "cedar"]));
  });

  test("creates a stable narration fingerprint from content and voice settings", () => {
    const item = narration();
    const voice = plan.timeline.audio.voice!;

    const fingerprint = createNarrationVoiceoverFingerprint(item, voice);
    const reorderedEvidence = createNarrationVoiceoverFingerprint({ ...item, evidenceIds: [...item.evidenceIds].reverse() }, voice);
    const changedText = createNarrationVoiceoverFingerprint({ ...item, text: `${item.text}变化` }, voice);
    const changedVoice = createNarrationVoiceoverFingerprint(item, { ...voice, speed: 1.4 });

    expect(reorderedEvidence).toBe(fingerprint);
    expect(changedText).not.toBe(fingerprint);
    expect(changedVoice).not.toBe(fingerprint);
  });

  test("preserves narration and reports a visible degradation without a TTS provider", async () => {
    const result = await synthesizeNarrationVoiceover({ outputPlan: plan, narration: [narration()], workDir: "/tmp/voiceover" });

    expect(result.items[0]).toMatchObject({ text: "关键操作改变了局面", voiceover: { status: "degraded", reason: "tts_provider_unavailable" } });
    expect(result.artifacts).toEqual([]);
  });

  test("uses an injected provider and returns output-plan-owned audio artifacts", async () => {
    const synthesize = vi.fn().mockResolvedValue({ storagePath: "/tmp/voiceover/narration_1.mp3", mimeType: "audio/mpeg", sizeBytes: 456, durationMs: 1_000 });
    const result = await synthesizeNarrationVoiceover({ outputPlan: plan, narration: [narration()], workDir: "/tmp/voiceover" }, { synthesize });

    expect(synthesize).toHaveBeenCalledWith(expect.objectContaining({
      text: "关键操作改变了局面",
      outputPlanId: "output_1",
      jobId: "job_1",
      language: "zh-CN",
      voice: "nova",
      speed: 1.2,
    }));
    expect(result.items[0]).toMatchObject({
      voiceover: {
        status: "ready",
        artifactId: expect.any(String),
        storagePath: "/tmp/voiceover/narration_1.mp3",
        durationMs: 1_000,
        playbackRate: expect.any(Number),
        startOffsetMs: 250,
      },
    });
    expect(result.artifacts[0]).toMatchObject({ outputPlanId: "output_1", jobId: "job_1", mimeType: "audio/mpeg", sizeBytes: 456 });
  });

  test("fits measured audio into a narration window with head and tail room", () => {
    expect(fitVoiceoverToNarrationWindow(17_800, 0, 19_378)).toMatchObject({
      status: "ready",
      durationMs: 17_800,
      startOffsetMs: 250,
      playbackRate: 0.963,
    });
  });

  test("keeps a mildly short voiceover natural and leaves the remaining timeline silent", () => {
    expect(fitVoiceoverToNarrationWindow(17_376, 0, 22_875)).toEqual({
      status: "ready",
      durationMs: 17_376,
      playbackRate: 0.9,
      startOffsetMs: 250,
    });
    expect(fitVoiceoverToNarrationWindow(18_528, 0, 22_875)).toEqual({
      status: "ready",
      durationMs: 18_528,
      playbackRate: 0.9,
      startOffsetMs: 250,
    });
  });

  test("rejects a severely short voiceover that cannot cover the narration window", () => {
    expect(fitVoiceoverToNarrationWindow(10_000, 0, 19_378)).toEqual({
      status: "failed",
      reason: "tts_duration_mismatch_short",
    });
  });

  test("logs a redacted timing failure with actionable duration metrics", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const item = {
      ...narration(),
      endMs: 22_080,
      text: "secret narration text that must not be logged",
    };
    const synthesize = vi.fn().mockResolvedValue({
      storagePath: "/tmp/voiceover/narration_1.mp3",
      mimeType: "audio/mpeg",
      sizeBytes: 609_792,
      durationMs: 38_112,
    });

    const result = await synthesizeNarrationVoiceover(
      { outputPlan: plan, narration: [item], workDir: "/tmp/voiceover" },
      { id: "test-tts", synthesize },
    );

    expect(result.items[0]?.voiceover).toEqual({
      status: "failed",
      reason: "tts_duration_mismatch_long",
    });
    expect(log).toHaveBeenCalledTimes(1);
    const message = String(log.mock.calls[0]?.[0]);
    const prefix = "[VideoOps][Voiceover] generation.failed ";
    expect(message.startsWith(prefix)).toBe(true);
    expect(JSON.parse(message.slice(prefix.length))).toMatchObject({
      jobId: "job_1",
      outputPlanId: "output_1",
      narrationId: "narration_1",
      adapterId: "test-tts",
      reason: "tts_duration_mismatch_long",
      targetDurationMs: 21_180,
      actualDurationMs: 38_112,
      requiredPlaybackRate: 1.799,
    });
    expect(message).not.toContain(item.text);
    log.mockRestore();
  });

  test("reads generated audio duration from ffprobe output", async () => {
    const run = vi.fn().mockResolvedValue({ stdout: "17.842000\n" });

    await expect(probeAudioDurationMs("/tmp/voiceover.mp3", run)).resolves.toBe(17_842);
    expect(run).toHaveBeenCalledWith("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      "/tmp/voiceover.mp3",
    ]);
  });
});
