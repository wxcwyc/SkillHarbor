import { describe, expect, it } from "vitest";
import {
  saveGeneratedCandidates,
  saveEditedTimeline,
  getLatestTimeline
} from "../../../src/youtube/highlights/timeline";
import type { TimelineStore } from "../../../src/youtube/highlights/timeline";
import type { HighlightCandidate } from "../../../src/youtube/highlights/engine";
import type {
  YoutubeHighlightCandidateRecord,
  YoutubeHighlightTimelineRecord
} from "../../../src/youtube/types";

function makeCandidate(id: string, score = 0.8): HighlightCandidate {
  return {
    id,
    title: `Candidate ${id}`,
    startMs: 5000,
    endMs: 15000,
    score,
    confidence: score,
    profileId: "test-profile",
    reasons: ["Hit"],
    matchedSignals: []
  };
}

function createFakeStore(): TimelineStore & {
  candidates: Map<string, YoutubeHighlightCandidateRecord>;
  timelines: YoutubeHighlightTimelineRecord[];
} {
  const candidates = new Map<string, YoutubeHighlightCandidateRecord>();
  const timelines: YoutubeHighlightTimelineRecord[] = [];

  return {
    candidates,
    timelines,
    async upsertYoutubeHighlightCandidateRecord(record) {
      candidates.set(record.id, record);
      return record;
    },
    async getYoutubeHighlightCandidateRecord(id) {
      return candidates.get(id) ?? null;
    },
    async upsertYoutubeHighlightTimelineRecord(record) {
      timelines.push(record);
      return record;
    },
    async getLatestYoutubeHighlightTimeline(videoId, profileId, transcriptVersion) {
      const matches = timelines.filter(
        (t) =>
          t.videoId === videoId &&
          t.profileId === profileId &&
          t.transcriptVersion === transcriptVersion
      );
      if (matches.length === 0) return null;
      return matches.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    }
  };
}

describe("saveGeneratedCandidates", () => {
  it("saves candidates and returns the record", async () => {
    const store = createFakeStore();
    const candidates = [makeCandidate("c1", 0.9), makeCandidate("c2", 0.7)];

    const record = await saveGeneratedCandidates(
      { videoId: "v1", profileId: "fps", transcriptVersion: "v1-abc", candidates },
      store
    );

    expect(record.videoId).toBe("v1");
    expect(record.profileId).toBe("fps");
    expect(record.transcriptVersion).toBe("v1-abc");
    expect(record.candidates).toHaveLength(2);
    expect(record.candidates[0].id).toBe("c1");
    expect(record.candidates[0].score).toBe(0.9);
  });

  it("preserves createdAt on subsequent upserts", async () => {
    const store = createFakeStore();
    const candidates = [makeCandidate("c1")];

    const first = await saveGeneratedCandidates(
      { videoId: "v1", profileId: "fps", transcriptVersion: "v1-abc", candidates },
      store
    );
    await new Promise((r) => setTimeout(r, 5));
    const second = await saveGeneratedCandidates(
      { videoId: "v1", profileId: "fps", transcriptVersion: "v1-abc", candidates },
      store
    );

    expect(second.createdAt).toBe(first.createdAt);
    expect(second.updatedAt).not.toBe(first.updatedAt);
  });

  it("preserves source candidate id in the record", async () => {
    const store = createFakeStore();
    const record = await saveGeneratedCandidates(
      {
        videoId: "v1",
        profileId: "fps",
        transcriptVersion: "v1-abc",
        candidates: [makeCandidate("original-id")]
      },
      store
    );
    expect(record.candidates[0].id).toBe("original-id");
  });
});

describe("saveEditedTimeline", () => {
  it("saves edited timeline with changed start/end/title/order/enabled", async () => {
    const store = createFakeStore();
    const items = [
      {
        candidateId: "c1",
        title: "Epic Headshot",
        startMs: 4000,
        endMs: 14000,
        enabled: true,
        order: 0
      },
      {
        candidateId: "c2",
        title: "Disabled clip",
        startMs: 30000,
        endMs: 40000,
        enabled: false,
        order: 1
      }
    ];

    const record = await saveEditedTimeline(
      { videoId: "v1", profileId: "fps", transcriptVersion: "v1-abc", items },
      store
    );

    expect(record.videoId).toBe("v1");
    expect(record.items).toHaveLength(2);
    expect(record.items[0].title).toBe("Epic Headshot");
    expect(record.items[1].enabled).toBe(false);
  });
});

describe("getLatestTimeline", () => {
  it("returns null when no timeline exists", async () => {
    const store = createFakeStore();
    const result = await getLatestTimeline(
      { videoId: "v1", profileId: "fps", transcriptVersion: "v1-abc" },
      store
    );
    expect(result).toBeNull();
  });

  it("returns the latest timeline by updatedAt", async () => {
    const store = createFakeStore();
    const params = { videoId: "v1", profileId: "fps", transcriptVersion: "v1-abc" };

    await saveEditedTimeline(
      { ...params, items: [{ candidateId: "c1", title: "First", startMs: 0, endMs: 5000, enabled: true, order: 0 }] },
      store
    );
    await new Promise((r) => setTimeout(r, 5));
    await saveEditedTimeline(
      { ...params, items: [{ candidateId: "c2", title: "Second", startMs: 10000, endMs: 15000, enabled: true, order: 0 }] },
      store
    );

    const latest = await getLatestTimeline(params, store);
    expect(latest).not.toBeNull();
    expect(latest!.items[0].title).toBe("Second");
  });

  it("reads latest timeline for a specific video/profile/version", async () => {
    const store = createFakeStore();

    await saveEditedTimeline(
      {
        videoId: "v1",
        profileId: "fps",
        transcriptVersion: "v1-abc",
        items: [{ candidateId: "c1", title: "V1 clip", startMs: 0, endMs: 5000, enabled: true, order: 0 }]
      },
      store
    );
    await saveEditedTimeline(
      {
        videoId: "v2",
        profileId: "fps",
        transcriptVersion: "v1-abc",
        items: [{ candidateId: "c2", title: "V2 clip", startMs: 0, endMs: 5000, enabled: true, order: 0 }]
      },
      store
    );

    const v1Timeline = await getLatestTimeline(
      { videoId: "v1", profileId: "fps", transcriptVersion: "v1-abc" },
      store
    );
    expect(v1Timeline!.items[0].title).toBe("V1 clip");
  });
});
