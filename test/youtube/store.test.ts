import { afterEach, describe, expect, test, vi } from "vitest";

const getMongoClientMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/rankings/mongo-store", () => ({
  getMongoClient: getMongoClientMock
}));

import {
  createYoutubeStore,
} from "../../src/youtube/store";
import type {
  YoutubeHighlightProfileRecord,
  YoutubeHighlightRecord,
  YoutubeTranscriptRecord,
  YoutubeTranslationRecord,
  YoutubeVideoRecord
} from "../../src/youtube/types";

type Filter = Record<string, unknown>;

function matchesFilter(doc: Record<string, unknown>, filter: Filter) {
  return Object.entries(filter).every(([key, value]) => doc[key] === value);
}

function createFakeCollection<T extends Record<string, unknown>>() {
  const docs: T[] = [];

  const findOne = vi.fn(async (filter: Filter) => {
    return docs.find((doc) => matchesFilter(doc, filter)) ?? null;
  });

  const find = vi.fn((filter: Filter) => ({
    toArray: vi.fn(async () => docs.filter((doc) => matchesFilter(doc, filter)))
  }));

  const updateOne = vi.fn(async (filter: Filter, update: { $set?: Partial<T> }, options?: { upsert?: boolean }) => {
    const next = {
      ...(docs.find((doc) => matchesFilter(doc, filter)) ?? {}),
      ...(update.$set ?? {})
    } as T;
    const index = docs.findIndex((doc) => matchesFilter(doc, filter));

    if (index >= 0) {
      docs[index] = next;
    } else if (options?.upsert) {
      docs.push(next);
    }

    return {
      acknowledged: true,
      matchedCount: index >= 0 ? 1 : 0,
      modifiedCount: 1,
      upsertedCount: index >= 0 ? 0 : 1
    };
  });

  return {
    docs,
    find,
    findOne,
    updateOne
  };
}

function createFakeMongoClient() {
  const collections = new Map<string, ReturnType<typeof createFakeCollection>>();
  const dbCalls: string[] = [];

  const db = vi.fn((name?: string) => {
    dbCalls.push(name ?? "");
    return {
      collection<T extends Record<string, unknown>>(collectionName: string) {
        if (!collections.has(collectionName)) {
          collections.set(collectionName, createFakeCollection<T>());
        }

        return collections.get(collectionName) as ReturnType<typeof createFakeCollection<T>>;
      }
    };
  });

  return {
    db,
    dbCalls,
    collections
  };
}

function expectAllDbCallsToUseName(dbCalls: string[], expectedName: string) {
  expect(dbCalls.length).toBeGreaterThan(0);
  expect(dbCalls.every((call) => call === expectedName)).toBe(true);
}

async function loadFreshYoutubeStoreModule() {
  vi.resetModules();
  return import("../../src/youtube/store");
}

afterEach(() => {
  delete process.env.SKILLHARBOR_MONGO_DB;
  getMongoClientMock.mockReset();
});

