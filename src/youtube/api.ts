import {
  createYoutubeIngestService,
  extractYoutubeVideoId,
  type YoutubeIngestStore,
  type YoutubeMetadataClient,
  type YoutubeVideoMetadata
} from "./ingest";
import { createYoutubeHighlightService } from "./highlight-service";
import {
  createSupadataTranscriptClient,
  isSupadataConfigured,
  SUPADATA_PROVIDER_NAME
} from "./transcript-provider";
import { createYoutubeTranslationService } from "./translation-service";
import { getYoutubeSummary } from "./summary-service";
import {
  getYoutubeTranscript as getStoredYoutubeTranscript,
  getYoutubeVideoRecord,
  listYoutubeHighlightRecords,
  listYoutubeTranslationRecords,
  upsertYoutubeVideoRecord
} from "./store";
import type {
  YoutubeAnalysisSnapshot,
  YoutubeAnalysisSearchPayload,
  YoutubeAnalysisSearchResult,
  YoutubeCaptionTrack,
  YoutubeRawTranscriptSegment,
  YoutubeTranscriptProvider,
  YoutubeTranscriptRecord,
  YoutubeTranscriptStatusPayload,
  YoutubeVideoRecord
} from "./types";

const YOUTUBE_DATA_API_BASE = "https://www.googleapis.com/youtube/v3";
const YOUTUBE_OEMBED_URL = "https://www.youtube.com/oembed";
const YOUTUBE_WATCH_URL = "https://www.youtube.com/watch";
const YOUTUBE_WATCH_PROVIDER_NAME = "youtube-watch" as const;
const YOUTUBE_BOT_BLOCK_ERROR = "YouTube blocked transcript access and requested sign-in verification.";
const NO_USABLE_TRANSCRIPT_ERROR = "Transcript provider did not return usable transcript data.";

type FetchLike = typeof fetch;

type YoutubePlayerResponse = {
  playabilityStatus?: {
    status?: string;
    reason?: string;
  };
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
    canRetryTranscriptIngest: false,
    availableCaptionTracks: []
  };
}

function canRetryTranscriptIngest(record: YoutubeVideoRecord) {
  return (
    record.transcriptStatus === "failed" &&
    record.transcriptProvider === YOUTUBE_WATCH_PROVIDER_NAME &&
    isSupadataConfigured()
  );
}

