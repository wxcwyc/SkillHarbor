import { createYoutubeIngestService, type YoutubeIngestStore } from "./ingest";
import { createYoutubeHighlightService } from "./highlight-service";
import { createYoutubeTranslationService } from "./translation-service";
import { getYoutubeSummary } from "./summary-service";
import {
  getYoutubeTranscript as getStoredYoutubeTranscript,
  getYoutubeVideoRecord
} from "./store";
import type {
  YoutubeCaptionTrack,
  YoutubeRawTranscriptSegment,
  YoutubeTranscriptRecord,
  YoutubeTranscriptStatusPayload,
  YoutubeVideoRecord
} from "./types";

const YOUTUBE_DATA_API_BASE = "https://www.googleapis.com/youtube/v3";
const YOUTUBE_WATCH_URL = "https://www.youtube.com/watch";

type FetchLike = typeof fetch;

type YoutubePlayerResponse = {
  captions?: {
    playerCaptionsTracklistRenderer?: {
      captionTracks?: Array<{
        baseUrl?: string;
        languageCode?: string;
        kind?: string;
        vssId?: string;
      }>;
    };
  };
  videoDetails?: {
    title?: string;
    author?: string;
    lengthSeconds?: string;
    thumbnail?: {
      thumbnails?: Array<{
        url?: string;
      }>;
    };
  };
};

type YoutubeJson3Response = {
  events?: Array<{
    tStartMs?: number;
    dDurationMs?: number;
    segs?: Array<{
      utf8?: string;
    }>;
  }>;
};

type RuntimeCaptionTrack = YoutubeCaptionTrack & {
  baseUrl: string;
};

function buildMissingStatus(videoId: string): YoutubeTranscriptStatusPayload {
  return {
    videoId,
    transcriptStatus: "missing",
    transcriptReady: false,
    availableCaptionTracks: []
  };
}

function buildStatusFromVideoRecord(record: YoutubeVideoRecord): YoutubeTranscriptStatusPayload {
  const base = {
    videoId: record.videoId,
    availableCaptionTracks: record.availableCaptionTracks ?? [],
    sourceLang: record.sourceLang,
    nativeTargetLangs: record.nativeTargetLangs,
    transcriptVersion: record.transcriptVersion,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    errorMessage: record.errorMessage
  };

  switch (record.transcriptStatus) {
    case "ready":
      return {
        ...base,
        transcriptStatus: "ready",
        transcriptReady: true
      };
    case "processing":
      return {
        ...base,
        transcriptStatus: "processing",
        transcriptReady: false
      };
    case "failed":
      return {
        ...base,
        transcriptStatus: "failed",
        transcriptReady: false
      };
    default:
      return {
        ...base,
        transcriptStatus: "missing",
        transcriptReady: false
      };
  }
}

function getYoutubeApiKey() {
  return process.env.YOUTUBE_API_KEY ?? process.env.SKILLHARBOR_YOUTUBE_API_KEY ?? "";
}

function parseDurationSeconds(raw: string | undefined) {
  if (!raw) {
    return undefined;
  }

  const match = raw.match(/^(?:PT)?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) {
    const seconds = Number.parseInt(raw, 10);
    return Number.isNaN(seconds) ? undefined : seconds;
  }

  const hours = Number.parseInt(match[1] ?? "0", 10);
  const minutes = Number.parseInt(match[2] ?? "0", 10);
  const seconds = Number.parseInt(match[3] ?? "0", 10);
  return hours * 3600 + minutes * 60 + seconds;
}

function extractBalancedJsonObject(source: string, startIndex: number) {
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = startIndex; index < source.length; index += 1) {
    const character = source[index];

    if (escaped) {
      escaped = false;
      continue;
    }

    if (character === "\\") {
      escaped = true;
      continue;
    }

    if (character === "\"") {
      inString = !inString;
      continue;
    }

    if (inString) {
      continue;
    }

    if (character === "{") {
      depth += 1;
      continue;
    }

    if (character === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(startIndex, index + 1);
      }
    }
  }

  return null;
}

function parsePlayerResponseFromWatchHtml(html: string) {
  for (const marker of ["ytInitialPlayerResponse = ", "var ytInitialPlayerResponse = "]) {
    const markerIndex = html.indexOf(marker);
    if (markerIndex < 0) {
      continue;
    }

    const objectStart = html.indexOf("{", markerIndex + marker.length);
    if (objectStart < 0) {
      continue;
    }

    const json = extractBalancedJsonObject(html, objectStart);
    if (!json) {
      continue;
    }

    return JSON.parse(json) as YoutubePlayerResponse;
  }

  throw new Error("YouTube watch page is missing player metadata");
}

function buildRuntimeTrack(rawTrack: {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
  vssId?: string;
}) {
  if (!rawTrack.baseUrl || !rawTrack.languageCode) {
    return null;
  }

  const isAuto = rawTrack.kind === "asr" || rawTrack.vssId?.startsWith("a.") === true;
  return {
    lang: rawTrack.languageCode,
    kind: isAuto ? "auto" : "manual",
    source: "youtube" as const,
    baseUrl: rawTrack.baseUrl
  };
}

function buildTranscriptFragments(
  payload: YoutubeJson3Response,
  track: YoutubeCaptionTrack
): YoutubeRawTranscriptSegment[] {
  return (payload.events ?? []).flatMap((event) => {
    const text = (event.segs ?? [])
      .map((segment) => segment.utf8 ?? "")
      .join("")
      .replace(/\n/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!text) {
      return [];
    }

    return [
      {
        text,
        startMs: typeof event.tStartMs === "number" ? event.tStartMs : 0,
        durationMs: typeof event.dDurationMs === "number" ? event.dDurationMs : 0,
        lang: track.lang,
        trackKind: track.kind
      }
    ];
  });
}

