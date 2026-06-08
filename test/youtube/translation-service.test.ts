import { describe, expect, test, vi } from "vitest";

const { translateWithInferenceMock } = vi.hoisted(() => ({
  translateWithInferenceMock: vi.fn(async (): Promise<any> => null)
}));

vi.mock("../../src/youtube/inference", () => ({
  createYoutubeInferenceRuntime: () => ({
    summarize: vi.fn(async () => null),
    translate: translateWithInferenceMock,
    generateHighlights: vi.fn(async () => null),
    generateHighlightsFromMetadata: vi.fn(async () => null)
  })
}));

import {
  createYoutubeTranslationService,
  type YoutubeTranslationStore
} from "../../src/youtube/translation-service";
import type {
  YoutubeTranscriptRecord,
  YoutubeTranslationRecord
} from "../../src/youtube/types";

function createStoreDouble(params?: {
  transcript?: YoutubeTranscriptRecord | null;
  translation?: YoutubeTranslationRecord | null;
}) {
  const transcript =
    params?.transcript ??
    ({
      id: "youtube:dQw4w9WgXcQ:en:v1-demo",
      videoId: "dQw4w9WgXcQ",
      lang: "en",
      version: "v1-demo",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "Intro", startMs: 0, durationMs: 500, endMs: 500 },
        { index: 1, text: "Core idea", startMs: 500, durationMs: 700, endMs: 1_200 },
        { index: 2, text: "Next step", startMs: 1_200, durationMs: 900, endMs: 2_100 }
      ],
      segmentCount: 3,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    } satisfies YoutubeTranscriptRecord);

  const translationRecords: YoutubeTranslationRecord[] = [];
  if (params?.translation) {
    translationRecords.push(params.translation);
  }

  const store: YoutubeTranslationStore = {
    getYoutubeTranscript: vi.fn(async () => transcript),
    getYoutubeTranslationRecord: vi.fn(async () => translationRecords[0] ?? null),
    upsertYoutubeTranslationRecord: vi.fn(async (record: YoutubeTranslationRecord) => {
      translationRecords[0] = record;
      return record;
    })
  };

  return {
    store,
    translationRecords
  };
}