describe("youtube store", () => {
  test("round-trips youtube video records", async () => {
    const client = createFakeMongoClient();
    const store = createYoutubeStore(client);
    const record: YoutubeVideoRecord = {
      id: "youtube:dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: "Never Gonna Give You Up",
      channelTitle: "Rick Astley",
      publishedAt: "1987-07-27T00:00:00.000Z",
      durationSec: 212,
      thumbnailUrl: "https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
      summary: {
        text: "A classic pop video.",
        provider: "inference",
        model: "gpt-5.4",
        promptVersion: "prompt-v1",
        transcriptVersion: "v1-dQw4w9WgXcQ",
        createdAt: "2026-04-22T00:00:00.000Z",
        updatedAt: "2026-04-22T00:00:00.000Z"
      },
      transcriptStatus: "ready",
      availableCaptionTracks: [
        {
          lang: "en",
          kind: "manual",
          source: "youtube"
        }
      ],
      sourceLang: "en",
      nativeTargetLangs: ["zh-CN"],
      transcriptVersion: "v1-dQw4w9WgXcQ",
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:00:00.000Z"
    };

    await store.upsertYoutubeVideoRecord(record);

    expect(client.collections.get("youtube_videos")?.updateOne).toHaveBeenCalledWith(
      { id: "youtube:dQw4w9WgXcQ" },
      { $set: record },
      { upsert: true }
    );

    const fetched = await store.getYoutubeVideoRecord("dQw4w9WgXcQ");

    expect(fetched).toEqual(record);
    expect(client.collections.get("youtube_videos")?.findOne).toHaveBeenCalledWith({
      id: "youtube:dQw4w9WgXcQ"
    });
  });

  test("returns null for a missing transcript record", async () => {
    const client = createFakeMongoClient();
    const store = createYoutubeStore(client);

    const fetched = await store.getYoutubeTranscript("missing", "en", "v1-missing");

    expect(fetched).toBeNull();
    expect(client.collections.get("youtube_transcripts")?.findOne).toHaveBeenCalledWith({
      id: "youtube:missing:en:v1-missing"
    });
  });

  test("round-trips youtube transcript records by composite key", async () => {
    const client = createFakeMongoClient();
    const store = createYoutubeStore(client);
    const record: YoutubeTranscriptRecord = {
      id: "youtube:dQw4w9WgXcQ:en:v1-dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      lang: "en",
      version: "v1-dQw4w9WgXcQ",
      source: "youtube-manual",
      segments: [
        {
          index: 0,
          text: "Hello world.",
          startMs: 1_000,
          durationMs: 2_500,
          endMs: 3_500
        }
      ],
      segmentCount: 1,
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:00:00.000Z"
    };

    await store.upsertYoutubeTranscript(record);

    expect(client.collections.get("youtube_transcripts")?.updateOne).toHaveBeenCalledWith(
      { id: "youtube:dQw4w9WgXcQ:en:v1-dQw4w9WgXcQ" },
      { $set: record },
      { upsert: true }
    );

    const fetched = await store.getYoutubeTranscript("dQw4w9WgXcQ", "en", "v1-dQw4w9WgXcQ");

    expect(fetched).toEqual(record);
    expect(client.collections.get("youtube_transcripts")?.findOne).toHaveBeenCalledWith({
      id: "youtube:dQw4w9WgXcQ:en:v1-dQw4w9WgXcQ"
    });
  });

  test("round-trips youtube highlight records by composite key", async () => {
    const client = createFakeMongoClient();
    const store = createYoutubeStore(client);
    const record: YoutubeHighlightRecord = {
      id: "youtube:dQw4w9WgXcQ:en:v1-dQw4w9WgXcQ:prompt-v1:gpt-5.4",
      videoId: "dQw4w9WgXcQ",
      sourceLang: "en",
      transcriptVersion: "v1-dQw4w9WgXcQ",
      promptVersion: "prompt-v1",
      model: "gpt-5.4",
      generationSource: "llm",
      items: [
        {
          id: "highlight-1",
          title: "Opening hook",
          quote: "Hello world.",
          startMs: 1_000,
          endMs: 3_500,
          confidence: 0.91
        }
      ],
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:00:00.000Z"
    };

    await store.upsertYoutubeHighlightRecord(record);

    expect(client.collections.get("youtube_highlights")?.updateOne).toHaveBeenCalledWith(
      { id: "youtube:dQw4w9WgXcQ:en:v1-dQw4w9WgXcQ:prompt-v1:gpt-5.4" },
      { $set: record },
      { upsert: true }
    );

    const fetched = await store.getYoutubeHighlightRecord(
      "dQw4w9WgXcQ",
      "en",
      "v1-dQw4w9WgXcQ",
      "prompt-v1",
      "gpt-5.4"
    );

    expect(fetched).toEqual(record);
    expect(client.collections.get("youtube_highlights")?.findOne).toHaveBeenCalledWith({
      id: "youtube:dQw4w9WgXcQ:en:v1-dQw4w9WgXcQ:prompt-v1:gpt-5.4"
    });

    await store.upsertYoutubeHighlightRecord({
      ...record,
      id: "youtube:dQw4w9WgXcQ:en:v1-dQw4w9WgXcQ:prompt-v1:qwen2.5",
      model: "qwen2.5"
    });

    await store.upsertYoutubeHighlightRecord({
      ...record,
      id: "youtube:dQw4w9WgXcQ:en:v2-other:prompt-v1:gpt-5.4",
      transcriptVersion: "v2-other"
    });

    const currentHighlights = await store.listYoutubeHighlightRecords(
      "dQw4w9WgXcQ",
      "v1-dQw4w9WgXcQ"
    );

    expect(currentHighlights.map((item) => item.model)).toEqual(["gpt-5.4", "qwen2.5"]);
  });

  test("round-trips active highlight profile records", async () => {
    const client = createFakeMongoClient();
    const store = createYoutubeStore(client);
    const record: YoutubeHighlightProfileRecord = {
      id: "genre.fps.custom",
      profile: {
        id: "genre.fps.custom",
        name: "Custom FPS",
        scope: "genre",
        genre: "fps",
        gameTitle: null,
        priority: 120,
        classificationHints: {
          titleKeywords: ["valorant"],
          minConfidence: 0.7
        },
        signals: {
          audioPeak: 0.25,
          frameOcr: 0.35,
          manualMarkers: 1
        },
        aiRefine: {
          enabled: true,
          topPercent: 20,
          maxCandidates: 24,
          tasks: ["rerank", "reason"]
        },
        rules: [
          {
            id: "ace",
            label: "Ace",
            when: {
              ocrAny: ["ace"]
            },
            score: 0.95
          }
        ],
        output: {
          targetCount: 8,
          minClipMs: 8_000,
          maxClipMs: 45_000,
          paddingBeforeMs: 3_000,
          paddingAfterMs: 5_000,
          mergeGapMs: 6_000
        }
      },
      version: 2,
      active: true,
      createdAt: "2026-05-06T00:00:00.000Z",
      updatedAt: "2026-05-06T00:00:00.000Z"
    };
    const inactiveRecord: YoutubeHighlightProfileRecord = {
      ...record,
      id: "genre.fps.inactive",
      profile: {
        ...record.profile,
        id: "genre.fps.inactive"
      },
      active: false
    };

    await store.upsertYoutubeHighlightProfileRecord(record);
    await store.upsertYoutubeHighlightProfileRecord(inactiveRecord);

    expect(client.collections.get("youtube_highlight_profiles")?.updateOne).toHaveBeenCalledWith(
      { id: "genre.fps.custom" },
      { $set: record },
      { upsert: true }
    );
    expect(await store.getYoutubeHighlightProfileRecord("genre.fps.custom")).toEqual(record);
    expect(await store.listYoutubeHighlightProfileRecords({ active: true })).toEqual([record]);
  });

  test("rejects invalid highlight profile records before persistence", async () => {
    const client = createFakeMongoClient();
    const store = createYoutubeStore(client);

    await expect(
      store.upsertYoutubeHighlightProfileRecord({
        id: "bad-profile",
        profile: {
          id: "bad-profile",
          name: "Bad",
          scope: "genre",
          priority: 1,
          classificationHints: {},
          signals: {
            unknownSignal: 1
          },
          rules: [],
          output: {
            targetCount: 1,
            minClipMs: 10_000,
            maxClipMs: 5_000,
            paddingBeforeMs: 0,
            paddingAfterMs: 0,
            mergeGapMs: 0
          }
        },
        version: 1,
        active: true,
        createdAt: "2026-05-06T00:00:00.000Z",
        updatedAt: "2026-05-06T00:00:00.000Z"
      } as YoutubeHighlightProfileRecord)
    ).rejects.toThrow("Invalid highlight profile");

    expect(client.collections.get("youtube_highlight_profiles")).toBeUndefined();
  });

  test("round-trips youtube translation records with segment timing", async () => {
    const client = createFakeMongoClient();
    const store = createYoutubeStore(client);
    const record: YoutubeTranslationRecord = {
      id: "youtube:dQw4w9WgXcQ:en:zh-CN:v1-dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-dQw4w9WgXcQ",
      segments: [
        {
          index: 0,
          text: "你好，世界。",
          startMs: 1_000,
          endMs: 3_500
        }
      ],
      segmentCount: 1,
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:00:00.000Z"
    };

    await store.upsertYoutubeTranslationRecord(record);

    expect(client.collections.get("youtube_translations")?.updateOne).toHaveBeenCalledWith(
      { id: "youtube:dQw4w9WgXcQ:en:zh-CN:v1-dQw4w9WgXcQ" },
      { $set: record },
      { upsert: true }
    );

    const fetched = await store.getYoutubeTranslationRecord(
      "dQw4w9WgXcQ",
      "en",
      "zh-CN",
      "v1-dQw4w9WgXcQ"
    );

    expect(fetched).toEqual(record);
    await store.upsertYoutubeTranslationRecord({
      ...record,
      id: "youtube:dQw4w9WgXcQ:en:fr:v1-dQw4w9WgXcQ",
      targetLang: "fr"
    });

    await store.upsertYoutubeTranslationRecord({
      ...record,
      id: "youtube:dQw4w9WgXcQ:en:zh-CN:v2-other",
      transcriptVersion: "v2-other"
    });

    const currentTranslations = await store.listYoutubeTranslationRecords(
      "dQw4w9WgXcQ",
      "v1-dQw4w9WgXcQ"
    );

    expect(currentTranslations.map((item) => item.targetLang)).toEqual(["zh-CN", "fr"]);
  });

  test("shared wrapper API resolves the db name at runtime", async () => {
    const client = createFakeMongoClient();
    process.env.SKILLHARBOR_MONGO_DB = "youtube_test_db";
    getMongoClientMock.mockResolvedValue(client);
    const youtubeStore = await loadFreshYoutubeStoreModule();

    const fetched = await youtubeStore.getYoutubeVideoRecord("missing-video");

    expect(fetched).toBeNull();
    expect(client.dbCalls).toEqual(["youtube_test_db"]);
  });

  test("shared wrapper API round-trips records and returns null for missing ones", async () => {
    const client = createFakeMongoClient();
    process.env.SKILLHARBOR_MONGO_DB = "youtube_test_db";
    getMongoClientMock.mockResolvedValue(client);
    const youtubeStore = await loadFreshYoutubeStoreModule();

    const videoRecord: YoutubeVideoRecord = {
      id: "youtube:dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      transcriptStatus: "missing",
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:00:00.000Z"
    };

    await youtubeStore.upsertYoutubeVideoRecord(videoRecord);
    expect(await youtubeStore.getYoutubeVideoRecord("dQw4w9WgXcQ")).toEqual(videoRecord);

    const transcriptRecord: YoutubeTranscriptRecord = {
      id: "youtube:dQw4w9WgXcQ:en:v1-dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      lang: "en",
      version: "v1-dQw4w9WgXcQ",
      source: "youtube-manual",
      segments: [],
      segmentCount: 0,
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:00:00.000Z"
    };

    await youtubeStore.upsertYoutubeTranscript(transcriptRecord);
    expect(await youtubeStore.getYoutubeTranscript("dQw4w9WgXcQ", "en", "v1-dQw4w9WgXcQ")).toEqual(transcriptRecord);
    expect(await youtubeStore.getYoutubeTranscript("dQw4w9WgXcQ", "en", "v2-missing")).toBeNull();

    const highlightRecord: YoutubeHighlightRecord = {
      id: "youtube:dQw4w9WgXcQ:en:v1-dQw4w9WgXcQ:prompt-v1:gpt-5.4",
      videoId: "dQw4w9WgXcQ",
      sourceLang: "en",
      transcriptVersion: "v1-dQw4w9WgXcQ",
      promptVersion: "prompt-v1",
      model: "gpt-5.4",
      generationSource: "local-fallback",
      items: [],
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:00:00.000Z"
    };

    await youtubeStore.upsertYoutubeHighlightRecord(highlightRecord);
    expect(
      await youtubeStore.getYoutubeHighlightRecord(
        "dQw4w9WgXcQ",
        "en",
        "v1-dQw4w9WgXcQ",
        "prompt-v1",
        "gpt-5.4"
      )
    ).toEqual(highlightRecord);
    expect(
      await youtubeStore.getYoutubeHighlightRecord(
        "dQw4w9WgXcQ",
        "en",
        "v2-missing",
        "prompt-v1",
        "gpt-5.4"
      )
    ).toBeNull();

    expectAllDbCallsToUseName(client.dbCalls, "youtube_test_db");
  });

  test("shared wrapper API retries after an initial connection failure", async () => {
    const client = createFakeMongoClient();
    getMongoClientMock.mockClear();
    getMongoClientMock.mockRejectedValueOnce(new Error("initial connection failed"));
    getMongoClientMock.mockResolvedValueOnce(client);
    process.env.SKILLHARBOR_MONGO_DB = "youtube_test_db";
    const youtubeStore = await loadFreshYoutubeStoreModule();

    await expect(youtubeStore.getYoutubeVideoRecord("retry-video")).rejects.toThrow("initial connection failed");

    const fetched = await youtubeStore.getYoutubeVideoRecord("retry-video");

    expect(fetched).toBeNull();
    expect(getMongoClientMock).toHaveBeenCalledTimes(2);
    expect(client.dbCalls).toEqual(["youtube_test_db"]);
  });
});
