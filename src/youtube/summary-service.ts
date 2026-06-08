import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

import { generateChineseSummary } from "../llm/provider";
import { getSharedDatabase } from "../db/shared";
import { extractYoutubeVideoId } from "./ingest";
import { createYoutubeInferenceRuntime } from "./inference";
import { buildLocalYoutubeTranscriptSummary } from "./local-summary";
import { recordYoutubeMetric } from "./metrics";
import {
  getYoutubeTranscript as getStoredYoutubeTranscript,
  getYoutubeVideoRecord,
  upsertYoutubeVideoRecord
} from "./store";
import type { YoutubeVideoSummaryRecord } from "./types";

type SpawnResult = {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  spawnError?: string;
};

const ANSI_ESCAPE_PATTERN = /\u001B\[[0-9;]*m/g;
const BINARY_CHECK_TTL_MS = 30_000;
const FAILURE_COOLDOWN_MS = 60_000;
const YOUTUBE_SUMMARY_PROMPT_VERSION = "youtube-summary-v1";

type CachedSummaryEntry = {
  text: string;
  mode: "external" | "transcript";
  transcriptVersion?: string;
};

const summaryCache = new Map<string, CachedSummaryEntry>();
const inFlight = new Map<string, Promise<string | null>>();
const youtubeInferenceRuntime = createYoutubeInferenceRuntime({ db: getSharedDatabase() });
let binaryCheckCache:
  | {
      checkedAt: number;
      available: boolean;
    }
  | undefined;
let nextAllowedRunAt = 0;

function getSummarizeCommand() {
  const configured = (process.env.SKILLHARBOR_SUMMARIZE_BIN ?? "").trim();
  if (configured) {
    return configured;
  }

  const localCandidates =
    process.platform === "win32"
      ? [
          path.join(process.cwd(), "node_modules", ".bin", "summarize.cmd"),
          path.join(process.cwd(), "node_modules", ".bin", "summarize")
        ]
      : [path.join(process.cwd(), "node_modules", ".bin", "summarize")];

  const localCommand = localCandidates.find((candidate) => existsSync(candidate));
  return localCommand ?? "summarize";
}

function parsePositiveIntEnv(name: string, fallback: number, min: number, max: number) {
  const raw = process.env[name];
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  if (Number.isNaN(parsed)) {
    return fallback;
  }

  return Math.min(max, Math.max(min, parsed));
}

function isSummarizeFeatureEnabled() {
  const raw = (process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE ?? "auto").trim().toLowerCase();

  if (["0", "false", "off", "disabled", "no"].includes(raw)) {
    return false;
  }

  if (
    process.env.NODE_ENV === "test" &&
    process.env.SKILLHARBOR_TEST_ENABLE_YOUTUBE_SUMMARIZE !== "1"
  ) {
    return false;
  }

  return true;
}

function getSummaryTimeoutMs() {
  return parsePositiveIntEnv("SKILLHARBOR_YOUTUBE_SUMMARIZE_TIMEOUT_MS", 12_000, 1000, 60_000);
}

function getSummaryMaxOutputTokens() {
  return parsePositiveIntEnv("SKILLHARBOR_YOUTUBE_SUMMARIZE_MAX_OUTPUT_TOKENS", 280, 64, 1200);
}

function getSummaryMaxChars() {
  return parsePositiveIntEnv("SKILLHARBOR_YOUTUBE_SUMMARY_MAX_CHARS", 480, 120, 2400);
}

function getSummaryLength() {
  const raw = (process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE_LENGTH ?? "short").trim();
  return raw || "short";
}

function buildSummaryCacheKey(url: string) {
  const videoId = extractYoutubeVideoId(url);
  if (videoId) {
    return `youtube:${videoId}`;
  }

  return url.trim();
}

async function loadSourceTranscriptForUrl(url: string) {
  const videoId = extractYoutubeVideoId(url);
  if (!videoId) {
    return {
      videoId: null,
      videoRecord: null,
      transcript: null,
      transcriptVersion: undefined
    };
  }

  const record = await getYoutubeVideoRecord(videoId);
  if (record?.transcriptStatus !== "ready" || !record.sourceLang || !record.transcriptVersion) {
    return {
      videoId,
      videoRecord: record,
      transcript: null,
      transcriptVersion: undefined
    };
  }

  const transcript = await getStoredYoutubeTranscript(videoId, record.sourceLang, record.transcriptVersion);
  return {
    videoId,
    videoRecord: record,
    transcript,
    transcriptVersion: record.transcriptVersion
  };
}

async function persistYoutubeSummary(input: {
  url: string;
  text: string;
  provider: YoutubeVideoSummaryRecord["provider"];
  model?: string;
  transcriptVersion?: string;
  videoRecord?: Awaited<ReturnType<typeof getYoutubeVideoRecord>>;
}) {
  const videoId = extractYoutubeVideoId(input.url);
  if (!videoId) {
    return;
  }

  const existing = input.videoRecord ?? (await getYoutubeVideoRecord(videoId));
  if (!existing) {
    return;
  }

  const timestamp = new Date().toISOString();
  await upsertYoutubeVideoRecord({
    ...existing,
    summary: {
      text: input.text,
      provider: input.provider,
      model: input.model,
      promptVersion: YOUTUBE_SUMMARY_PROMPT_VERSION,
      transcriptVersion: input.transcriptVersion ?? existing.transcriptVersion,
      createdAt: existing.summary?.createdAt ?? timestamp,
      updatedAt: timestamp
    },
    updatedAt: timestamp
  });
}

async function runSpawn(params: {
  command: string;
  args: string[];
  timeoutMs: number;
}): Promise<SpawnResult> {
  return new Promise((resolve) => {
    const child = spawn(params.command, params.args, {
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;

    const finalize = (result: SpawnResult) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeoutHandle);
      resolve(result);
    };

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, params.timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });

    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.once("error", (error) => {
      finalize({
        stdout,
        stderr,
        exitCode: null,
        timedOut,
        spawnError: error.message
      });
    });

    child.once("close", (exitCode) => {
      finalize({
        stdout,
        stderr,
        exitCode,
        timedOut
      });
    });
  });
}

