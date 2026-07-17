import { createHash } from "node:crypto";
import { execFile as nodeExecFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { resolveFfmpegBinaries, type FfmpegExecFile } from "../../youtube/highlights/signals/ffmpeg";
import type { VideoTranscriptSegment } from "../analysis-types";
import { getVideoAsset } from "../asset-store";
import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";
import type { AnalysisPolicy, AnalysisTimeRange } from "./policy";
import { buildTranscriptQuality, type VideoTranscriptStageResult } from "./transcript-resolver";

type TranscriptionResult = {
  text: string;
  language?: string;
  segments: Array<{ text: string; startMs: number; endMs: number }>;
};

type GapAsrCacheRecord = VideoTranscriptStageResult & {
  key: string;
  createdAt: string;
};

type ExtractAudio = (videoPath: string, range: AnalysisTimeRange) => Promise<Blob>;
type TranscribeAudio = (audio: Blob) => Promise<TranscriptionResult>;

const STORE_PATH = videoOpsStorePath("asr-cache.json");
const MAX_ASR_CHUNK_MS = 10 * 60_000;
const cache = new Map<string, GapAsrCacheRecord>();
let loaded = false;
const execFileAsync = promisify(nodeExecFile) as unknown as FfmpegExecFile;

function ensureCacheLoaded() {
  if (loaded) return;
  loaded = true;
  for (const [key, value] of Object.entries(readJsonRecordFile<GapAsrCacheRecord>(STORE_PATH))) {
    if (value && typeof value === "object" && value.key === key) cache.set(key, value);
  }
}

function persistCache() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries(cache.entries()));
}

function cacheKey(assetId: string, updatedAt: string, model: string, ranges: AnalysisTimeRange[]) {
  return createHash("sha1")
    .update(JSON.stringify({ assetId, updatedAt, model, ranges }))
    .digest("hex");
}

function splitLongRanges(ranges: AnalysisTimeRange[]) {
  const chunks: AnalysisTimeRange[] = [];
  for (const range of ranges) {
    for (let startMs = range.startMs; startMs < range.endMs; startMs += MAX_ASR_CHUNK_MS) {
      chunks.push({
        startMs,
        endMs: Math.min(range.endMs, startMs + MAX_ASR_CHUNK_MS),
        ...(range.reason ? { reason: range.reason } : {}),
      });
    }
  }
  return chunks;
}

async function readProviderError(response: Response) {
  const text = await response.text();
  try {
    const payload = JSON.parse(text) as { error?: { message?: string } };
    return payload.error?.message || `OpenAI transcription failed with ${response.status}`;
  } catch {
    return `OpenAI transcription failed with ${response.status}`;
  }
}

export function createOpenAiWhisperTranscriber(options: {
  apiKey: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}): TranscribeAudio {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = (options.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");

  return async (audio) => {
    const form = new FormData();
    form.append("file", audio, "audio.mp3");
    form.append("model", "whisper-1");
    form.append("response_format", "verbose_json");
    form.append("timestamp_granularities[]", "segment");
    const response = await fetchImpl(`${baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${options.apiKey}` },
      body: form,
    });
    if (!response.ok) throw new Error(await readProviderError(response));

    const payload = await response.json() as {
      text?: string;
      language?: string;
      segments?: Array<{ text?: string; start?: number; end?: number }>;
    };
    const segments = (payload.segments ?? [])
      .filter((segment) => segment.text?.trim() && Number.isFinite(segment.start) && Number.isFinite(segment.end))
      .map((segment) => ({
        text: segment.text!.trim(),
        startMs: Math.round(segment.start! * 1000),
        endMs: Math.round(segment.end! * 1000),
      }))
      .filter((segment) => segment.endMs > segment.startMs);
    return {
      text: payload.text?.trim() || segments.map((segment) => segment.text).join(" "),
      language: payload.language,
      segments,
    };
  };
}

