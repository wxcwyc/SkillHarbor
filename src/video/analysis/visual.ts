import { createHash } from "node:crypto";
import { execFile as nodeExecFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { resolveApiKeyConnection } from "../../llm/auth/api-key";
import type { ResolvedLlmConnection } from "../../llm/auth/types";
import { requestProviderStructuredJson } from "../../llm/provider";
import { resolveFfmpegBinaries, type FfmpegExecFile } from "../../youtube/highlights/signals/ffmpeg";
import type { HighlightSignal } from "../../youtube/highlights/signals/types";
import { getVideoAsset } from "../asset-store";
import { resolveVideoOpsLlmConnection } from "../llm-connection";
import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "../persistence";
import type { AnalysisPolicy, AnalysisTimeRange } from "./policy";
import { computeFrameTechnicalMetrics, type FrameTechnicalMetrics } from "./frame-metrics";
import type { OcrRegion } from "./ocr-change";
import { createTesseractFrameOcr } from "./tesseract-ocr";

export type ExtractedVisualFrame = {
  timestampMs: number;
  image: Blob;
  perceptualHash: string;
  technicalMetrics?: FrameTechnicalMetrics;
};

export type FrameOcrResult = {
  timestampMs: number;
  text: string;
  confidence: number;
  regions?: OcrRegion[];
};

export type VisualModelResult = {
  summary: string;
  ocrText: string[];
  provider: string;
  model: string;
  frameObservations: Array<{ timestampMs: number; text: string }>;
};

export type VisualAnalysisResult = {
  visualSummary?: string;
  ocrText: string[];
  signals: HighlightSignal[];
  metrics: {
    provider?: string;
    providerVersion?: string;
    cacheHit: boolean;
    costUnits: number;
    inputSize: number;
  };
};

type VisualCacheRecord = {
  key: string;
  result: Omit<VisualAnalysisResult, "metrics"> & {
    provider: string;
    providerVersion: string;
  };
  createdAt: string;
};

export type ExtractFrames = (input: {
  videoPath: string;
  timestampsMs: number[];
}) => Promise<ExtractedVisualFrame[]>;

type RunOcr = (frames: ExtractedVisualFrame[]) => Promise<FrameOcrResult[]>;
type AnalyzeFrames = (input: {
  frames: ExtractedVisualFrame[];
  windows: AnalysisTimeRange[];
}) => Promise<VisualModelResult>;

const CACHE_PATH = videoOpsStorePath("visual-cache.json");
const visualCache = new Map<string, VisualCacheRecord>();
let cacheLoaded = false;
const execFileAsync = promisify(nodeExecFile) as unknown as FfmpegExecFile;

function ensureCacheLoaded() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  for (const [key, record] of Object.entries(readJsonRecordFile<VisualCacheRecord>(CACHE_PATH))) {
    if (record && typeof record === "object" && record.key === key) visualCache.set(key, record);
  }
}

function persistCache() {
  writeJsonRecordFile(CACHE_PATH, Object.fromEntries(visualCache.entries()));
}

function coarseTimestamps(durationMs: number, budget: number) {
  const timestamps: number[] = [];
  for (let timestampMs = 0; timestampMs < durationMs && timestamps.length < budget; timestampMs += 15_000) {
    timestamps.push(timestampMs);
  }
  return timestamps;
}

function hammingDistance(a: string, b: string) {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let distance = 0;
  for (let index = 0; index < a.length; index += 1) {
    const left = Number.parseInt(a[index]!, 16);
    const right = Number.parseInt(b[index]!, 16);
    let value = left ^ right;
    while (value) {
      distance += value & 1;
      value >>= 1;
    }
  }
  return distance;
}

function dedupeFrames(frames: ExtractedVisualFrame[]) {
  const unique: ExtractedVisualFrame[] = [];
  for (const frame of frames.sort((a, b) => a.timestampMs - b.timestampMs)) {
    if (!unique.some((candidate) => hammingDistance(candidate.perceptualHash, frame.perceptualHash) <= 4)) {
      unique.push(frame);
    }
  }
  return unique;
}

function windowTimestamps(window: AnalysisTimeRange, framesPerWindow: number) {
  const duration = Math.max(1, window.endMs - window.startMs);
  return Array.from({ length: framesPerWindow }, (_, index) =>
    Math.round(window.startMs + duration * ((index + 1) / (framesPerWindow + 1)))
  );
}

function dedupeWindows(windows: AnalysisTimeRange[], budget: number) {
  const selected: AnalysisTimeRange[] = [];
  for (const window of windows) {
    if (window.endMs <= window.startMs) continue;
    if (!selected.some((candidate) =>
      Math.max(candidate.startMs, window.startMs) < Math.min(candidate.endMs, window.endMs)
    )) {
      selected.push(window);
    }
    if (selected.length >= budget) break;
  }
  return selected;
}

function ocrWindows(results: FrameOcrResult[], durationMs: number): AnalysisTimeRange[] {
  return results
    .filter((result) => result.text.trim() && result.confidence >= 0.5)
    .map((result) => ({
      startMs: Math.max(0, result.timestampMs - 3_000),
      endMs: Math.min(durationMs, result.timestampMs + 3_000),
      reason: "ocr_candidate",
    }));
}