export function createYoutubeRuntimeIngestService(options?: {
  fetchImpl?: FetchLike;
  store?: YoutubeIngestStore;
}) {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const playerResponseCache = new Map<string, Promise<YoutubePlayerResponse>>();
  const trackCache = new Map<string, RuntimeCaptionTrack[]>();

  async function loadPlayerResponse(videoId: string) {
    const cached = playerResponseCache.get(videoId);
    if (cached) {
      return cached;
    }

    const task = (async () => {
      const watchUrl = new URL(YOUTUBE_WATCH_URL);
      watchUrl.searchParams.set("v", videoId);
      watchUrl.searchParams.set("hl", "en");

      const response = await fetchImpl(watchUrl.toString());
      if (!response.ok) {
        throw new Error(`YouTube watch page failed with ${response.status}`);
      }

      return parsePlayerResponseFromWatchHtml(await response.text());
    })();

    playerResponseCache.set(videoId, task);
    return task;
  }

  async function loadRuntimeTracks(videoId: string) {
    const cached = trackCache.get(videoId);
    if (cached) {
      return cached;
    }

    const playerResponse = await loadPlayerResponse(videoId);
    const tracks = (playerResponse.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [])
      .map(buildRuntimeTrack)
      .filter((track): track is RuntimeCaptionTrack => track !== null);

    trackCache.set(videoId, tracks);
    return tracks;
  }

  return createYoutubeIngestService({
    store: options?.store,
    metadataClient: {
      async getVideoMetadata(videoId: string) {
        const apiKey = getYoutubeApiKey();
        if (apiKey) {
          const videosUrl = new URL(`${YOUTUBE_DATA_API_BASE}/videos`);
          videosUrl.searchParams.set("part", "snippet,contentDetails");
          videosUrl.searchParams.set("id", videoId);
          videosUrl.searchParams.set("key", apiKey);

          const response = await fetchImpl(videosUrl.toString());
          if (response.ok) {
            const payload = (await response.json()) as {
              items?: Array<{
                snippet?: {
                  title?: string;
                  channelTitle?: string;
                  publishedAt?: string;
                  thumbnails?: {
                    high?: {
                      url?: string;
                    };
                    default?: {
                      url?: string;
                    };
                  };
                };
                contentDetails?: {
                  duration?: string;
                };
              }>;
            };
            const item = payload.items?.[0];
            if (item) {
              return {
                title: item.snippet?.title,
                channelTitle: item.snippet?.channelTitle,
                publishedAt: item.snippet?.publishedAt,
                durationSec: parseDurationSeconds(item.contentDetails?.duration),
                thumbnailUrl:
                  item.snippet?.thumbnails?.high?.url ?? item.snippet?.thumbnails?.default?.url
              };
            }
          }
        }

        const playerResponse = await loadPlayerResponse(videoId);
        const thumbnails = playerResponse.videoDetails?.thumbnail?.thumbnails ?? [];
        const thumbnailUrl = thumbnails[thumbnails.length - 1]?.url;
        return {
          title: playerResponse.videoDetails?.title ?? `YouTube ${videoId}`,
          channelTitle: playerResponse.videoDetails?.author,
          durationSec: parseDurationSeconds(playerResponse.videoDetails?.lengthSeconds),
          thumbnailUrl
        };
      }
    },
    captionsClient: {
      async listTracks(videoId: string) {
        const runtimeTracks = await loadRuntimeTracks(videoId);
        return runtimeTracks.map(({ baseUrl: _baseUrl, ...track }) => track);
      },
      async getTrackSegments(videoId: string, track: YoutubeCaptionTrack) {
        const runtimeTrack = (await loadRuntimeTracks(videoId)).find(
          (candidate) => candidate.lang === track.lang && candidate.kind === track.kind
        );
        if (!runtimeTrack) {
          return [];
        }

        const transcriptUrl = new URL(runtimeTrack.baseUrl);
        transcriptUrl.searchParams.set("fmt", "json3");

        const response = await fetchImpl(transcriptUrl.toString());
        if (!response.ok) {
          throw new Error(`YouTube transcript fetch failed with ${response.status}`);
        }

        const payload = (await response.json()) as YoutubeJson3Response;
        return buildTranscriptFragments(payload, track);
      }
    }
  });
}

const youtubeIngestService = createYoutubeRuntimeIngestService();

export async function ingestYoutubeUrl(url: string): Promise<YoutubeTranscriptStatusPayload> {
  return youtubeIngestService.ingest(url);
}

export async function getYoutubeTranscriptStatus(videoId: string) {
  const record = await getYoutubeVideoRecord(videoId);
  return record ? buildStatusFromVideoRecord(record) : buildMissingStatus(videoId);
}

export async function getYoutubeTranscript(videoId: string, lang: string) {
  const record = await getYoutubeVideoRecord(videoId);
  const version = record?.transcriptVersion;
  if (!version) {
    return null;
  }

  return getStoredYoutubeTranscript(videoId, lang, version);
}

export async function getYoutubeDetailSummary(input: { url: string }) {
  return getYoutubeSummary(input);
}

const translationService = createYoutubeTranslationService();
const highlightService = createYoutubeHighlightService();

export async function translateYoutubeSegments(input: {
  videoId: string;
  sourceLang: string;
  targetLang: string;
  transcriptVersion: string;
  segmentIndexes: number[];
}) {
  return translationService.translateSegments(input);
}

export type { YoutubeTranscriptRecord };

export async function generateYoutubeHighlights(input: { videoId: string }) {
  return highlightService.generateHighlights(input);
}
