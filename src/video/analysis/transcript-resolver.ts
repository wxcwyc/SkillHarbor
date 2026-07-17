import { getYoutubeTranscript, getYoutubeTranscriptStatus, ingestYoutubeUrl } from "../../youtube/api";
import type { YoutubeTranscriptRecord, YoutubeTranscriptStatusPayload } from "../../youtube/types";
import type { VideoTranscriptQuality, VideoTranscriptSegment } from "../analysis-types";
import { getVideoAsset } from "../asset-store";
import { resolveYoutubeOfficialTranscript } from "./youtube-official-transcript";

export type ResolvedPlatformTranscript = {
  provider: string;
  version?: string;
  language?: string;
  trackKind: "manual" | "auto" | "asr";
  segments: Array<{ text: string; startMs: number; endMs: number }>;
};

export type VideoTranscriptStageResult = {
  transcriptText?: string;
  transcriptSegments?: VideoTranscriptSegment[];
  transcriptQuality?: VideoTranscriptQuality;
  metrics: {
    provider?: string;
    providerVersion?: string;
    cacheHit: boolean;
    costUnits: number;
  };
};

export type VideoTranscriptResolverDependencies = {
  resolveOfficialTranscript?: (videoId: string) => Promise<ResolvedPlatformTranscript | null>;
  getStatus?: (videoId: string) => Promise<YoutubeTranscriptStatusPayload>;
  getTranscript?: (videoId: string, lang: string) => Promise<YoutubeTranscriptRecord | null>;
  ingest?: (url: string) => Promise<YoutubeTranscriptStatusPayload>;
};

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

function qualityLabel(score: number): VideoTranscriptQuality["label"] {
  if (score >= 0.9) return "excellent";
  if (score >= 0.75) return "good";
  if (score >= 0.5) return "fair";
  return score > 0 ? "poor" : "missing";
}

function normalizedRanges(segments: VideoTranscriptSegment[], durationMs: number) {
  return segments
    .map((segment) => ({
      startMs: Math.max(0, Math.min(durationMs, segment.startMs)),
      endMs: Math.max(0, Math.min(durationMs, segment.endMs)),
    }))
    .filter((range) => range.endMs > range.startMs)
    .sort((a, b) => a.startMs - b.startMs);
}

function mergeRanges(ranges: Array<{ startMs: number; endMs: number }>) {
  const merged: Array<{ startMs: number; endMs: number }> = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && range.startMs <= previous.endMs) {
      previous.endMs = Math.max(previous.endMs, range.endMs);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

export function buildTranscriptQuality(input: {
  segments: VideoTranscriptSegment[];
  durationMs: number;
  provider?: string;
  trackKind?: VideoTranscriptQuality["trackKind"];
  language?: string;
  timestampPrecision?: VideoTranscriptQuality["timestampPrecision"];
}): VideoTranscriptQuality {
  const inferredDurationMs = input.segments.reduce(
    (maximum, segment) => Math.max(maximum, segment.endMs),
    0,
  );
  const durationMs = Math.max(0, input.durationMs || inferredDurationMs);
  const ranges = durationMs > 0 ? mergeRanges(normalizedRanges(input.segments, durationMs)) : [];
  const coveredMs = ranges.reduce((total, range) => total + range.endMs - range.startMs, 0);
  const coverageRatio = durationMs > 0 ? clamp01(coveredMs / durationMs) : 0;
  const gaps: NonNullable<VideoTranscriptQuality["gapRanges"]> = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.startMs > cursor) {
      gaps.push({ startMs: cursor, endMs: range.startMs, reason: "missing_subtitles" });
    }
    cursor = Math.max(cursor, range.endMs);
  }
  if (durationMs > cursor) {
    gaps.push({ startMs: cursor, endMs: durationMs, reason: "missing_subtitles" });
  }

  const hasSegments = input.segments.length > 0;
  const score = hasSegments ? clamp01(coverageRatio * 0.85 + 0.15) : 0;
  const issueFlags: string[] = [];
  if (!hasSegments) issueFlags.push("missing_transcript");
  if (hasSegments && coverageRatio < 0.8) issueFlags.push("partial_coverage");

  return {
    score,
    label: qualityLabel(score),
    subtitleCoverage: coverageRatio,
    coverageRatio,
    provider: input.provider,
    trackKind: input.trackKind,
    language: input.language,
    timestampPrecision: input.timestampPrecision ?? (hasSegments ? "segment" : "none"),
    gapRanges: gaps,
    issueFlags,
  };
}

