import { describe, expect, expectTypeOf, test } from "vitest";

import type {
  YoutubeCaptionTrack,
  YoutubeHighlightProfileRecord,
  YoutubeHighlightRecord,
  YoutubeRawTranscriptSegment,
  YoutubeSentenceTranscriptSegment,
  YoutubeTranscriptStatusPayload
} from "../../src/youtube/types";
import type { HighlightProfile } from "../../src/youtube/highlights/profile-types";

type ExpectedYoutubeCaptionTrack = {
  lang: string;
  kind: "manual" | "auto";
  source: "youtube";
};

type ExpectedYoutubeRawTranscriptSegment = {
  text: string;
  startMs: number;
  durationMs: number;
  lang: string;
  trackKind: "manual" | "auto";
};

type ExpectedYoutubeSentenceTranscriptSegment = {
  index: number;
  text: string;
  startMs: number;
  durationMs: number;
  endMs: number;
};

type ExpectedYoutubeTranscriptStatusPayload =
  | {
      videoId: string;
      transcriptStatus: "ready";
      transcriptReady: true;
      availableCaptionTracks: ExpectedYoutubeCaptionTrack[];
      sourceLang?: string;
      nativeTargetLangs?: string[];
      transcriptVersion?: string;
      transcriptProvider?: "supadata" | "youtube-watch";
      createdAt?: string;
      updatedAt?: string;
      errorMessage?: string;
    }
  | {
      videoId: string;
      transcriptStatus: "missing";
      transcriptReady: false;
      availableCaptionTracks: ExpectedYoutubeCaptionTrack[];
      sourceLang?: string;
      nativeTargetLangs?: string[];
      transcriptVersion?: string;
      transcriptProvider?: "supadata" | "youtube-watch";
      createdAt?: string;
      updatedAt?: string;
      errorMessage?: string;
    }
  | {
      videoId: string;
      transcriptStatus: "processing";
      transcriptReady: false;
      availableCaptionTracks: ExpectedYoutubeCaptionTrack[];
      sourceLang?: string;
      nativeTargetLangs?: string[];
      transcriptVersion?: string;
      transcriptProvider?: "supadata" | "youtube-watch";
      createdAt?: string;
      updatedAt?: string;
      errorMessage?: string;
    }
  | {
      videoId: string;
      transcriptStatus: "failed";
      transcriptReady: false;
      availableCaptionTracks: ExpectedYoutubeCaptionTrack[];
      sourceLang?: string;
      nativeTargetLangs?: string[];
      transcriptVersion?: string;
      transcriptProvider?: "supadata" | "youtube-watch";
      createdAt?: string;
      updatedAt?: string;
      errorMessage?: string;
    };

type ExpectedYoutubeHighlightRecord = {
  id: string;
  videoId: string;
  sourceLang: string;
  transcriptVersion: string;
  promptVersion: string;
  model: string;
  generationSource: "llm" | "local-fallback";
  items: Array<{
    id: string;
    title: string;
    quote: string;
    startMs: number;
    endMs: number;
    confidence?: number;
  }>;
  keywords?: string;
  createdAt: string;
  updatedAt: string;
};

type ExpectedYoutubeHighlightProfileRecord = {
  id: string;
  profile: HighlightProfile;
  version: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

describe("youtube domain types", () => {
  test("describes caption tracks and raw transcript segments", () => {
    const captionTrack: YoutubeCaptionTrack = {
      lang: "en",
      kind: "manual",
      source: "youtube"
    };

    const rawSegment: YoutubeRawTranscriptSegment = {
      text: "Hello world.",
      startMs: 1_000,
      durationMs: 2_500,
      lang: "en",
      trackKind: "manual"
    };

    expect(captionTrack.kind).toBe("manual");
    expect(rawSegment.trackKind).toBe("manual");
    expectTypeOf<YoutubeCaptionTrack>().toEqualTypeOf<ExpectedYoutubeCaptionTrack>();
    expectTypeOf<YoutubeRawTranscriptSegment>().toEqualTypeOf<ExpectedYoutubeRawTranscriptSegment>();
  });

  test("describes sentence-level transcript segments", () => {
    const sentenceSegment: YoutubeSentenceTranscriptSegment = {
      index: 0,
      text: "Hello world.",
      startMs: 1_000,
      durationMs: 2_500,
      endMs: 3_500
    };

    expect(sentenceSegment.endMs).toBe(3_500);
    expectTypeOf<YoutubeSentenceTranscriptSegment>().toEqualTypeOf<ExpectedYoutubeSentenceTranscriptSegment>();
  });

  test("describes transcript status payloads", () => {
    const readyStatus: YoutubeTranscriptStatusPayload = {
      videoId: "dQw4w9WgXcQ",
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
      transcriptReady: true,
      createdAt: "2026-04-22T00:00:00.000Z",
      updatedAt: "2026-04-22T00:00:00.000Z"
    };

    const processingStatus: YoutubeTranscriptStatusPayload = {
      videoId: "dQw4w9WgXcQ",
      transcriptStatus: "processing",
      availableCaptionTracks: [],
      transcriptReady: false
    };

    expect(readyStatus.transcriptReady).toBe(true);
    expect(processingStatus.transcriptReady).toBe(false);
    expect(readyStatus.availableCaptionTracks).toHaveLength(1);
  });

  test("describes highlight records", () => {
    const highlight: YoutubeHighlightRecord = {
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

    expect(highlight.items[0]?.title).toBe("Opening hook");
    expectTypeOf<YoutubeHighlightRecord>().toEqualTypeOf<ExpectedYoutubeHighlightRecord>();
  });

  test("describes highlight profile records", () => {
    const profileRecord: YoutubeHighlightProfileRecord = {
      id: "genre.fps.default",
      profile: {
        id: "genre.fps.default",
        name: "FPS",
        scope: "genre",
        genre: "fps",
        priority: 100,
        classificationHints: {
          minConfidence: 0.72
        },
        signals: {
          audioPeak: 0.25,
          manualMarkers: 1
        },
        rules: [
          {
            id: "ace",
            label: "Ace",
            when: {
              ocrAny: ["ace"]
            },
            score: 0.9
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
      version: 1,
      active: true,
      createdAt: "2026-05-06T00:00:00.000Z",
      updatedAt: "2026-05-06T00:00:00.000Z"
    };

    expect(profileRecord.active).toBe(true);
    expectTypeOf<YoutubeHighlightProfileRecord>().toEqualTypeOf<ExpectedYoutubeHighlightProfileRecord>();
  });
});
