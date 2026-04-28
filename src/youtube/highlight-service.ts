import {
  getYoutubeHighlightRecord,
  getYoutubeTranscript,
  getYoutubeVideoRecord,
  upsertYoutubeHighlightRecord
} from "./store";
import { createYoutubeInferenceRuntime } from "./inference";
import { recordYoutubeMetric } from "./metrics";
import type {
  YoutubeHighlightItem,
  YoutubeHighlightRecord,
  YoutubeTranscriptRecord,
  YoutubeVideoRecord
} from "./types";

export const YOUTUBE_HIGHLIGHT_PROMPT_VERSION = "youtube-highlight-v1";

export type YoutubeHighlightStore = {
  getYoutubeVideoRecord(videoId: string): Promise<YoutubeVideoRecord | null>;
  getYoutubeTranscript(videoId: string, lang: string, version: string): Promise<YoutubeTranscriptRecord | null>;
  getYoutubeHighlightRecord(
    videoId: string,
    sourceLang: string,
    transcriptVersion: string,
    promptVersion: string,
    model: string
  ): Promise<YoutubeHighlightRecord | null>;
  upsertYoutubeHighlightRecord(record: YoutubeHighlightRecord): Promise<YoutubeHighlightRecord>;
};

export type YoutubeHighlightChunk = {
  chunkIndex: number;
  startMs: number;
  endMs: number;
  segments: YoutubeTranscriptRecord["segments"];
};

export type YoutubeHighlightCandidateGenerator = (input: {
  videoId: string;
  sourceLang: string;
  transcriptVersion: string;
  chunk: YoutubeHighlightChunk;
  maxCandidates: number;
}) => Promise<YoutubeHighlightItem[]>;

export type YoutubeHighlightServiceInput = {
  store?: YoutubeHighlightStore;
  generateCandidates?: YoutubeHighlightCandidateGenerator;
  now?: () => Date;
  promptVersion?: string;
  model?: string;
  windowMs?: number;
  overlapMs?: number;
  maxCandidatesPerChunk?: number;
  maxHighlights?: number;
};

function buildHighlightRecordId(
  videoId: string,
  sourceLang: string,
  transcriptVersion: string,
  promptVersion: string,
  model: string
) {
  return `youtube:${videoId}:${sourceLang}:${transcriptVersion}:${promptVersion}:${model}`;
}

function chunkTranscriptSegments(
  segments: YoutubeTranscriptRecord["segments"],
  windowMs: number,
  overlapMs: number
) {
  if (segments.length === 0) {
    return [] as YoutubeHighlightChunk[];
  }

  const firstStart = segments[0]?.startMs ?? 0;
  const lastEnd = segments[segments.length - 1]?.endMs ?? firstStart;
  const stepMs = Math.max(1, windowMs - overlapMs);
  const chunks: YoutubeHighlightChunk[] = [];

  for (let startMs = firstStart, chunkIndex = 0; startMs <= lastEnd; startMs += stepMs, chunkIndex += 1) {
    const endMs = startMs + windowMs;
    const chunkSegments = segments.filter((segment) => segment.endMs > startMs && segment.startMs < endMs);

    if (chunkSegments.length > 0) {
      chunks.push({
        chunkIndex,
        startMs,
        endMs,
        segments: chunkSegments
      });
    }

    if (endMs >= lastEnd) {
      break;
    }
  }

  return chunks;
}

function getOverlapRatio(left: YoutubeHighlightItem, right: YoutubeHighlightItem) {
  const overlap = Math.min(left.endMs, right.endMs) - Math.max(left.startMs, right.startMs);
  if (overlap <= 0) {
    return 0;
  }

  const smallerRange = Math.min(left.endMs - left.startMs, right.endMs - right.startMs);
  return smallerRange > 0 ? overlap / smallerRange : 0;
}

function dedupeHighlightItems(items: YoutubeHighlightItem[], maxHighlights: number) {
  const sorted = [...items].sort(
    (left, right) =>
      (right.confidence ?? 0) - (left.confidence ?? 0) || left.startMs - right.startMs || left.endMs - right.endMs
  );
  const deduped: YoutubeHighlightItem[] = [];

  for (const item of sorted) {
    if (deduped.some((existing) => getOverlapRatio(existing, item) >= 0.8)) {
      continue;
    }

    deduped.push(item);
    if (deduped.length >= maxHighlights) {
      break;
    }
  }

  return deduped.sort((left, right) => left.startMs - right.startMs || left.endMs - right.endMs);
}

