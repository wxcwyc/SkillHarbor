import { getMongoClient } from "../rankings/mongo-store";
import type {
  YoutubeHighlightCandidateRecord,
  YoutubeHighlightProfileRecord,
  YoutubeHighlightRecord,
  YoutubeHighlightTimelineRecord,
  YoutubeTranscriptRecord,
  YoutubeTranslationRecord,
  YoutubeVideoRecord
} from "./types";
import { assertHighlightProfile } from "./highlights/profile-schema";

const VIDEO_COLLECTION = "youtube_videos";
const TRANSCRIPT_COLLECTION = "youtube_transcripts";
const HIGHLIGHT_COLLECTION = "youtube_highlights";
const HIGHLIGHT_PROFILE_COLLECTION = "youtube_highlight_profiles";
const TRANSLATION_COLLECTION = "youtube_translations";
const CANDIDATE_COLLECTION = "youtube_highlight_candidates";
const TIMELINE_COLLECTION = "youtube_highlight_timelines";
const DEFAULT_DATABASE_NAME = "skillharbor";

type MongoCollectionLike = {
  findOne(filter: Record<string, unknown>): Promise<unknown | null>;
  find?(filter: Record<string, unknown>): {
    toArray(): Promise<unknown[]>;
  };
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
  model: string,
  keywords?: string
) {
  const base = `youtube:${videoId}:${sourceLang}:${transcriptVersion}:${promptVersion}:${model}`;
  return keywords?.trim() ? `${base}:kw:${keywords.trim()}` : base;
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

function getHighlightProfileCollection(client: MongoClientLike, options?: YoutubeStoreOptions) {
  return getDatabase(client, options).collection(HIGHLIGHT_PROFILE_COLLECTION);
}

function getCandidateCollection(client: MongoClientLike, options?: YoutubeStoreOptions) {
  return getDatabase(client, options).collection(CANDIDATE_COLLECTION);
}

function getTimelineCollection(client: MongoClientLike, options?: YoutubeStoreOptions) {
  return getDatabase(client, options).collection(TIMELINE_COLLECTION);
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
      model: string,
      keywords?: string
    ) {
      return getHighlightCollection(client, options).findOne({
        id: makeHighlightRecordId(videoId, sourceLang, transcriptVersion, promptVersion, model, keywords)
      }) as Promise<YoutubeHighlightRecord | null>;
    },

    async upsertYoutubeHighlightRecord(record: YoutubeHighlightRecord) {
      await getHighlightCollection(client, options).updateOne({ id: record.id }, { $set: record }, { upsert: true });
      return record;
    },

    async getYoutubeHighlightProfileRecord(id: string) {
      return getHighlightProfileCollection(client, options).findOne({
        id
      }) as Promise<YoutubeHighlightProfileRecord | null>;
    },

    async upsertYoutubeHighlightProfileRecord(record: YoutubeHighlightProfileRecord) {
      assertHighlightProfile(record.profile);
      await getHighlightProfileCollection(client, options).updateOne(
        { id: record.id },
        { $set: record },
        { upsert: true }
      );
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
    },

    async listYoutubeTranslationRecords(videoId: string, transcriptVersion?: string) {
      const collection = getTranslationCollection(client, options);
      const filter = {
        videoId,
        ...(transcriptVersion ? { transcriptVersion } : {})
      };

      if (!collection.find) {
        return [];
      }

      return (await collection.find(filter).toArray()) as YoutubeTranslationRecord[];
    },

    async listYoutubeHighlightRecords(videoId: string, transcriptVersion?: string) {
      const collection = getHighlightCollection(client, options);
      const filter = {
        videoId,
        ...(transcriptVersion ? { transcriptVersion } : {})
      };

      if (!collection.find) {
        return [];
      }

      return (await collection.find(filter).toArray()) as YoutubeHighlightRecord[];
    },

    async listYoutubeHighlightProfileRecords(filter: { active?: boolean } = {}) {
      const collection = getHighlightProfileCollection(client, options);

      if (!collection.find) {
        return [];
      }

      return (await collection.find(filter).toArray()) as YoutubeHighlightProfileRecord[];
    },

    async upsertYoutubeHighlightCandidateRecord(record: YoutubeHighlightCandidateRecord) {
      await getCandidateCollection(client, options).updateOne(
        { id: record.id },
        { $set: record },
        { upsert: true }
      );
      return record;
    },

    async getYoutubeHighlightCandidateRecord(id: string) {
      return getCandidateCollection(client, options).findOne({ id }) as Promise<YoutubeHighlightCandidateRecord | null>;
    },

    async upsertYoutubeHighlightTimelineRecord(record: YoutubeHighlightTimelineRecord) {
      await getTimelineCollection(client, options).updateOne(
        { id: record.id },
        { $set: record },
        { upsert: true }
      );
      return record;
    },

    async getLatestYoutubeHighlightTimeline(
      videoId: string,
      profileId: string,
      transcriptVersion: string
    ) {
      const collection = getTimelineCollection(client, options);
      if (!collection.find) {
        return null;
      }
      const results = (await collection
        .find({ videoId, profileId, transcriptVersion })
        .toArray()) as YoutubeHighlightTimelineRecord[];
      if (results.length === 0) return null;
      return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    },

    async getAnyLatestYoutubeHighlightTimeline(videoId: string) {
      const collection = getTimelineCollection(client, options);
      if (!collection.find) {
        return null;
      }
      const results = (await collection
        .find({ videoId })
        .toArray()) as YoutubeHighlightTimelineRecord[];
      if (results.length === 0) return null;
      return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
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
  model: string,
  keywords?: string
) {
  return (await getSharedYoutubeStore()).getYoutubeHighlightRecord(
    videoId,
    sourceLang,
    transcriptVersion,
    promptVersion,
    model,
    keywords
  );
}

export async function upsertYoutubeHighlightRecord(record: YoutubeHighlightRecord) {
  return (await getSharedYoutubeStore()).upsertYoutubeHighlightRecord(record);
}

export async function getYoutubeHighlightProfileRecord(id: string) {
  return (await getSharedYoutubeStore()).getYoutubeHighlightProfileRecord(id);
}

export async function upsertYoutubeHighlightProfileRecord(record: YoutubeHighlightProfileRecord) {
  return (await getSharedYoutubeStore()).upsertYoutubeHighlightProfileRecord(record);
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

export async function listYoutubeTranslationRecords(videoId: string, transcriptVersion?: string) {
  return (await getSharedYoutubeStore()).listYoutubeTranslationRecords(videoId, transcriptVersion);
}

export async function listYoutubeHighlightRecords(videoId: string, transcriptVersion?: string) {
  return (await getSharedYoutubeStore()).listYoutubeHighlightRecords(videoId, transcriptVersion);
}

export async function listYoutubeHighlightProfileRecords(filter: { active?: boolean } = {}) {
  return (await getSharedYoutubeStore()).listYoutubeHighlightProfileRecords(filter);
}

export async function upsertYoutubeHighlightCandidateRecord(record: YoutubeHighlightCandidateRecord) {
  return (await getSharedYoutubeStore()).upsertYoutubeHighlightCandidateRecord(record);
}

export async function getYoutubeHighlightCandidateRecord(id: string) {
  return (await getSharedYoutubeStore()).getYoutubeHighlightCandidateRecord(id);
}

export async function upsertYoutubeHighlightTimelineRecord(record: YoutubeHighlightTimelineRecord) {
  return (await getSharedYoutubeStore()).upsertYoutubeHighlightTimelineRecord(record);
}

export async function getLatestYoutubeHighlightTimeline(
  videoId: string,
  profileId: string,
  transcriptVersion: string
) {
  return (await getSharedYoutubeStore()).getLatestYoutubeHighlightTimeline(
    videoId,
    profileId,
    transcriptVersion
  );
}

export async function getAnyLatestYoutubeHighlightTimeline(videoId: string) {
  return (await getSharedYoutubeStore()).getAnyLatestYoutubeHighlightTimeline(videoId);
}
