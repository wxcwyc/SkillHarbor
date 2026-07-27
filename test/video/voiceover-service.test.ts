import { describe, expect, test, vi } from "vitest";

import { createNarrationVoiceoverFingerprint, synthesizeNarrationVoiceover } from "../../src/video/voiceover/service";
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
    const synthesize = vi.fn().mockResolvedValue({ storagePath: "/tmp/voiceover/narration_1.mp3", mimeType: "audio/mpeg", sizeBytes: 456, durationMs: 1_900 });
    const result = await synthesizeNarrationVoiceover({ outputPlan: plan, narration: [narration()], workDir: "/tmp/voiceover" }, { synthesize });

    expect(synthesize).toHaveBeenCalledWith(expect.objectContaining({
      text: "关键操作改变了局面",
      outputPlanId: "output_1",
      jobId: "job_1",
      language: "zh-CN",
      voice: "nova",
      speed: 1.2,
    }));
    expect(result.items[0]).toMatchObject({ voiceover: { status: "ready", artifactId: expect.any(String), storagePath: "/tmp/voiceover/narration_1.mp3" } });
    expect(result.artifacts[0]).toMatchObject({ outputPlanId: "output_1", jobId: "job_1", mimeType: "audio/mpeg", sizeBytes: 456 });
  });
});
