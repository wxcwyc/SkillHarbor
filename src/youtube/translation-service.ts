import {
  getYoutubeTranscript,
  getYoutubeTranslationRecord,
  upsertYoutubeTranslationRecord
} from "./store";
import { createYoutubeInferenceRuntime } from "./inference";
import { recordYoutubeMetric } from "./metrics";
import type {
  YoutubeTranscriptRecord,
  YoutubeTranslationRecord,
  YoutubeTranslationSegment
} from "./types";

export type YoutubeTranslationStore = {
  getYoutubeTranscript(
    videoId: string,
    lang: string,
    version: string
  ): Promise<YoutubeTranscriptRecord | null>;
  getYoutubeTranslationRecord(
    videoId: string,
    sourceLang: string,
    targetLang: string,
    transcriptVersion: string
  ): Promise<YoutubeTranslationRecord | null>;
  upsertYoutubeTranslationRecord(record: YoutubeTranslationRecord): Promise<YoutubeTranslationRecord>;
};

export type YoutubeTranslationBatchItem = {
  index: number;
  text: string;
};

export type YoutubeTranslationBatch = {
  videoId: string;
  sourceLang: string;
  targetLang: string;
  transcriptVersion: string;
  segments: YoutubeTranslationBatchItem[];
};

export type YoutubeTranslateBatch = (
  segments: YoutubeTranslationBatchItem[]
) => Promise<YoutubeTranslationSegment[]>;

export type YoutubeTranslateSegmentsInput = {
  videoId: string;
  sourceLang: string;
  targetLang: string;
  transcriptVersion: string;
  segmentIndexes: number[];
};

function buildTranslationRecordId(
  videoId: string,
  sourceLang: string,
  targetLang: string,
  transcriptVersion: string
) {
  return `youtube:${videoId}:${sourceLang}:${targetLang}:${transcriptVersion}`;
}

function uniqueSortedIndexes(segmentIndexes: number[]) {
  return [...new Set(segmentIndexes)].sort((a, b) => a - b);
}

function sortSegments(segments: YoutubeTranslationSegment[]) {
  return [...segments].sort((a, b) => a.index - b.index);
}

const youtubeInferenceRuntime = createYoutubeInferenceRuntime();

export function createYoutubeTranslationService(input?: {
  store?: YoutubeTranslationStore;
  translateBatch?: YoutubeTranslateBatch;
  now?: () => Date;
}) {
  const store = input?.store ?? {
    getYoutubeTranscript,
    getYoutubeTranslationRecord,
    upsertYoutubeTranslationRecord
  };
  const translateBatch =
    input?.translateBatch ??
    (async () => {
      throw new Error("YouTube translation runtime is not configured");
    });
  const now = input?.now ?? (() => new Date());

  return {
    async translateSegments(params: YoutubeTranslateSegmentsInput): Promise<YoutubeTranslationBatch> {
      const indexes = uniqueSortedIndexes(params.segmentIndexes).filter((value) => value >= 0);
      const transcript = await store.getYoutubeTranscript(
        params.videoId,
        params.sourceLang,
        params.transcriptVersion
      );

      if (!transcript) {
        throw new Error(
          `Missing transcript for ${params.videoId}:${params.sourceLang}:${params.transcriptVersion}`
        );
      }

      const requestedSegments = indexes
        .map((index) => transcript.segments.find((segment) => segment.index === index))
        .filter((segment): segment is YoutubeTranscriptRecord["segments"][number] => Boolean(segment));

      const existingRecord = await store.getYoutubeTranslationRecord(
        params.videoId,
        params.sourceLang,
        params.targetLang,
        params.transcriptVersion
      );
      const existingSegments = new Map(
        (existingRecord?.segments ?? []).map((segment) => [segment.index, segment])
      );

      const missingSegments = requestedSegments
        .filter((segment) => !existingSegments.has(segment.index))
        .map((segment) => ({
          index: segment.index,
          text: segment.text
        }));

      let translatedSegments: YoutubeTranslationSegment[] = [];
      if (missingSegments.length > 0) {
        const inferred = await youtubeInferenceRuntime.translate({
          videoId: params.videoId,
          sourceLang: params.sourceLang,
          targetLang: params.targetLang,
          transcriptVersion: params.transcriptVersion,
          segments: missingSegments
        });
        const inferredSegments = inferred?.segments ?? [];
        const inferredIndexes = new Set(inferredSegments.map((segment) => segment.index));
        const remainingSegments = missingSegments.filter(
          (segment) => !inferredIndexes.has(segment.index)
        );
        const fallbackSegments =
          remainingSegments.length > 0 ? await translateBatch(remainingSegments) : [];

        translatedSegments = sortSegments([...inferredSegments, ...fallbackSegments]).filter(
          (segment, index, all) =>
            index === all.findIndex((candidate) => candidate.index === segment.index)
        );
      }

      recordYoutubeMetric(missingSegments.length > 0 ? "translation_miss" : "translation_hit", {
        videoId: params.videoId,
        lang: params.targetLang
      });

      if (translatedSegments.length > 0) {
        const timestamp = now().toISOString();
        const mergedSegments = sortSegments([
          ...(existingRecord?.segments ?? []),
          ...translatedSegments
        ]).filter(
          (segment, index, all) =>
            index === all.findIndex((candidate) => candidate.index === segment.index)
        );

        await store.upsertYoutubeTranslationRecord({
          id: buildTranslationRecordId(
            params.videoId,
            params.sourceLang,
            params.targetLang,
            params.transcriptVersion
          ),
          videoId: params.videoId,
          sourceLang: params.sourceLang,
          targetLang: params.targetLang,
          transcriptVersion: params.transcriptVersion,
          segments: mergedSegments,
          segmentCount: mergedSegments.length,
          createdAt: existingRecord?.createdAt ?? timestamp,
          updatedAt: timestamp
        });

        for (const segment of translatedSegments) {
          existingSegments.set(segment.index, segment);
        }
      }

      return {
        videoId: params.videoId,
        sourceLang: params.sourceLang,
        targetLang: params.targetLang,
        transcriptVersion: params.transcriptVersion,
        segments: requestedSegments
          .map((segment) => existingSegments.get(segment.index) ?? translatedSegments.find((item) => item.index === segment.index))
          .filter((segment): segment is YoutubeTranslationSegment => Boolean(segment))
      };
    }
  };
}