export function createFfmpegGapAudioExtractor(options: {
  ffmpegPath?: string;
  execFile?: FfmpegExecFile;
} = {}): ExtractAudio {
  return async (videoPath, range) => {
    const ffmpeg = options.ffmpegPath ?? resolveFfmpegBinaries().ffmpeg;
    if (!ffmpeg) throw new Error("FFmpeg is unavailable for ASR audio extraction");
    const workDir = await mkdtemp(join(tmpdir(), "skillharbor-asr-"));
    const outputPath = join(workDir, "gap.mp3");
    try {
      await (options.execFile ?? execFileAsync)(ffmpeg, [
        "-v", "error",
        "-ss", (range.startMs / 1000).toFixed(3),
        "-t", ((range.endMs - range.startMs) / 1000).toFixed(3),
        "-i", videoPath,
        "-vn", "-ac", "1", "-ar", "16000", "-f", "mp3", "-y", outputPath,
      ]);
      return new Blob([await readFile(outputPath)], { type: "audio/mpeg" });
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  };
}

export function createGapAsrService(options: {
  extractAudio: ExtractAudio;
  transcribe: TranscribeAudio;
  model?: string;
}) {
  const model = options.model ?? "whisper-1";
  return async (input: { assetId: string; gapRanges: AnalysisTimeRange[]; policy: AnalysisPolicy }): Promise<VideoTranscriptStageResult & { metrics: VideoTranscriptStageResult["metrics"] & { inputSize: number } }> => {
    const asset = getVideoAsset(input.assetId);
    if (!asset?.storagePath) throw new Error("Local media is unavailable for gap ASR");
    ensureCacheLoaded();
    const ranges = splitLongRanges(input.gapRanges);
    const key = cacheKey(asset.id, asset.updatedAt, model, ranges);
    const cached = cache.get(key);
    const inputSize = ranges.reduce((total, range) => total + Math.max(0, range.endMs - range.startMs), 0);
    if (cached) {
      return structuredClone({
        ...cached,
        metrics: { ...cached.metrics, cacheHit: true, costUnits: 0, inputSize },
      });
    }

    const transcriptSegments: VideoTranscriptSegment[] = [];
    const texts: string[] = [];
    let language: string | undefined;
    for (const [rangeIndex, range] of ranges.entries()) {
      const audio = await options.extractAudio(asset.storagePath, range);
      const result = await options.transcribe(audio);
      if (result.text.trim()) texts.push(result.text.trim());
      language ??= result.language;
      for (const [segmentIndex, segment] of result.segments.entries()) {
        transcriptSegments.push({
          id: `asr_${rangeIndex + 1}_${segmentIndex + 1}`,
          text: segment.text,
          startMs: range.startMs + segment.startMs,
          endMs: Math.min(range.endMs, range.startMs + segment.endMs),
          source: "transcript",
        });
      }
    }

    const result: GapAsrCacheRecord = {
      key,
      createdAt: new Date().toISOString(),
      transcriptText: texts.join("\n") || undefined,
      transcriptSegments,
      transcriptQuality: buildTranscriptQuality({
        segments: transcriptSegments,
        durationMs: asset.durationMs ?? 0,
        provider: "openai-whisper",
        trackKind: "asr",
        language,
      }),
      metrics: {
        provider: "openai-whisper",
        providerVersion: model,
        cacheHit: false,
        costUnits: inputSize / 60_000,
      },
    };
    cache.set(key, result);
    persistCache();
    return structuredClone({ ...result, metrics: { ...result.metrics, inputSize } });
  };
}

export function isGapAsrConfigured() {
  return Boolean((process.env.OPENAI_API_KEY ?? process.env.SKILLHARBOR_OPENAI_API_KEY)?.trim());
}

export function createConfiguredGapAsrService() {
  const apiKey = (process.env.OPENAI_API_KEY ?? process.env.SKILLHARBOR_OPENAI_API_KEY)?.trim();
  if (!apiKey) return undefined;
  return createGapAsrService({
    extractAudio: createFfmpegGapAudioExtractor(),
    transcribe: createOpenAiWhisperTranscriber({
      apiKey,
      baseUrl: process.env.SKILLHARBOR_OPENAI_BASE_URL,
    }),
  });
}

export function __resetAsrCacheForTests() {
  cache.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