function frameSignals(ocr: FrameOcrResult[], observations: VisualModelResult["frameObservations"]): HighlightSignal[] {
  return [
    ...ocr.filter((item) => item.text.trim()).map((item): HighlightSignal => ({
      kind: "frameOcr",
      startMs: item.timestampMs,
      endMs: item.timestampMs + 2_000,
      score: Math.min(1, Math.max(0, item.confidence)),
      text: item.text.trim(),
      labels: item.text.split(/[,，、\s]+/).filter(Boolean).slice(0, 12),
      evidence: { timestampMs: item.timestampMs, ocrConfidence: item.confidence },
    })),
    ...observations.filter((item) => item.text.trim()).map((item): HighlightSignal => ({
      kind: "metadata",
      startMs: item.timestampMs,
      endMs: item.timestampMs + 2_000,
      score: 0.62,
      text: item.text.trim(),
      evidence: { timestampMs: item.timestampMs, source: "visual_model" },
    })),
  ];
}

function cacheKey(assetUpdatedAt: string, model: string, frames: ExtractedVisualFrame[]) {
  return createHash("sha1")
    .update(JSON.stringify({ assetUpdatedAt, model, hashes: frames.map((frame) => frame.perceptualHash) }))
    .digest("hex");
}

export function createVisualAnalysisService(options: {
  extractFrames: ExtractFrames;
  analyzeFrames: AnalyzeFrames;
  runOcr?: RunOcr;
  model?: string;
}) {
  const configuredModel = options.model ?? "default";
  return async (input: {
    assetId: string;
    windows: AnalysisTimeRange[];
    policy: AnalysisPolicy;
  }): Promise<VisualAnalysisResult> => {
    const asset = getVideoAsset(input.assetId);
    if (!asset?.storagePath) throw new Error("Local media is unavailable for visual analysis");
    const durationMs = asset.durationMs ?? 0;
    const coarseFrames = dedupeFrames(await options.extractFrames({
      videoPath: asset.storagePath,
      timestampsMs: coarseTimestamps(durationMs, input.policy.coarseFrameBudget),
    }));
    const ocr = options.runOcr ? await options.runOcr(coarseFrames) : [];
    const windows = dedupeWindows([
      ...ocrWindows(ocr, durationMs),
      ...input.windows,
    ], input.policy.visualWindowBudget);
    const targetTimestamps = [...new Set(windows.flatMap((window) =>
      windowTimestamps(window, input.policy.framesPerVisualWindow)
    ))].sort((a, b) => a - b);
    const coarseByTimestamp = new Map(coarseFrames.map((frame) => [frame.timestampMs, frame]));
    const missingTimestamps = targetTimestamps.filter((timestampMs) => !coarseByTimestamp.has(timestampMs));
    const targetedFrames = missingTimestamps.length > 0
      ? await options.extractFrames({ videoPath: asset.storagePath, timestampsMs: missingTimestamps })
      : [];
    const frames = dedupeFrames(targetTimestamps
      .map((timestampMs) => coarseByTimestamp.get(timestampMs) ?? targetedFrames.find((frame) => frame.timestampMs === timestampMs))
      .filter((frame): frame is ExtractedVisualFrame => Boolean(frame)));
    if (frames.length === 0) throw new Error("Visual analysis produced no usable frames");

    ensureCacheLoaded();
    const key = cacheKey(asset.updatedAt, configuredModel, frames);
    const cached = visualCache.get(key);
    if (cached) {
      return structuredClone({
        visualSummary: cached.result.visualSummary,
        ocrText: cached.result.ocrText,
        signals: cached.result.signals,
        metrics: {
          provider: cached.result.provider,
          providerVersion: cached.result.providerVersion,
          cacheHit: true,
          costUnits: 0,
          inputSize: frames.length,
        },
      });
    }

    const analyzed = await options.analyzeFrames({ frames, windows });
    const ocrText = [...new Set([
      ...ocr.map((item) => item.text.trim()),
      ...analyzed.ocrText.map((item) => item.trim()),
    ].filter(Boolean))];
    const result: VisualAnalysisResult = {
      visualSummary: analyzed.summary.trim() || undefined,
      ocrText,
      signals: frameSignals(ocr, analyzed.frameObservations),
      metrics: {
        provider: analyzed.provider,
        providerVersion: analyzed.model,
        cacheHit: false,
        costUnits: frames.length,
        inputSize: frames.length,
      },
    };
    visualCache.set(key, {
      key,
      result: {
        visualSummary: result.visualSummary,
        ocrText: result.ocrText,
        signals: result.signals,
        provider: analyzed.provider,
        providerVersion: analyzed.model,
      },
      createdAt: new Date().toISOString(),
    });
    persistCache();
    return result;
  };
}

