import { getMongoClient } from "../rankings/mongo-store";
import type {
  YoutubeHighlightRecord,
  YoutubeTranscriptRecord,
  YoutubeTranslationRecord,
  YoutubeVideoRecord
} from "./types";

const VIDEO_COLLECTION = "youtube_videos";
const TRANSCRIPT_COLLECTION = "youtube_transcripts";
const HIGHLIGHT_COLLECTION = "youtube_highlights";
const TRANSLATION_COLLECTION = "youtube_translations";
const DEFAULT_DATABASE_NAME = "skillharbor";

type MongoCollectionLike = {
  findOne(filter: Record<string, unknown>): Promise<unknown | null>;
  updateOne(
    filter: Record<string, unknown>,
    update: { $set?: unknown },
    options?: { upsert?: boolean }
  ): Promise<unknown>;
};

type MongoDbLike = {
  collection(name: string): MongoCollectionLike;
};

type MongoClientLike = {
  db(name?: string): MongoDbLike;
};

export type YoutubeStoreOptions = {
  dbName?: string;
};

function resolveDbName(options?: YoutubeStoreOptions) {
  return options?.dbName ?? DEFAULT_DATABASE_NAME;
}

function makeVideoRecordId(videoId: string) {
  return `youtube:${videoId}`;
}

function makeTranscriptRecordId(videoId: string, lang: string, version: string) {
  return `youtube:${videoId}:${lang}:${version}`;
}

function makeTranslationRecordId(
  videoId: string,
  sourceLang: string,
  targetLang: string,
  transcriptVersion: string
) {
  return `youtube:${videoId}:${sourceLang}:${targetLang}:${transcriptVersion}`;
}

function makeHighlightRecordId(
  videoId: string,
  sourceLang: string,
  transcriptVersion: string,
  promptVersion: string,
  model: string
) {
  return `youtube:${videoId}:${sourceLang}:${transcriptVersion}:${promptVersion}:${model}`;
}

function getDatabase(client: MongoClientLike, options?: YoutubeStoreOptions) {
  return client.db(resolveDbName(options));
}

function getVideoCollection(client: MongoClientLike, options?: YoutubeStoreOptions) {
  return getDatabase(client, options).collection(VIDEO_COLLECTION);
}

function getTranscriptCollection(client: MongoClientLike, options?: YoutubeStoreOptions) {
  return getDatabase(client, options).collection(TRANSCRIPT_COLLECTION);
}

function getTranslationCollection(client: MongoClientLike, options?: YoutubeStoreOptions) {
  return getDatabase(client, options).collection(TRANSLATION_COLLECTION);
}

function getHighlightCollection(client: MongoClientLike, options?: YoutubeStoreOptions) {
  return getDatabase(client, options).collection(HIGHLIGHT_COLLECTION);
}

export function createYoutubeStore(client: MongoClientLike, options?: YoutubeStoreOptions) {
  return {
    async getYoutubeVideoRecord(videoId: string) {
      return getVideoCollection(client, options).findOne({
        id: makeVideoRecordId(videoId)
      }) as Promise<YoutubeVideoRecord | null>;
    },

    async upsertYoutubeVideoRecord(record: YoutubeVideoRecord) {
      await getVideoCollection(client, options).updateOne({ id: record.id }, { $set: record }, { upsert: true });
      return record;
    },

    async getYoutubeTranscript(videoId: string, lang: string, version: string) {
      return getTranscriptCollection(client, options).findOne({
        id: makeTranscriptRecordId(videoId, lang, version)
      }) as Promise<YoutubeTranscriptRecord | null>;
    },

    async upsertYoutubeTranscript(record: YoutubeTranscriptRecord) {
      await getTranscriptCollection(client, options).updateOne({ id: record.id }, { $set: record }, { upsert: true });
      return record;
    },

    async getYoutubeHighlightRecord(
      videoId: string,
      sourceLang: string,
      transcriptVersion: string,
      promptVersion: string,
      model: string
    ) {
      return getHighlightCollection(client, options).findOne({
        id: makeHighlightRecordId(videoId, sourceLang, transcriptVersion, promptVersion, model)
      }) as Promise<YoutubeHighlightRecord | null>;
    },

    async upsertYoutubeHighlightRecord(record: YoutubeHighlightRecord) {
      await getHighlightCollection(client, options).updateOne({ id: record.id }, { $set: record }, { upsert: true });
      return record;
    },

    async getYoutubeTranslationRecord(
      videoId: string,
      sourceLang: string,
      targetLang: string,
      transcriptVersion: string
    ) {
      return getTranslationCollection(client, options).findOne({
        id: makeTranslationRecordId(videoId, sourceLang, targetLang, transcriptVersion)
      }) as Promise<YoutubeTranslationRecord | null>;
    },

    async upsertYoutubeTranslationRecord(record: YoutubeTranslationRecord) {
      await getTranslationCollection(client, options).updateOne(
        { id: record.id },
        { $set: record },
        { upsert: true }
      );
      return record;
    }
  };
}

let sharedStorePromise: Promise<ReturnType<typeof createYoutubeStore>> | null = null;

async function getSharedYoutubeStore() {
  if (!sharedStorePromise) {
    sharedStorePromise = (async () => {
      try {
        const client = await getMongoClient();
        return createYoutubeStore(client as MongoClientLike, {
          dbName: process.env.SKILLHARBOR_MONGO_DB ?? DEFAULT_DATABASE_NAME
        });
      } catch (error) {
        sharedStorePromise = null;
        throw error;
      }
    })();
  }

  return sharedStorePromise;
}

export async function getYoutubeVideoRecord(videoId: string) {
  return (await getSharedYoutubeStore()).getYoutubeVideoRecord(videoId);
}

export async function upsertYoutubeVideoRecord(record: YoutubeVideoRecord) {
  return (await getSharedYoutubeStore()).upsertYoutubeVideoRecord(record);
}

export async function getYoutubeTranscript(videoId: string, lang: string, version: string) {
  return (await getSharedYoutubeStore()).getYoutubeTranscript(videoId, lang, version);
}

export async function upsertYoutubeTranscript(record: YoutubeTranscriptRecord) {
  return (await getSharedYoutubeStore()).upsertYoutubeTranscript(record);
}

export async function getYoutubeHighlightRecord(
  videoId: string,
  sourceLang: string,
  transcriptVersion: string,
  promptVersion: string,
  model: string
) {
  return (await getSharedYoutubeStore()).getYoutubeHighlightRecord(
    videoId,
    sourceLang,
    transcriptVersion,
    promptVersion,
    model
  );
}

export async function upsertYoutubeHighlightRecord(record: YoutubeHighlightRecord) {
  return (await getSharedYoutubeStore()).upsertYoutubeHighlightRecord(record);
}

export async function getYoutubeTranslationRecord(
  videoId: string,
  sourceLang: string,
  targetLang: string,
  transcriptVersion: string
) {
  return (await getSharedYoutubeStore()).getYoutubeTranslationRecord(
    videoId,
    sourceLang,
    targetLang,
    transcriptVersion
  );
}

export async function upsertYoutubeTranslationRecord(record: YoutubeTranslationRecord) {
  return (await getSharedYoutubeStore()).upsertYoutubeTranslationRecord(record);
}