function toSegments(transcript: ResolvedPlatformTranscript): VideoTranscriptSegment[] {
  return transcript.segments
    .filter((segment) => segment.text.trim() && segment.endMs > segment.startMs)
    .map((segment, index) => ({
      id: `transcript_${index + 1}`,
      text: segment.text.trim(),
      startMs: Math.round(segment.startMs),
      endMs: Math.round(segment.endMs),
      source: "transcript" as const,
    }));
}

function fromYoutubeRecord(
  record: YoutubeTranscriptRecord,
  provider: string,
): ResolvedPlatformTranscript {
  return {
    provider,
    version: record.version,
    language: record.lang,
    trackKind: record.source === "youtube-manual" ? "manual" : record.source === "asr" ? "asr" : "auto",
    segments: record.segments.map((segment) => ({
      text: segment.text,
      startMs: segment.startMs,
      endMs: segment.endMs,
    })),
  };
}

function stageResult(
  transcript: ResolvedPlatformTranscript,
  durationMs: number,
  cacheHit: boolean,
): VideoTranscriptStageResult {
  const transcriptSegments = toSegments(transcript);
  return {
    transcriptText: transcriptSegments.map((segment) => segment.text).join(" ").trim() || undefined,
    transcriptSegments,
    transcriptQuality: buildTranscriptQuality({
      segments: transcriptSegments,
      durationMs,
      provider: transcript.provider,
      trackKind: transcript.trackKind,
      language: transcript.language,
    }),
    metrics: {
      provider: transcript.provider,
      providerVersion: transcript.version,
      cacheHit,
      costUnits: cacheHit ? 0 : 1,
    },
  };
}

export function createVideoTranscriptResolver(dependencies: VideoTranscriptResolverDependencies = {}) {
  const getStatus = dependencies.getStatus ?? getYoutubeTranscriptStatus;
  const getTranscript = dependencies.getTranscript ?? getYoutubeTranscript;
  const ingest = dependencies.ingest ?? ingestYoutubeUrl;
  const resolveOfficialTranscript = dependencies.resolveOfficialTranscript ?? resolveYoutubeOfficialTranscript;

  return async (input: { assetId: string }): Promise<VideoTranscriptStageResult> => {
    const asset = getVideoAsset(input.assetId);
    if (!asset) throw new Error("Missing video asset");
    if (asset.source !== "youtube" || !asset.platformVideoId) {
      return { metrics: { cacheHit: false, costUnits: 0 } };
    }

    const official = await resolveOfficialTranscript(asset.platformVideoId);
    if (official?.segments.length) {
      return stageResult(official, asset.durationMs ?? 0, false);
    }

    let status = await getStatus(asset.platformVideoId);
    let cacheHit = status.transcriptStatus === "ready";
    if (status.transcriptStatus !== "ready" && asset.originalUrl) {
      status = await ingest(asset.originalUrl);
      cacheHit = false;
    }

    if (status.transcriptStatus !== "ready" || !status.sourceLang) {
      throw new Error(status.errorMessage || "YouTube transcript is unavailable");
    }
    const record = await getTranscript(asset.platformVideoId, status.sourceLang);
    if (!record) {
      throw new Error("YouTube transcript status is ready but has no stored transcript body");
    }

    return stageResult(
      fromYoutubeRecord(record, status.transcriptProvider ?? "youtube-watch"),
      asset.durationMs ?? 0,
      cacheHit,
    );
  };
}

export const acquireVideoTranscript = createVideoTranscriptResolver();
