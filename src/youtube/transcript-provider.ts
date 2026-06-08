import type { YoutubeCaptionTrack } from "./types";
import type { YoutubeCaptionTrackListClient } from "./captions";
import type { YoutubeTranscriptFragmentLike } from "./transcript-normalizer";

const SUPADATA_TRANSCRIPT_API_URL = "https://api.supadata.ai/v1/transcript";

type FetchLike = typeof fetch;

type SupadataTranscriptSegment = {
  text?: string;
  content?: string;
  offset?: number;
  start?: number;
  duration?: number;
};

type SupadataTranscriptPayload = {
  content?: SupadataTranscriptSegment[];
  transcript?: SupadataTranscriptSegment[];
  lang?: string;
  availableLangs?: string[];
  error?: string;
};

type LoadedSupadataTranscript = {
  segments: YoutubeTranscriptFragmentLike[];
  language?: string;
  availableLanguages: string[];
};

export const SUPADATA_PROVIDER_NAME = "supadata" as const;

function getSupadataApiKey() {
  return process.env.SUPADATA_API_KEY ?? process.env.SKILLHARBOR_SUPADATA_API_KEY ?? "";
}

export function isSupadataConfigured() {
  return getSupadataApiKey().trim().length > 0;
}

function buildSupadataCacheKey(videoId: string, lang?: string) {
  return `${videoId}:${lang?.trim().toLowerCase() || "auto"}`;
}

function dedupeLanguages(values: Array<string | undefined>) {
  const unique = new Set<string>();

  for (const value of values) {
    const normalized = value?.trim();
    if (normalized) {
      unique.add(normalized);
    }
  }

  return Array.from(unique);
}

function resolveSupadataRawSegments(payload: SupadataTranscriptPayload) {
  if (Array.isArray(payload.content)) {
    return payload.content;
  }

  if (Array.isArray(payload.transcript)) {
    return payload.transcript;
  }

  return [];
}

function detectSupadataTimestampsInMilliseconds(segments: SupadataTranscriptSegment[]) {
  const sample = segments.slice(0, 5);
  let totalStart = 0;
  let startCount = 0;
  let totalDuration = 0;
  let durationCount = 0;

  for (const segment of sample) {
    const startValue =
      typeof segment.offset === "number"
        ? segment.offset
        : typeof segment.start === "number"
          ? segment.start
          : undefined;

    if (typeof startValue === "number" && startValue > 0) {
      totalStart += startValue;
      startCount += 1;
    }

    if (typeof segment.duration === "number" && segment.duration > 0) {
      totalDuration += segment.duration;
      durationCount += 1;
    }
  }

  const averageStart = startCount > 0 ? totalStart / startCount : 0;
  const averageDuration = durationCount > 0 ? totalDuration / durationCount : 0;

  return averageStart > 500 || averageDuration > 120;
}

function normalizeSupadataSegments(
  segments: SupadataTranscriptSegment[],
  defaultLang?: string
): YoutubeTranscriptFragmentLike[] {
  const timestampsInMilliseconds = detectSupadataTimestampsInMilliseconds(segments);
  const normalizedSegments: YoutubeTranscriptFragmentLike[] = [];

  for (const segment of segments) {
    const text = (segment.text ?? segment.content ?? "").replace(/\s+/g, " ").trim();
    if (!text) {
      continue;
    }

    const startValue =
      typeof segment.offset === "number"
        ? segment.offset
        : typeof segment.start === "number"
          ? segment.start
          : 0;
    const durationValue = typeof segment.duration === "number" ? segment.duration : 0;

    if (timestampsInMilliseconds) {
      normalizedSegments.push({
        text,
        startMs: startValue,
        durationMs: durationValue,
        lang: defaultLang,
        trackKind: "manual"
      });
      continue;
    }

    normalizedSegments.push({
      text,
      startSeconds: startValue,
      durationSeconds: durationValue,
      lang: defaultLang,
      trackKind: "manual"
    });
  }

  return normalizedSegments;
}

async function parseSupadataResponse(response: Response) {
  const responseText = await response.text();
  let payload: SupadataTranscriptPayload | null = null;

  if (responseText.trim()) {
    try {
      payload = JSON.parse(responseText) as SupadataTranscriptPayload;
    } catch {
      payload = null;
    }
  }

  return {
    payload,
    errorMessage:
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error.trim()
        : `Supadata transcript request failed with ${response.status}`
  };
}

export function createSupadataTranscriptClient(options?: {
  fetchImpl?: FetchLike;
}): YoutubeCaptionTrackListClient & { isConfigured(): boolean } {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const transcriptCache = new Map<string, Promise<LoadedSupadataTranscript>>();

  async function loadTranscript(videoId: string, lang?: string): Promise<LoadedSupadataTranscript> {
    const cacheKey = buildSupadataCacheKey(videoId, lang);
    const cached = transcriptCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const task = (async () => {
      const apiKey = getSupadataApiKey().trim();
      if (!apiKey) {
        throw new Error("Supadata API key is not configured");
      }

      const requestUrl = new URL(SUPADATA_TRANSCRIPT_API_URL);
      requestUrl.searchParams.set("url", `https://www.youtube.com/watch?v=${videoId}`);
      if (lang?.trim()) {
        requestUrl.searchParams.set("lang", lang.trim());
      }

      const response = await fetchImpl(requestUrl.toString(), {
        method: "GET",
        headers: {
          "x-api-key": apiKey,
          "content-type": "application/json"
        }
      });

      const { payload, errorMessage } = await parseSupadataResponse(response);
      if (!response.ok || response.status === 206) {
        throw new Error(errorMessage);
      }

      const rawSegments = payload ? resolveSupadataRawSegments(payload) : [];
      if (rawSegments.length === 0) {
        throw new Error("Supadata transcript response did not contain usable segments");
      }

      const language = payload?.lang?.trim() || lang?.trim();
      return {
        segments: normalizeSupadataSegments(rawSegments, language),
        language,
        availableLanguages: dedupeLanguages([language, ...(payload?.availableLangs ?? [])])
      };
    })();

    transcriptCache.set(cacheKey, task);
    return task;
  }

  return {
    isConfigured() {
      return isSupadataConfigured();
    },
    async listTracks(videoId: string) {
      const transcript = await loadTranscript(videoId);
      return dedupeLanguages([transcript.language, ...transcript.availableLanguages]).map((lang) => ({
        lang,
        kind: "manual" as const,
        source: "youtube" as const
      }));
    },
    async getTrackSegments(videoId: string, track: YoutubeCaptionTrack) {
      try {
        const autoTranscript = await loadTranscript(videoId);
        const transcript =
          autoTranscript.language?.trim().toLowerCase() === track.lang.trim().toLowerCase()
            ? autoTranscript
            : await loadTranscript(videoId, track.lang);
        return transcript.segments.map((segment) => ({
          ...segment,
          lang: track.lang,
          trackKind: track.kind
        }));
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (message === "Supadata transcript response did not contain usable segments") {
          return [];
        }

        throw error;
      }
    }
  };
}