export function createFfmpegVisualFrameExtractor(options: {
  ffmpegPath?: string;
  execFile?: FfmpegExecFile;
} = {}): ExtractFrames {
  return async (input) => {
    const ffmpeg = options.ffmpegPath ?? resolveFfmpegBinaries().ffmpeg;
    if (!ffmpeg) throw new Error("FFmpeg is unavailable for visual frame extraction");
    const workDir = await mkdtemp(join(tmpdir(), "skillharbor-visual-"));
    try {
      const frames: ExtractedVisualFrame[] = [];
      let previousMetricPixels: Uint8Array | undefined;
      for (const [index, timestampMs] of input.timestampsMs.entries()) {
        const imagePath = join(workDir, `frame-${index}.jpg`);
        const metricPath = join(workDir, `frame-${index}.metric.gray`);
        await (options.execFile ?? execFileAsync)(ffmpeg, [
          "-v", "error", "-ss", (timestampMs / 1000).toFixed(3), "-i", input.videoPath,
          "-filter_complex", "[0:v]split=2[preview][metric];[preview]scale=640:-2[p];[metric]scale=64:36:flags=area,format=gray[m]",
          "-map", "[p]", "-frames:v", "1", "-q:v", "4", "-y", imagePath,
          "-map", "[m]", "-frames:v", "1", "-f", "rawvideo", "-y", metricPath,
        ]);
        const [imageBytes, metricBytes] = await Promise.all([
          readFile(imagePath),
          readFile(metricPath),
        ]);
        const metricPixels = new Uint8Array(metricBytes);
        const technicalMetrics = computeFrameTechnicalMetrics(metricPixels, 64, 36, previousMetricPixels);
        frames.push({
          timestampMs,
          image: new Blob([imageBytes], { type: "image/jpeg" }),
          perceptualHash: technicalMetrics.perceptualHash,
          technicalMetrics,
        });
        previousMetricPixels = metricPixels;
      }
      return frames;
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  };
}

async function imageDataUrl(image: Blob) {
  return `data:${image.type || "image/jpeg"};base64,${Buffer.from(await image.arrayBuffer()).toString("base64")}`;
}

export function createOpenAiVisualAnalyzer(options: {
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  connection?: ResolvedLlmConnection;
}): AnalyzeFrames {
  const model = options.model ?? process.env.SKILLHARBOR_VISION_MODEL ?? process.env.SKILLHARBOR_LLM_MODEL ?? "gpt-5.4";
  const connection = options.connection ?? resolveApiKeyConnection({
    apiKey: options.apiKey,
    baseUrl: options.baseUrl ?? "https://api.openai.com/v1/responses",
  }, { enabled: true, model });

  return async (input) => {
    const result = await requestProviderStructuredJson<{
      summary?: string;
      ocrText?: string[];
      frameObservations?: Array<{ timestampMs?: number; text?: string }>;
    }>({
      timestampsMs: input.frames.map((frame) => frame.timestampMs),
      instruction: [
        "Images are ordered exactly like timestampsMs; bind every observation to one supplied timestampMs value.",
        "Describe distinct visible scenes, actions, UI states, outcomes, and readable on-screen text.",
        "Do not infer events between sampled frames and do not return timestamps that were not supplied.",
      ].join(" "),
    }, {
      systemPrompt: "Return JSON with summary, ocrText, and frameObservations. Every frameObservation must use an exact supplied millisecond timestamp and factual visible content.",
      usageSource: "llm.video_visual_analysis",
      imageUrls: await Promise.all(input.frames.map((frame) => imageDataUrl(frame.image))),
      connection,
    });
    if (!result.ok || !result.data) throw new Error(result.error ?? "Visual model returned no result");
    return {
      summary: typeof result.data.summary === "string" ? result.data.summary : "",
      ocrText: Array.isArray(result.data.ocrText)
        ? result.data.ocrText.filter((text): text is string => typeof text === "string")
        : [],
      frameObservations: Array.isArray(result.data.frameObservations)
        ? result.data.frameObservations
            .filter((item) => typeof item?.timestampMs === "number" && typeof item?.text === "string")
            .map((item) => ({ timestampMs: item.timestampMs!, text: item.text! }))
        : [],
      provider: "openai",
      model: result.model ?? model,
    };
  };
}

export function createConfiguredVisualAnalysisService() {
  const model = process.env.SKILLHARBOR_VISION_MODEL ?? process.env.SKILLHARBOR_LLM_MODEL ?? "gpt-5.4";
  const tesseractPath = process.env.SKILLHARBOR_TESSERACT_PATH?.trim();
  const connection = resolveVideoOpsLlmConnection({ model });
  if (!connection) return undefined;
  return createVisualAnalysisService({
    extractFrames: createFfmpegVisualFrameExtractor(),
    runOcr: tesseractPath ? createTesseractFrameOcr({ executablePath: tesseractPath }) : undefined,
    analyzeFrames: createOpenAiVisualAnalyzer({
      model,
      connection,
    }),
    model,
  });
}

export function __resetVisualAnalysisCacheForTests() {
  visualCache.clear();
  cacheLoaded = true;
  removeJsonRecordFile(CACHE_PATH);
}
