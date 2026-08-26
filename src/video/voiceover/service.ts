import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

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

export const SUPPORTED_TTS_VOICES = ["marin", "cedar", "alloy", "coral", "nova", "sage", "verse"] as const;

type VoiceSettings = {
  language: "zh-CN" | "en-US";
  voice: string;
  speed: number;
};

const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  language: "zh-CN",
  voice: "alloy",
  speed: 1,
};
const execFileAsync = promisify(execFile);
const VOICEOVER_HEAD_MS = 250;
const VOICEOVER_TAIL_MS = 650;
const MIN_PLAYBACK_RATE = 0.9;
const MAX_PLAYBACK_RATE = 1.1;
const MIN_NARRATION_WINDOW_COVERAGE = 0.8;

type ProbeRunner = (
  file: string,
  args: string[],
) => Promise<{ stdout: string | Buffer }>;

export async function probeAudioDurationMs(storagePath: string, run: ProbeRunner = execFileAsync) {
  const result = await run("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1",
    storagePath,
  ]);
  const durationSeconds = Number(String(result.stdout).trim());
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new Error("tts_duration_unavailable");
  }
  return Math.round(durationSeconds * 1_000);
}

export function fitVoiceoverToNarrationWindow(durationMs: number, startMs: number, endMs: number) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return { status: "failed" as const, reason: "tts_duration_unavailable" };
  }
  const targetDurationMs = Math.max(500, endMs - startMs - VOICEOVER_HEAD_MS - VOICEOVER_TAIL_MS);
  const rawRate = durationMs / targetDurationMs;
  if (rawRate > MAX_PLAYBACK_RATE) {
    return { status: "failed" as const, reason: "tts_duration_mismatch_long" };
  }
  const playbackRate = Math.max(MIN_PLAYBACK_RATE, rawRate);
  if (durationMs / playbackRate / targetDurationMs < MIN_NARRATION_WINDOW_COVERAGE) {
    return { status: "failed" as const, reason: "tts_duration_mismatch_short" };
  }
  return {
    status: "ready" as const,
    durationMs,
    playbackRate: Math.round(playbackRate * 1_000) / 1_000,
    startOffsetMs: VOICEOVER_HEAD_MS,
  };
}

function logVoiceoverFailure(details: {
  jobId: string;
  outputPlanId: string;
  narrationId: string;
  adapterId: string;
  reason: string;
  targetDurationMs?: number;
  actualDurationMs?: number;
  requiredPlaybackRate?: number;
  httpStatus?: number;
}) {
  console.error(`[VideoOps][Voiceover] generation.failed ${JSON.stringify(details)}`);
}

function safeVoiceoverError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const status = message.match(/^TTS request failed \((\d{3})\)/)?.[1];
  if (status) return { reason: "tts_request_failed", httpStatus: Number(status) };
  if (/^tts_[a-z_]+$/.test(message)) return { reason: message };
  return { reason: "tts_generation_failed" };
}

function normalizeVoiceSettings(voice?: Partial<VoiceSettings> | null): VoiceSettings {
  const language = voice?.language;
  const voiceName = voice?.voice;
  const speed = voice?.speed;
  return {
    language: language === "en-US" ? "en-US" : "zh-CN",
    voice: typeof voiceName === "string" && voiceName.trim() ? voiceName.trim() : DEFAULT_VOICE_SETTINGS.voice,
    speed: Number.isFinite(speed) ? Number(speed) : DEFAULT_VOICE_SETTINGS.speed,
  };
}

function normalizeEvidenceIds(evidenceIds: string[]) {
  return [...new Set(evidenceIds.filter(Boolean))].sort();
}

export function createNarrationVoiceoverFingerprint(narration: Pick<NarrationItem, "id" | "text" | "startMs" | "endMs" | "evidenceIds">, voice?: Partial<VoiceSettings> | null) {
  const normalizedVoice = normalizeVoiceSettings(voice);
  return JSON.stringify({
    narrationId: narration.id,
    text: narration.text,
    startMs: narration.startMs,
    endMs: narration.endMs,
    evidenceIds: normalizeEvidenceIds(narration.evidenceIds),
    language: normalizedVoice.language,
    voice: normalizedVoice.voice,
    speed: normalizedVoice.speed,
  });
}

