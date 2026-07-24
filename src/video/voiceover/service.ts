import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { NarrationItem, OutputPlan } from "../output-plan/types";

export type VoiceoverArtifact = {
  id: string;
  jobId: string;
  outputPlanId: string;
  narrationId: string;
  storagePath: string;
  mimeType: "audio/mpeg" | "audio/wav";
  sizeBytes: number;
  durationMs: number;
};

export type VoiceoverAdapter = {
  id?: string;
  synthesize(input: {
    text: string;
    outputPath: string;
    narrationId: string;
    outputPlanId: string;
    jobId: string;
    language: "zh-CN" | "en-US";
    voice: string;
    speed: number;
  }): Promise<Omit<VoiceoverArtifact, "id" | "jobId" | "outputPlanId" | "narrationId">>;
};

export function configuredVoiceoverAdapter(): VoiceoverAdapter | undefined {
  const apiKey = (process.env.OPENAI_API_KEY ?? process.env.SKILLHARBOR_LLM_API_KEY)?.trim();
  if (!apiKey) return undefined;
  const endpoint = process.env.SKILLHARBOR_TTS_BASE_URL ?? "https://api.openai.com/v1/audio/speech";
  const model = process.env.SKILLHARBOR_TTS_MODEL ?? "gpt-4o-mini-tts";
  return {
    id: `openai:${model}`,
    async synthesize(input) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          voice: input.voice,
          speed: input.speed,
          input: input.text,
          instructions: input.language === "en-US" ? "Use natural English pronunciation." : "使用自然、清晰的普通话。",
          response_format: "mp3",
        }),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw new Error(`TTS request failed (${response.status})${detail ? `: ${detail.slice(0, 240)}` : ""}`);
      }
      const audio = Buffer.from(await response.arrayBuffer());
      await mkdir(dirname(input.outputPath), { recursive: true });
      await writeFile(input.outputPath, audio);
      return { storagePath: input.outputPath, mimeType: "audio/mpeg" as const, sizeBytes: audio.byteLength, durationMs: 0 };
    },
  };
}

type Input = {
  outputPlan: Pick<OutputPlan, "id" | "jobId" | "timeline">;
  narration: NarrationItem[];
  workDir: string;
};

export async function synthesizeNarrationVoiceover(input: Input, adapter?: VoiceoverAdapter) {
  if (!adapter) {
    return {
      items: input.narration.map((item): NarrationItem => ({
        ...structuredClone(item),
        voiceover: { status: "degraded", reason: "tts_provider_unavailable" },
      })),
      artifacts: [] as VoiceoverArtifact[],
      degradedReason: "tts_provider_unavailable",
    };
  }

  const items: NarrationItem[] = [];
  const artifacts: VoiceoverArtifact[] = [];
  const voice = input.outputPlan.timeline.audio.voice ?? {
    language: "zh-CN" as const,
    voice: process.env.SKILLHARBOR_TTS_VOICE ?? "alloy",
    speed: 1,
  };
  for (const item of input.narration) {
    try {
      const generated = await adapter.synthesize({
        text: item.text,
        outputPath: join(input.workDir, `${item.id}.mp3`),
        narrationId: item.id,
        outputPlanId: input.outputPlan.id,
        jobId: input.outputPlan.jobId,
        language: voice.language,
        voice: voice.voice,
        speed: voice.speed,
      });
      const artifact: VoiceoverArtifact = {
        id: `voiceover_${Math.random().toString(36).slice(2, 10)}`,
        jobId: input.outputPlan.jobId,
        outputPlanId: input.outputPlan.id,
        narrationId: item.id,
        ...generated,
        durationMs: generated.durationMs || item.endMs - item.startMs,
      };
      artifacts.push(artifact);
      items.push({ ...structuredClone(item), voiceover: { status: "ready", artifactId: artifact.id, storagePath: artifact.storagePath } });
    } catch (error) {
      items.push({
        ...structuredClone(item),
        voiceover: { status: "failed", reason: error instanceof Error ? error.message : "tts_generation_failed" },
      });
    }
  }
  return { items, artifacts };
}