function buildStatusFromVideoRecord(record: YoutubeVideoRecord): YoutubeTranscriptStatusPayload {
  const base = {
    videoId: record.videoId,
    availableCaptionTracks: record.availableCaptionTracks ?? [],
    sourceLang: record.sourceLang,
    nativeTargetLangs: record.nativeTargetLangs,
    transcriptVersion: record.transcriptVersion,
    transcriptProvider: record.transcriptProvider,
    canRetryTranscriptIngest: canRetryTranscriptIngest(record),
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

function getPlayabilityBlockMessage(playerResponse: YoutubePlayerResponse) {
  const status = playerResponse.playabilityStatus?.status?.trim().toUpperCase();
  const reason = playerResponse.playabilityStatus?.reason?.trim() ?? "";
  const normalizedReason = reason.toLowerCase();

  if (
    status === "LOGIN_REQUIRED" &&
    (normalizedReason.includes("not a bot") || normalizedReason.includes("sign in to confirm"))
  ) {
    return YOUTUBE_BOT_BLOCK_ERROR;
  }

  return null;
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

function buildMinimalMetadata(videoId: string): YoutubeVideoMetadata {
  return {
    title: `YouTube ${videoId}`
  };
}

function buildMetadataFromPlayerResponse(
  playerResponse: YoutubePlayerResponse,
  videoId: string
): YoutubeVideoMetadata {
  const thumbnails = playerResponse.videoDetails?.thumbnail?.thumbnails ?? [];
  const thumbnailUrl = thumbnails[thumbnails.length - 1]?.url;

  return {
    title: playerResponse.videoDetails?.title ?? `YouTube ${videoId}`,
    channelTitle: playerResponse.videoDetails?.author,
    durationSec: parseDurationSeconds(playerResponse.videoDetails?.lengthSeconds),
    thumbnailUrl
  };
}

function createYoutubeMetadataClient(options?: {
  fetchImpl?: FetchLike;
  loadPlayerResponse?: (videoId: string) => Promise<YoutubePlayerResponse>;
}): YoutubeMetadataClient {
  const fetchImpl = options?.fetchImpl ?? fetch;

  return {
    async getVideoMetadata(videoId: string) {
      const apiKey = getYoutubeApiKey().trim();
      if (apiKey) {
        try {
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
        } catch {
          // Fall through to weaker metadata sources.
        }
      }

      if (options?.loadPlayerResponse) {
        try {
          return buildMetadataFromPlayerResponse(await options.loadPlayerResponse(videoId), videoId);
        } catch {
          // Fall through to oEmbed/minimal metadata.
        }
      }

      try {
        const oembedUrl = new URL(YOUTUBE_OEMBED_URL);
        oembedUrl.searchParams.set("url", `https://www.youtube.com/watch?v=${videoId}`);
        oembedUrl.searchParams.set("format", "json");

        const response = await fetchImpl(oembedUrl.toString());
        if (response.ok) {
          const payload = (await response.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
          };
          return {
            title: payload.title ?? `YouTube ${videoId}`,
            channelTitle: payload.author_name,
            thumbnailUrl: payload.thumbnail_url
          };
        }
      } catch {
        // Ignore and use minimal metadata below.
      }

      return buildMinimalMetadata(videoId);
    }
  };
}

async function persistFailedStatus(params: {
  store?: YoutubeIngestStore;
  videoId: string;
  url: string;
  errorMessage: string;
  transcriptProvider?: YoutubeTranscriptProvider;
  availableCaptionTracks?: YoutubeCaptionTrack[];
  sourceLang?: string;
  nativeTargetLangs?: string[];
  transcriptVersion?: string;
}) {
  const timestamp = new Date().toISOString();
  const failedRecord: YoutubeVideoRecord = {
    id: `youtube:${params.videoId}`,
    videoId: params.videoId,
    url: params.url,
    transcriptStatus: "failed",
    availableCaptionTracks: params.availableCaptionTracks ?? [],
    sourceLang: params.sourceLang,
    nativeTargetLangs: params.nativeTargetLangs,
    transcriptVersion: params.transcriptVersion,
    transcriptProvider: params.transcriptProvider,
    createdAt: timestamp,
    updatedAt: timestamp,
    errorMessage: params.errorMessage
  };

  if (params.store) {
    await params.store.upsertYoutubeVideoRecord(failedRecord);
  } else {
    await upsertYoutubeVideoRecord(failedRecord);
  }

  return buildStatusFromVideoRecord(failedRecord);
}

function describeIngestFailure(sourceLabel: string, result: YoutubeTranscriptStatusPayload) {
  if (result.errorMessage?.trim()) {
    return `${sourceLabel}: ${result.errorMessage.trim()}`;
  }

  if (result.transcriptStatus === "missing") {
    return `${sourceLabel}: ${NO_USABLE_TRANSCRIPT_ERROR}`;
  }

  if (result.transcriptStatus === "processing") {
    return `${sourceLabel}: transcript is still processing`;
  }

  return `${sourceLabel}: transcript ingest ended in ${result.transcriptStatus}`;
}

function combineFailureMessages(primary: string, fallback: string) {
  return `${primary} Fallback failed as well: ${fallback}`;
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

    if (tracks.length === 0) {
      const blockMessage = getPlayabilityBlockMessage(playerResponse);
      if (blockMessage) {
        throw new Error(blockMessage);
      }
    }

    trackCache.set(videoId, tracks);
    return tracks;
  }

  const ingestService = createYoutubeIngestService({
    store: options?.store,
    providerName: YOUTUBE_WATCH_PROVIDER_NAME,
    metadataClient: createYoutubeMetadataClient({
      fetchImpl,
      loadPlayerResponse
    }),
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

  return {
    async ingest(url: string) {
      try {
        return await ingestService.ingest(url);
      } catch (error) {
        const videoId = extractYoutubeVideoId(url);
        const message = error instanceof Error ? error.message : "Unknown YouTube ingest failure";
        if (videoId && message === YOUTUBE_BOT_BLOCK_ERROR) {
          return persistFailedStatus({
            store: options?.store,
            videoId,
            url,
            transcriptProvider: YOUTUBE_WATCH_PROVIDER_NAME,
            errorMessage: message
          });
        }

        throw error;
      }
    }
  };
}

function createSupadataIngestService(options?: {
  fetchImpl?: FetchLike;
  store?: YoutubeIngestStore;
}) {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const transcriptClient = createSupadataTranscriptClient({ fetchImpl });
  const ingestService = createYoutubeIngestService({
    store: options?.store,
    providerName: SUPADATA_PROVIDER_NAME,
    metadataClient: createYoutubeMetadataClient({ fetchImpl }),
    captionsClient: transcriptClient
  });

  return {
    isConfigured() {
      return transcriptClient.isConfigured();
    },
    ingest(url: string) {
      return ingestService.ingest(url);
    }
  };
}

export function createYoutubeProviderFirstIngestService(options?: {
  fetchImpl?: FetchLike;
  store?: YoutubeIngestStore;
}) {
  const providerService = createSupadataIngestService(options);
  const fallbackService = createYoutubeRuntimeIngestService(options);

  return {
    async ingest(url: string): Promise<YoutubeTranscriptStatusPayload> {
      const videoId = extractYoutubeVideoId(url);
      let primaryFailure: string | null = null;

      if (providerService.isConfigured()) {
        try {
          const providerResult = await providerService.ingest(url);
          if (providerResult.transcriptReady) {
            return providerResult;
          }
          primaryFailure = describeIngestFailure("Supadata", providerResult);
        } catch (error) {
          primaryFailure =
            error instanceof Error
              ? `Supadata: ${error.message}`
              : "Supadata: transcript ingest failed";
        }
      }

      try {
        const fallbackResult = await fallbackService.ingest(url);
        if (fallbackResult.transcriptReady || !primaryFailure || !videoId) {
          return fallbackResult;
        }

        return persistFailedStatus({
          store: options?.store,
          videoId,
          url,
          transcriptProvider: YOUTUBE_WATCH_PROVIDER_NAME,
          availableCaptionTracks: fallbackResult.availableCaptionTracks,
          sourceLang: fallbackResult.sourceLang,
          nativeTargetLangs: fallbackResult.nativeTargetLangs,
          transcriptVersion: fallbackResult.transcriptVersion,
          errorMessage: combineFailureMessages(
            primaryFailure,
            describeIngestFailure("YouTube watch fallback", fallbackResult)
          )
        });
      } catch (error) {
        if (!primaryFailure || !videoId) {
          throw error;
        }

        const fallbackFailure =
          error instanceof Error ? `YouTube watch fallback: ${error.message}` : "YouTube watch fallback failed";

        return persistFailedStatus({
          store: options?.store,
          videoId,
          url,
          transcriptProvider: YOUTUBE_WATCH_PROVIDER_NAME,
          errorMessage: combineFailureMessages(primaryFailure, fallbackFailure)
        });
      }
    }
  };
}

const youtubeIngestService = createYoutubeProviderFirstIngestService();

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

export async function getYoutubeAnalysisSnapshot(videoId: string): Promise<YoutubeAnalysisSnapshot> {
  const record = await getYoutubeVideoRecord(videoId);
  const status = record ? buildStatusFromVideoRecord(record) : buildMissingStatus(videoId);
  const sourceTranscript =
    record?.transcriptStatus === "ready" && record.sourceLang && record.transcriptVersion
      ? await getStoredYoutubeTranscript(videoId, record.sourceLang, record.transcriptVersion)
      : null;
  const [translations, highlights] = record?.transcriptVersion
    ? await Promise.all([
        listYoutubeTranslationRecords(videoId, record.transcriptVersion),
        listYoutubeHighlightRecords(videoId, record.transcriptVersion)
      ])
    : [[], []];
  const summaryIsCurrent = Boolean(
    record?.summary &&
      (!record.transcriptVersion ||
        !record.summary.transcriptVersion ||
        record.summary.transcriptVersion === record.transcriptVersion)
  );
  const summaryIsStale = Boolean(
    record?.summary?.transcriptVersion &&
      record.transcriptVersion &&
      record.summary.transcriptVersion !== record.transcriptVersion
  );

  const stages = {
    transcript:
      record?.transcriptStatus === "ready"
        ? "ready"
        : record?.transcriptStatus === "failed"
          ? "failed"
          : "missing",
    summary: summaryIsCurrent ? "ready" : summaryIsStale ? "stale" : "missing",
    translation: translations.length > 0 ? "ready" : "missing",
    highlights: highlights.length > 0 ? "ready" : "missing"
  } satisfies YoutubeAnalysisSnapshot["stages"];
  const latestTranslationUpdatedAt = translations
    .map((item) => item.updatedAt)
    .sort()
    .at(-1);
  const latestHighlightUpdatedAt = highlights
    .map((item) => item.updatedAt)
    .sort()
    .at(-1);
  const transcriptSegmentCount = sourceTranscript?.segmentCount ?? 0;
  const translatedIndexes = new Set(
    translations.flatMap((record) => record.segments.map((segment) => segment.index))
  );
  const translationCoveragePercent =
    transcriptSegmentCount > 0
      ? Math.round((translatedIndexes.size / transcriptSegmentCount) * 100)
      : 0;
  const highlightCount = highlights.reduce((total, record) => total + record.items.length, 0);

  return {
    videoId,
    video: record,
    status,
    sourceTranscript,
    summary: summaryIsCurrent ? (record?.summary ?? null) : null,
    translations,
    highlights,
    stages,
    stageDetails: {
      transcript: {
        status: stages.transcript,
        updatedAt: record?.updatedAt,
        count: sourceTranscript?.segmentCount,
        provider: record?.transcriptProvider,
        canRefresh: true,
        canRetry:
          !record ||
          record.transcriptStatus === "missing" ||
          Boolean(status.canRetryTranscriptIngest),
        message: record?.errorMessage
      },
      summary: {
        status: stages.summary,
        updatedAt: record?.summary?.updatedAt ?? record?.summary?.createdAt,
        provider: record?.summary?.provider,
        model: record?.summary?.model,
        canRefresh: Boolean(record?.transcriptVersion),
        canRetry: stages.summary !== "ready" && Boolean(record?.transcriptVersion),
        message: summaryIsStale ? "Summary was generated from an older transcript version." : undefined
      },
      translation: {
        status: stages.translation,
        updatedAt: latestTranslationUpdatedAt,
        count: translations.length,
        canRefresh: Boolean(record?.transcriptVersion && record.sourceLang),
        canRetry: stages.translation !== "ready" && Boolean(record?.transcriptVersion && record.sourceLang)
      },
      highlights: {
        status: stages.highlights,
        updatedAt: latestHighlightUpdatedAt,
        count: highlightCount,
        provider: highlights.some((record) => record.generationSource === "llm")
          ? "llm"
          : highlights.length > 0
            ? "local-fallback"
            : undefined,
        canRefresh: Boolean(record?.transcriptVersion),
        canRetry: stages.highlights !== "ready" && Boolean(record?.transcriptVersion)
      }
    },
    diagnostics: {
      transcriptSegmentCount,
      translationCoveragePercent,
      highlightCount,
      summaryProvider: record?.summary?.provider,
      summaryModel: record?.summary?.model,
      latestError: record?.errorMessage
    }
  };
}

function matchesQuery(text: string | undefined, normalizedQuery: string) {
  return Boolean(text && text.toLowerCase().includes(normalizedQuery));
}

export async function searchYoutubeAnalysis(input: {
  videoId: string;
  query: string;
}): Promise<YoutubeAnalysisSearchPayload> {
  const videoId = input.videoId.trim();
  const query = input.query.trim();
  if (!videoId) {
    throw new Error("Missing videoId");
  }

  if (!query) {
    return {
      videoId,
      query,
      results: []
    };
  }

  const normalizedQuery = query.toLowerCase();
  const snapshot = await getYoutubeAnalysisSnapshot(videoId);
  const results: YoutubeAnalysisSearchResult[] = [];

  if (matchesQuery(snapshot.summary?.text, normalizedQuery)) {
    results.push({
      kind: "summary",
      text: snapshot.summary!.text
    });
  }

  for (const segment of snapshot.sourceTranscript?.segments ?? []) {
    if (matchesQuery(segment.text, normalizedQuery)) {
      results.push({
        kind: "transcript",
        lang: snapshot.sourceTranscript?.lang,
        index: segment.index,
        text: segment.text,
        startMs: segment.startMs,
        endMs: segment.endMs
      });
    }
  }

  for (const translation of snapshot.translations) {
    for (const segment of translation.segments) {
      if (matchesQuery(segment.text, normalizedQuery)) {
        results.push({
          kind: "translation",
          lang: translation.targetLang,
          index: segment.index,
          text: segment.text,
          startMs: segment.startMs,
          endMs: segment.endMs
        });
      }
    }
  }

  for (const highlight of snapshot.highlights) {
    for (const item of highlight.items) {
      if (matchesQuery(item.title, normalizedQuery) || matchesQuery(item.quote, normalizedQuery)) {
        results.push({
          kind: "highlight",
          title: item.title,
          text: item.quote,
          startMs: item.startMs,
          endMs: item.endMs
        });
      }
    }
  }

  return {
    videoId,
    query,
    results
  };
}

export async function getYoutubeDetailSummary(input: { url: string }) {
  return getYoutubeSummary(input);
}

const translationService = createYoutubeTranslationService();
const highlightService = createYoutubeHighlightService();

export type YoutubeAnalysisRefreshStage =
  | "transcript"
  | "summary"
  | "translation"
  | "highlights"
  | "all";

function buildWatchUrl(videoId: string) {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

async function refreshYoutubeSummary(videoId: string) {
  await getYoutubeSummary({
    url: buildWatchUrl(videoId),
    force: true
  });
}

async function refreshYoutubeTranslation(videoId: string) {
  const record = await getYoutubeVideoRecord(videoId);
  if (!record?.sourceLang || !record.transcriptVersion) {
    throw new Error(`Missing source transcript metadata for ${videoId}`);
  }

  const transcript = await getStoredYoutubeTranscript(
    videoId,
    record.sourceLang,
    record.transcriptVersion
  );
  if (!transcript) {
    throw new Error(`Missing transcript for ${videoId}:${record.sourceLang}:${record.transcriptVersion}`);
  }

  await translationService.translateSegments({
    videoId,
    sourceLang: record.sourceLang,
    targetLang: "zh-CN",
    transcriptVersion: record.transcriptVersion,
    segmentIndexes: transcript.segments.map((segment) => segment.index),
    force: true
  });
}

async function refreshYoutubeHighlights(videoId: string) {
  await highlightService.generateHighlights({
    videoId,
    force: true
  });
}

export async function refreshYoutubeAnalysis(input: {
  videoId: string;
  stage: YoutubeAnalysisRefreshStage;
}) {
  const videoId = input.videoId.trim();
  if (!videoId) {
    throw new Error("Missing videoId");
  }

  if (input.stage === "transcript" || input.stage === "all") {
    await ingestYoutubeUrl(buildWatchUrl(videoId));
  }

  if (input.stage === "summary" || input.stage === "all") {
    await refreshYoutubeSummary(videoId);
  }

  if (input.stage === "translation" || input.stage === "all") {
    await refreshYoutubeTranslation(videoId);
  }

  if (input.stage === "highlights" || input.stage === "all") {
    await refreshYoutubeHighlights(videoId);
  }

  return getYoutubeAnalysisSnapshot(videoId);
}

export async function translateYoutubeSegments(input: {
  videoId: string;
  sourceLang: string;
  targetLang: string;
  transcriptVersion: string;
  segmentIndexes: number[];
  force?: boolean;
}) {
  return translationService.translateSegments(input);
}

export type { YoutubeTranscriptRecord };

export async function generateYoutubeHighlights(input: { videoId: string; force?: boolean; keywords?: string }) {
  return highlightService.generateHighlights(input);
}