function configuredTts() {
  const apiKey = (process.env.OPENAI_API_KEY ?? process.env.SKILLHARBOR_LLM_API_KEY)?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    endpoint: process.env.SKILLHARBOR_TTS_BASE_URL ?? "https://api.openai.com/v1/audio/speech",
    model: process.env.SKILLHARBOR_TTS_MODEL ?? "gpt-4o-mini-tts",
  };
}

async function requestConfiguredVoiceAudio(input: VoiceSettings & { text: string }) {
  const config = configuredTts();
  if (!config) throw new Error("tts_provider_unavailable");
  const response = await fetch(config.endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.model,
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
  return Buffer.from(await response.arrayBuffer());
}

export async function synthesizeVoicePreview(input: VoiceSettings & { text: string }) {
  const text = input.text.trim();
  if (!text || text.length > 500) throw new Error("invalid_preview_text");
  if (!SUPPORTED_TTS_VOICES.includes(input.voice as typeof SUPPORTED_TTS_VOICES[number])) throw new Error("invalid_voice");
  if (!["zh-CN", "en-US"].includes(input.language) || input.speed < 0.5 || input.speed > 2) throw new Error("invalid_voice_settings");
  return requestConfiguredVoiceAudio({ ...input, text });
}

export function configuredVoiceoverAdapter(): VoiceoverAdapter | undefined {
  const config = configuredTts();
  if (!config) return undefined;
  return {
    id: `openai:${config.model}`,
    async synthesize(input) {
      const audio = await requestConfiguredVoiceAudio(input);
      await mkdir(dirname(input.outputPath), { recursive: true });
      await writeFile(input.outputPath, audio);
      const durationMs = await probeAudioDurationMs(input.outputPath);
      return { storagePath: input.outputPath, mimeType: "audio/mpeg" as const, sizeBytes: audio.byteLength, durationMs };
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
  const voice = normalizeVoiceSettings(input.outputPlan.timeline.audio.voice ?? {
    ...DEFAULT_VOICE_SETTINGS,
    voice: process.env.SKILLHARBOR_TTS_VOICE ?? DEFAULT_VOICE_SETTINGS.voice,
  });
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
      const timing = fitVoiceoverToNarrationWindow(generated.durationMs, item.startMs, item.endMs);
      if (timing.status === "failed") {
        const targetDurationMs = Math.max(500, item.endMs - item.startMs - VOICEOVER_HEAD_MS - VOICEOVER_TAIL_MS);
        logVoiceoverFailure({
          jobId: input.outputPlan.jobId,
          outputPlanId: input.outputPlan.id,
          narrationId: item.id,
          adapterId: adapter.id ?? "configured",
          reason: timing.reason,
          targetDurationMs,
          actualDurationMs: generated.durationMs,
          requiredPlaybackRate: Math.round((generated.durationMs / targetDurationMs) * 1_000) / 1_000,
        });
        items.push({ ...structuredClone(item), voiceover: timing });
        continue;
      }
      const artifact: VoiceoverArtifact = {
        id: `voiceover_${Math.random().toString(36).slice(2, 10)}`,
        jobId: input.outputPlan.jobId,
        outputPlanId: input.outputPlan.id,
        narrationId: item.id,
        ...generated,
        durationMs: generated.durationMs,
      };
      artifacts.push(artifact);
      items.push({
        ...structuredClone(item),
        voiceover: {
          ...timing,
          artifactId: artifact.id,
          storagePath: artifact.storagePath,
        },
      });
    } catch (error) {
      logVoiceoverFailure({
        jobId: input.outputPlan.jobId,
        outputPlanId: input.outputPlan.id,
        narrationId: item.id,
        adapterId: adapter.id ?? "configured",
        ...safeVoiceoverError(error),
      });
      items.push({
        ...structuredClone(item),
        voiceover: { status: "failed", reason: error instanceof Error ? error.message : "tts_generation_failed" },
      });
    }
  }
  return { items, artifacts };
}