const youtubeInferenceRuntime = createYoutubeInferenceRuntime();

export function createYoutubeHighlightService(input: YoutubeHighlightServiceInput = {}) {
  const store = input.store ?? {
    getYoutubeVideoRecord,
    getYoutubeTranscript,
    getYoutubeHighlightRecord,
    upsertYoutubeHighlightRecord
  };
  const generateCandidates =
    input.generateCandidates ??
    (async ({ chunk, maxCandidates }: {
      chunk: YoutubeHighlightChunk;
      maxCandidates: number;
    }) =>
      [...chunk.segments]
        .sort(
          (left, right) =>
            right.text.trim().length - left.text.trim().length || left.startMs - right.startMs
        )
        .slice(0, maxCandidates)
        .map((segment, index) => ({
          id: `highlight-${chunk.chunkIndex}-${segment.index}-${index}`,
          title: segment.text.trim().slice(0, 48) || `Highlight ${index + 1}`,
          quote: segment.text.trim(),
          startMs: segment.startMs,
          endMs: segment.endMs,
          confidence: Number((Math.min(0.99, 0.5 + segment.text.trim().length / 200)).toFixed(2))
        })));
  const now = input.now ?? (() => new Date());
  const promptVersion = input.promptVersion ?? YOUTUBE_HIGHLIGHT_PROMPT_VERSION;
  const model = input.model ?? process.env.SKILLHARBOR_YOUTUBE_HIGHLIGHT_MODEL ?? "gpt-5.4";
  const windowMs = input.windowMs ?? 240_000;
  const overlapMs = input.overlapMs ?? 45_000;
  const maxCandidatesPerChunk = input.maxCandidatesPerChunk ?? 2;
  const maxHighlights = input.maxHighlights ?? 5;

  return {
    async generateHighlights(params: { videoId: string }) {
      const videoRecord = await store.getYoutubeVideoRecord(params.videoId);
      if (!videoRecord?.sourceLang || !videoRecord.transcriptVersion) {
        throw new Error(`Missing source transcript metadata for ${params.videoId}`);
      }

      const cached = await store.getYoutubeHighlightRecord(
        params.videoId,
        videoRecord.sourceLang,
        videoRecord.transcriptVersion,
        promptVersion,
        model
      );
      if (cached) {
        recordYoutubeMetric("highlight_hit", {
          videoId: params.videoId,
          lang: videoRecord.sourceLang,
          model
        });
        return cached;
      }

      const transcript = await store.getYoutubeTranscript(
        params.videoId,
        videoRecord.sourceLang,
        videoRecord.transcriptVersion
      );
      if (!transcript) {
        throw new Error(
          `Missing transcript for ${params.videoId}:${videoRecord.sourceLang}:${videoRecord.transcriptVersion}`
        );
      }

      const inferred = await youtubeInferenceRuntime.generateHighlights({
        videoId: params.videoId,
        sourceLang: videoRecord.sourceLang,
        transcriptVersion: videoRecord.transcriptVersion,
        segments: transcript.segments,
        maxHighlights
      });
      const items =
        inferred?.items ??
        dedupeHighlightItems(
          (
            await Promise.all(
              chunkTranscriptSegments(transcript.segments, windowMs, overlapMs).map(async (chunk) =>
                (await generateCandidates({
                  videoId: params.videoId,
                  sourceLang: videoRecord.sourceLang!,
                  transcriptVersion: videoRecord.transcriptVersion!,
                  chunk,
                  maxCandidates: maxCandidatesPerChunk
                })).slice(0, maxCandidatesPerChunk)
              )
            )
          ).flat(),
          maxHighlights
        );
      const recordModel = inferred?.model ?? model;
      const timestamp = now().toISOString();
      const record: YoutubeHighlightRecord = {
        id: buildHighlightRecordId(
          params.videoId,
          videoRecord.sourceLang,
          videoRecord.transcriptVersion,
          promptVersion,
          recordModel
        ),
        videoId: params.videoId,
        sourceLang: videoRecord.sourceLang,
        transcriptVersion: videoRecord.transcriptVersion,
        promptVersion,
        model: recordModel,
        items,
        createdAt: timestamp,
        updatedAt: timestamp
      };

      await store.upsertYoutubeHighlightRecord(record);
      recordYoutubeMetric("highlight_miss", {
        videoId: params.videoId,
        lang: videoRecord.sourceLang,
        model: recordModel
      });
      return record;
    }
  };
}
