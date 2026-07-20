import { execFile as nodeExecFile } from "node:child_process";
import { promisify } from "node:util";

import { isFfmpegUnavailableError, resolveFfmpegBinaries, type FfmpegExecFile } from "../../youtube/highlights/signals/ffmpeg";
import type { HighlightSignal } from "../../youtube/highlights/signals/types";

export type AudioEnergyWindow = {
  startMs: number;
  endMs: number;
  rmsDb: number;
  energy: number;
  speechActive: boolean;
};

export type AudioTimeline = {
  windows: AudioEnergyWindow[];
  silences: Array<{ startMs: number; endMs: number }>;
};

export type AudioTimelineAnalyzer = {
  analyze(): Promise<AudioTimeline>;
};

const execFileAsync = promisify(nodeExecFile) as unknown as FfmpegExecFile;

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

function parseSilences(stderr: string) {
  const starts = [...stderr.matchAll(/silence_start:\s*([\d.]+)/g)].map((match) => Number(match[1]));
  const silences: AudioTimeline["silences"] = [];
  let index = 0;
  for (const match of stderr.matchAll(/silence_end:\s*([\d.]+)/g)) {
    const endSeconds = Number(match[1]);
    const startSeconds = starts[index++] ?? endSeconds;
    if (Number.isFinite(startSeconds) && Number.isFinite(endSeconds) && endSeconds >= startSeconds) {
      silences.push({ startMs: Math.round(startSeconds * 1000), endMs: Math.round(endSeconds * 1000) });
    }
  }
  return silences;
}

export function parseAudioTimelineOutput(stdout: string, stderr: string): AudioTimeline {
  const windows: AudioEnergyWindow[] = [];
  let pendingStartMs: number | null = null;
  for (const line of stdout.split("\n")) {
    const time = Number((line.match(/pts_time:([\d.]+)/) ?? [])[1]);
    if (Number.isFinite(time)) {
      pendingStartMs = Math.round(time * 1000);
      continue;
    }
    const rmsValue = (line.match(/lavfi\.astats\.Overall\.RMS_level=([^\s]+)/) ?? [])[1];
    if (pendingStartMs === null || !rmsValue) continue;
    const parsed = Number(rmsValue);
    const rmsDb = Number.isFinite(parsed) ? parsed : -60;
    const energy = clamp01((rmsDb + 60) / 60);
    windows.push({
      startMs: pendingStartMs,
      endMs: pendingStartMs + 1_000,
      rmsDb,
      energy,
      speechActive: rmsDb > -48,
    });
    pendingStartMs = null;
  }
  return { windows, silences: parseSilences(stderr) };
}

function speechSignals(windows: AudioEnergyWindow[]): HighlightSignal[] {
  const signals: HighlightSignal[] = [];
  let active: { startMs: number; endMs: number; totalEnergy: number; count: number } | null = null;
  const flush = () => {
    if (!active) return;
    signals.push({
      kind: "speechActivity",
      startMs: active.startMs,
      endMs: active.endMs,
      score: active.totalEnergy / active.count,
      evidence: { windowCount: active.count },
    });
    active = null;
  };
  for (const window of windows) {
    if (!window.speechActive) {
      flush();
      continue;
    }
    if (active && window.startMs <= active.endMs + 100) {
      active.endMs = window.endMs;
      active.totalEnergy += window.energy;
      active.count += 1;
    } else {
      flush();
      active = { startMs: window.startMs, endMs: window.endMs, totalEnergy: window.energy, count: 1 };
    }
  }
  flush();
  return signals;
}

export function audioTimelineToSignals(timeline: AudioTimeline, durationMs?: number): HighlightSignal[] {
  const signals = [
    ...timeline.windows
      .filter((window) => window.energy >= 0.7)
      .map((window): HighlightSignal => ({
        kind: "audioPeak",
        startMs: window.startMs,
        endMs: window.endMs,
        score: window.energy,
        evidence: { rmsDb: window.rmsDb, energy: window.energy },
      })),
    ...speechSignals(timeline.windows),
    ...timeline.silences.map((silence): HighlightSignal => ({
      kind: "silenceBreak",
      startMs: silence.endMs,
      endMs: silence.endMs + 5_000,
      score: 0.6,
      evidence: { silenceStartMs: silence.startMs, silenceEndMs: silence.endMs },
    })),
  ];
  if (durationMs === undefined) return signals;
  return signals
    .filter((signal) => signal.startMs < durationMs)
    .map((signal) => ({ ...signal, endMs: Math.min(signal.endMs, durationMs) }))
    .filter((signal) => signal.endMs > signal.startMs);
}

export function createFfmpegAudioTimelineAnalyzer(
  videoPath: string,
  options: { ffmpegPath?: string; execFile?: FfmpegExecFile } = {},
): AudioTimelineAnalyzer {
  return {
    async analyze() {
      const ffmpeg = options.ffmpegPath ?? resolveFfmpegBinaries().ffmpeg;
      if (!ffmpeg) throw new Error("FFmpeg is unavailable for windowed audio analysis");
      const { stdout, stderr } = await (options.execFile ?? execFileAsync)(ffmpeg, [
        "-v", "info", "-i", videoPath, "-vn",
        "-af", "aresample=16000,silencedetect=n=-35dB:d=0.5,asetnsamples=n=16000:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-",
        "-f", "null", "-",
      ]);
      return parseAudioTimelineOutput(stdout, stderr);
    },
  };
}

export async function extractWindowedAudioSignals(videoPath: string, durationMs?: number) {
  try {
    const timeline = await createFfmpegAudioTimelineAnalyzer(videoPath).analyze();
    return { available: true as const, signals: audioTimelineToSignals(timeline, durationMs) };
  } catch (error) {
    if (isFfmpegUnavailableError(error)) return { available: false as const };
    throw error;
  }
}