async function hasSummarizeBinary() {
  const now = Date.now();
  if (binaryCheckCache && now - binaryCheckCache.checkedAt < BINARY_CHECK_TTL_MS) {
    return binaryCheckCache.available;
  }

  const result = await runSpawn({
    command: getSummarizeCommand(),
    args: ["--help"],
    timeoutMs: 2500
  });
  const available =
    !result.timedOut && !result.spawnError && typeof result.exitCode === "number" && result.exitCode === 0;
  binaryCheckCache = {
    checkedAt: now,
    available
  };
  return available;
}

function normalizeCliSummary(raw: string, sourceUrl: string) {
  const compact = raw
    .replace(ANSI_ESCAPE_PATTERN, "")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  if (!compact) {
    return null;
  }

  const maxChars = getSummaryMaxChars();
  const clipped =
    compact.length <= maxChars ? compact : `${compact.slice(0, maxChars).trimEnd()}...`;

  return /来源[:：]/.test(clipped) ? clipped : `${clipped} 来源：${sourceUrl}`;
}

async function summarizeSingleUrl(url: string): Promise<string | null> {
  const now = Date.now();
  if (now < nextAllowedRunAt) {
    return null;
  }

  const args = [
    url,
    "--youtube",
    "auto",
    "--length",
    getSummaryLength(),
    "--max-output-tokens",
    String(getSummaryMaxOutputTokens())
  ];

  const configuredModel = (process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE_MODEL ?? "").trim();
  if (configuredModel) {
    args.push("--model", configuredModel);
  }

  const result = await runSpawn({
    command: getSummarizeCommand(),
    args,
    timeoutMs: getSummaryTimeoutMs()
  });
  if (
    result.timedOut ||
    result.spawnError ||
    typeof result.exitCode !== "number" ||
    result.exitCode !== 0
  ) {
    nextAllowedRunAt = Date.now() + FAILURE_COOLDOWN_MS;
    return null;
  }

  const normalized = normalizeCliSummary(result.stdout, url);
  if (!normalized) {
    nextAllowedRunAt = Date.now() + FAILURE_COOLDOWN_MS;
    return null;
  }

  nextAllowedRunAt = 0;
  recordYoutubeMetric("summary_generation", {
    videoId: extractYoutubeVideoId(url) ?? undefined
  });
  return normalized;
}

