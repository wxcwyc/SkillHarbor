import type { HighlightCandidate } from "./engine";
import type {
  YoutubeHighlightCandidateRecord,
  YoutubeHighlightTimelineItem,
  YoutubeHighlightTimelineRecord
} from "../types";

export type TimelineStore = {
  upsertYoutubeHighlightCandidateRecord(
    record: YoutubeHighlightCandidateRecord
  ): Promise<YoutubeHighlightCandidateRecord>;
  getYoutubeHighlightCandidateRecord(id: string): Promise<YoutubeHighlightCandidateRecord | null>;
  upsertYoutubeHighlightTimelineRecord(
    record: YoutubeHighlightTimelineRecord
  ): Promise<YoutubeHighlightTimelineRecord>;
  getLatestYoutubeHighlightTimeline(
    videoId: string,
    profileId: string,
    transcriptVersion: string
  ): Promise<YoutubeHighlightTimelineRecord | null>;
};

function makeCandidateRecordId(
  videoId: string,
  profileId: string,
  transcriptVersion: string
) {
  return `youtube:${videoId}:${profileId}:${transcriptVersion}:candidates`;
}

function makeTimelineRecordId(
  videoId: string,
  profileId: string,
  transcriptVersion: string,
  updatedAt: string
) {
  return `youtube:${videoId}:${profileId}:${transcriptVersion}:timeline:${updatedAt}`;
}

export async function saveGeneratedCandidates(
  params: {
    videoId: string;
    profileId: string;
    transcriptVersion: string;
    candidates: HighlightCandidate[];
  },
  store: TimelineStore
): Promise<YoutubeHighlightCandidateRecord> {
  const timestamp = new Date().toISOString();
  const id = makeCandidateRecordId(params.videoId, params.profileId, params.transcriptVersion);

  const existing = await store.getYoutubeHighlightCandidateRecord(id);

  const record: YoutubeHighlightCandidateRecord = {
    id,
    videoId: params.videoId,
    profileId: params.profileId,
    transcriptVersion: params.transcriptVersion,
    candidates: params.candidates.map((c) => ({
      id: c.id,
      title: c.title,
      startMs: c.startMs,
      endMs: c.endMs,
      score: c.score,
      confidence: c.confidence,
      reasons: c.reasons
    })),
    createdAt: existing?.createdAt ?? timestamp,
    updatedAt: timestamp
  };

  return store.upsertYoutubeHighlightCandidateRecord(record);
}

export async function saveEditedTimeline(
  params: {
    videoId: string;
    profileId: string;
    transcriptVersion: string;
    items: YoutubeHighlightTimelineItem[];
  },
  store: TimelineStore
): Promise<YoutubeHighlightTimelineRecord> {
  const timestamp = new Date().toISOString();
  const id = makeTimelineRecordId(
    params.videoId,
    params.profileId,
    params.transcriptVersion,
    timestamp
  );

  const record: YoutubeHighlightTimelineRecord = {
    id,
    videoId: params.videoId,
    profileId: params.profileId,
    transcriptVersion: params.transcriptVersion,
    items: params.items,
    createdAt: timestamp,
    updatedAt: timestamp
  };

  return store.upsertYoutubeHighlightTimelineRecord(record);
}

export async function getLatestTimeline(
  params: {
    videoId: string;
    profileId: string;
    transcriptVersion: string;
  },
  store: TimelineStore
): Promise<YoutubeHighlightTimelineRecord | null> {
  return store.getLatestYoutubeHighlightTimeline(
    params.videoId,
    params.profileId,
    params.transcriptVersion
  );
}