describe("youtube translation service", () => {
  test("prefers the unified inference runtime before the local batch fallback", async () => {
    const { store } = createStoreDouble();
    translateWithInferenceMock.mockResolvedValueOnce({
      segments: [{ index: 1, text: "统一推理翻译" }],
      backend: "vllm",
      model: "qwen2.5"
    });
    const translateBatch = vi.fn(async (segments: Array<{ index: number; text: string }>) =>
      segments.map((segment) => ({
        index: segment.index,
        text: `ZH:${segment.text}`
      }))
    );
    const service = createYoutubeTranslationService({
      store,
      translateBatch
    });

    const result = await service.translateSegments({
      videoId: "dQw4w9WgXcQ",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segmentIndexes: [1]
    });

    expect(result.segments).toEqual([
      { index: 1, text: "统一推理翻译", startMs: 500, endMs: 1_200 }
    ]);
    expect(translateBatch).not.toHaveBeenCalled();
  });

  test("translates only the requested segment indexes", async () => {
    const { store } = createStoreDouble();
    const translateBatch = vi.fn(async (segments: Array<{ index: number; text: string }>) =>
      segments.map((segment) => ({
        index: segment.index,
        text: `ZH:${segment.text}`
      }))
    );
    const service = createYoutubeTranslationService({
      store,
      translateBatch,
      now: () => new Date("2026-04-23T00:00:00.000Z")
    });

    const result = await service.translateSegments({
      videoId: "dQw4w9WgXcQ",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segmentIndexes: [1, 2]
    });

    expect(translateBatch).toHaveBeenCalledWith([
      { index: 1, text: "Core idea" },
      { index: 2, text: "Next step" }
    ]);
    expect(result.segments).toEqual([
      { index: 1, text: "ZH:Core idea", startMs: 500, endMs: 1_200 },
      { index: 2, text: "ZH:Next step", startMs: 1_200, endMs: 2_100 }
    ]);
  });

  test("skips already cached translations and only writes new ones", async () => {
    const existingTranslation = {
      id: "youtube:dQw4w9WgXcQ:en:zh-CN:v1-demo",
      videoId: "dQw4w9WgXcQ",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segments: [{ index: 1, text: "ZH:Core idea", startMs: 500, endMs: 1_200 }],
      segmentCount: 1,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    } satisfies YoutubeTranslationRecord;
    const { store, translationRecords } = createStoreDouble({
      translation: existingTranslation
    });
    const translateBatch = vi.fn(async (segments: Array<{ index: number; text: string }>) =>
      segments.map((segment) => ({
        index: segment.index,
        text: `ZH:${segment.text}`
      }))
    );
    const service = createYoutubeTranslationService({
      store,
      translateBatch,
      now: () => new Date("2026-04-23T00:05:00.000Z")
    });

    const result = await service.translateSegments({
      videoId: "dQw4w9WgXcQ",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segmentIndexes: [1, 2]
    });

    expect(store.getYoutubeTranslationRecord).toHaveBeenCalledWith(
      "dQw4w9WgXcQ",
      "en",
      "zh-CN",
      "v1-demo"
    );
    expect(translateBatch).toHaveBeenCalledWith([{ index: 2, text: "Next step" }]);
    expect(store.upsertYoutubeTranslationRecord).toHaveBeenCalledTimes(1);
    expect(translationRecords[0]).toEqual({
      id: "youtube:dQw4w9WgXcQ:en:zh-CN:v1-demo",
      videoId: "dQw4w9WgXcQ",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segments: [
        { index: 1, text: "ZH:Core idea", startMs: 500, endMs: 1_200 },
        { index: 2, text: "ZH:Next step", startMs: 1_200, endMs: 2_100 }
      ],
      segmentCount: 2,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:05:00.000Z"
    });
    expect(result.segments).toEqual([
      { index: 1, text: "ZH:Core idea", startMs: 500, endMs: 1_200 },
      { index: 2, text: "ZH:Next step", startMs: 1_200, endMs: 2_100 }
    ]);
  });

  test("force refresh retranslates requested cached indexes", async () => {
    const existingTranslation = {
      id: "youtube:dQw4w9WgXcQ:en:zh-CN:v1-demo",
      videoId: "dQw4w9WgXcQ",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segments: [{ index: 1, text: "OLD:Core idea", startMs: 500, endMs: 1_200 }],
      segmentCount: 1,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    } satisfies YoutubeTranslationRecord;
    const { store, translationRecords } = createStoreDouble({
      translation: existingTranslation
    });
    const translateBatch = vi.fn(async (segments: Array<{ index: number; text: string }>) =>
      segments.map((segment) => ({
        index: segment.index,
        text: `NEW:${segment.text}`
      }))
    );
    const service = createYoutubeTranslationService({
      store,
      translateBatch,
      now: () => new Date("2026-04-23T00:10:00.000Z")
    });

    const result = await service.translateSegments({
      videoId: "dQw4w9WgXcQ",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segmentIndexes: [1],
      force: true
    });

    expect(translateBatch).toHaveBeenCalledWith([{ index: 1, text: "Core idea" }]);
    expect(result.segments).toEqual([
      { index: 1, text: "NEW:Core idea", startMs: 500, endMs: 1_200 }
    ]);
    expect(translationRecords[0]?.segments).toEqual([
      { index: 1, text: "NEW:Core idea", startMs: 500, endMs: 1_200 }
    ]);
    expect(translationRecords[0]?.createdAt).toBe("2026-04-23T00:00:00.000Z");
    expect(translationRecords[0]?.updatedAt).toBe("2026-04-23T00:10:00.000Z");
  });

  test("surfaces a concrete error when no backend returns usable translation segments", async () => {
    const { store } = createStoreDouble();
    const service = createYoutubeTranslationService({
      store
    });

    await expect(
      service.translateSegments({
        videoId: "dQw4w9WgXcQ",
        sourceLang: "en",
        targetLang: "zh-CN",
        transcriptVersion: "v1-demo",
        segmentIndexes: [1]
      })
    ).rejects.toThrow(/No usable YouTube translation result was returned/);
  });
});