async function buildLocalTranscriptSummary(
  url: string,
  transcriptContext?: Awaited<ReturnType<typeof loadSourceTranscriptForUrl>>
) {
  const resolvedTranscriptContext = transcriptContext ?? (await loadSourceTranscriptForUrl(url));
  if (
    !resolvedTranscriptContext.videoId ||
    !resolvedTranscriptContext.transcript ||
    !resolvedTranscriptContext.transcriptVersion
  ) {
    return null;
  }

  const summary = buildLocalYoutubeTranscriptSummary({
    url,
    transcript: resolvedTranscriptContext.transcript,
    maxChars: getSummaryMaxChars()
  });

  if (!summary) {
    return null;
  }

  recordYoutubeMetric('summary_generation', {
    videoId: resolvedTranscriptContext.videoId
  });

  return {
    text: summary,
    mode: 'transcript' as const,
    transcriptVersion: resolvedTranscriptContext.transcriptVersion
  };
}

function normalizeFallbackSummary(raw: string, sourceUrl: string) {
  const compact = raw.replace(/\s+/g, " ").trim();
  if (!compact) {
    return null;
  }

  const maxChars = getSummaryMaxChars();
  const clipped = compact.length <= maxChars ? compact : `${compact.slice(0, maxChars).trimEnd()}...`;
  return /来源[:：]/.test(clipped) ? clipped : `${clipped} 来源：${sourceUrl}`;
}

async function buildProviderFallbackSummary(input: {
  url: string;
  title?: string;
  description?: string;
}) {
  if (!input.title || !input.description) {
    return null;
  }

  const generated = await generateChineseSummary({
    title: input.title,
    source: "youtube",
    description: input.description
  });

  return normalizeFallbackSummary(
    [
      generated.summary,
      generated.useCases[0] ? `适合场景：${generated.useCases[0]}` : null,
      generated.recommendationReason ? `推荐理由：${generated.recommendationReason}` : null
    ].filter(Boolean).join(" "),
    input.url
  );
}

export async function getYoutubeSummary(input: {
  url: string;
  title?: string;
  description?: string;
  force?: boolean;
}) {
  const url = input.url.trim();
  if (!url) {
    return null;
  }

  const cacheKey = buildSummaryCacheKey(url);
  const cached = summaryCache.get(cacheKey);
  if (!input.force && cached?.mode === "external") {
    return cached.text;
  }

  if (!isSummarizeFeatureEnabled()) {
    return null;
  }

  const transcriptContext = await loadSourceTranscriptForUrl(url);
  const inferredSummary = await youtubeInferenceRuntime.summarize({
    url,
    title: input.title,
    description: input.description,
    transcript: transcriptContext.transcript
  });
  if (inferredSummary?.text) {
    const text = normalizeFallbackSummary(inferredSummary.text, url);
    if (text) {
      await persistYoutubeSummary({
        url,
        text,
        provider: "inference",
        model: inferredSummary.model,
        transcriptVersion: transcriptContext.transcriptVersion,
        videoRecord: transcriptContext.videoRecord
      });
      summaryCache.set(cacheKey, {
        text,
        mode: "external"
      });
      return text;
    }
  }

  const localTranscriptSummary = await buildLocalTranscriptSummary(url, transcriptContext);
  if (localTranscriptSummary) {
    if (
      !input.force &&
      cached?.mode === "transcript" &&
      cached.transcriptVersion === localTranscriptSummary.transcriptVersion
    ) {
      return cached.text;
    }

    await persistYoutubeSummary({
      url,
      text: localTranscriptSummary.text,
      provider: "local-transcript",
      transcriptVersion: localTranscriptSummary.transcriptVersion,
      videoRecord: transcriptContext.videoRecord
    });
    summaryCache.set(cacheKey, localTranscriptSummary);
    return localTranscriptSummary.text;
  }

  if (!input.force && cached) {
    return cached.text;
  }

  const running = inFlight.get(cacheKey);
  if (!input.force && running) {
    return running;
  }

  const hasBinary = await hasSummarizeBinary();

  const task = (hasBinary ? summarizeSingleUrl(url) : buildProviderFallbackSummary(input))
    .then((summary) => {
      if (summary) {
        void persistYoutubeSummary({
          url,
          text: summary,
          provider: hasBinary ? "summarize-cli" : "provider-fallback"
        });
        summaryCache.set(cacheKey, {
          text: summary,
          mode: "external"
        });
      }

      return summary;
    })
    .finally(() => {
      inFlight.delete(cacheKey);
    });

  inFlight.set(cacheKey, task);
  return task;
}

export function __resetYoutubeSummaryServiceStateForTests() {
  summaryCache.clear();
  inFlight.clear();
  binaryCheckCache = undefined;
  nextAllowedRunAt = 0;
}
