import { requestProviderStructuredJson } from "../llm/provider";
import type { MemoryDatabase } from "../db/client";
import type { YoutubeHighlightItem, YoutubeTranscriptRecord, YoutubeTranslationSegment } from "./types";
import { fetchYoutubeStoryboardFrames, uniqueSheetUrls } from "./storyboard";

type FetchLike = typeof fetch;

export type YoutubeInferenceBackend = "vllm" | "ollama" | "openai";

export type YoutubeInferenceSummaryInput = {
  url: string;
  title?: string;
  description?: string;
  transcript?: YoutubeTranscriptRecord | null;
};

export type YoutubeInferenceTranslateInput = {
  videoId: string;
  sourceLang: string;
  targetLang: string;
  transcriptVersion: string;
  segments: Array<{
    index: number;
    text: string;
  }>;
};

export type YoutubeInferenceHighlightsInput = {
  videoId: string;
  sourceLang: string;
  transcriptVersion: string;
  segments: YoutubeTranscriptRecord["segments"];
  maxHighlights: number;
  keywords?: string;
  highlightDefinition?: string;
};

export type YoutubeInferenceHighlightsFromMetadataInput = {
  videoId: string;
  title: string;
  channelTitle?: string;
  description?: string;
  durationSec?: number;
  maxHighlights: number;
  keywords?: string;
};

export type YoutubeInferenceRuntime = {
  summarize(
    input: YoutubeInferenceSummaryInput
  ): Promise<{ text: string; backend: YoutubeInferenceBackend; model: string } | null>;
  translate(
    input: YoutubeInferenceTranslateInput
  ): Promise<{ segments: YoutubeTranslationSegment[]; backend: YoutubeInferenceBackend; model: string } | null>;
  generateHighlights(
    input: YoutubeInferenceHighlightsInput
  ): Promise<{ items: YoutubeHighlightItem[]; backend: YoutubeInferenceBackend; model: string } | null>;
  generateHighlightsFromMetadata(
    input: YoutubeInferenceHighlightsFromMetadataInput
  ): Promise<{ items: YoutubeHighlightItem[]; backend: YoutubeInferenceBackend; model: string } | null>;
};

type YoutubeStructuredBackendConfig = {
  baseUrl?: string;
  model?: string;
};

type YoutubeInferenceRuntimeOptions = {
  fetchImpl?: FetchLike;
  requestProviderStructuredJsonImpl?: typeof requestProviderStructuredJson;
  db?: MemoryDatabase;
  vllm?: YoutubeStructuredBackendConfig;
  ollama?: YoutubeStructuredBackendConfig;
};

type YoutubeBackendResult<T> = {
  data: T;
  backend: YoutubeInferenceBackend;
  model: string;
};

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function getConfiguredBaseUrl(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimTrailingSlash(trimmed) : undefined;
}

function getTranscriptExcerpt(transcript: YoutubeTranscriptRecord | null | undefined, maxSegments = 12) {
  if (!transcript) {
    return [];
  }

  return transcript.segments.slice(0, maxSegments).map((segment) => ({
    index: segment.index,
    startMs: segment.startMs,
    endMs: segment.endMs,
    text: segment.text
  }));
}

function parseJsonString<T>(raw: string | undefined) {
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function isHealthy(fetchImpl: FetchLike, url: string) {
  try {
    const response = await fetchImpl(url, { method: "GET" });
    return response.ok;
  } catch {
    return false;
  }
}

async function requestOpenAiCompatibleJson<T>(params: {
  fetchImpl: FetchLike;
  baseUrl: string;
  model: string;
  systemPrompt: string;
  input: unknown;
}) {
  const response = await params.fetchImpl(`${params.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: params.model,
      temperature: 0.2,
      response_format: {
        type: "json_object"
      },
      messages: [
        {
          role: "system",
          content: params.systemPrompt
        },
        {
          role: "user",
          content: JSON.stringify(params.input)
        }
      ]
    })
  });

  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as {
    choices?: Array<{
      message?: {
        content?: string;
      };
    }>;
  };

  return parseJsonString<T>(payload.choices?.[0]?.message?.content);
}

async function requestOllamaJson<T>(params: {
  fetchImpl: FetchLike;
  baseUrl: string;
  model: string;
  systemPrompt: string;
  input: unknown;
}) {
  const response = await params.fetchImpl(`${params.baseUrl}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: params.model,
      stream: false,
      format: "json",
      messages: [
        {
          role: "system",
          content: params.systemPrompt
        },
        {
          role: "user",
          content: JSON.stringify(params.input)
        }
      ]
    })
  });

  if (!response.ok) {
    return null;
  }

  const payload = (await response.json()) as {
    message?: {
      content?: string;
    };
  };

  return parseJsonString<T>(payload.message?.content);
}

function buildSummaryPrompt() {
  return [
    "You are summarizing a YouTube video for a Chinese product UI.",
    "Return JSON only with shape {\"summary\": string}.",
    "Write compact Chinese, grounded in title/description/transcript.",
    "Do not mention that you are an AI model."
  ].join(" ");
}

function buildTranslationPrompt(input: YoutubeInferenceTranslateInput) {
  return [
    `Translate YouTube transcript lines from ${input.sourceLang} to ${input.targetLang}.`,
    "Return JSON only with shape {\"segments\":[{\"index\":number,\"text\":string}]}.",
    "Preserve indexes exactly and keep one output line per input line.",
    "Use natural Chinese when targetLang is zh-CN.",
    "Do not wrap the JSON in markdown code fences."
  ].join(" ");
}

function buildSingleTranslationPrompt(input: YoutubeInferenceTranslateInput) {
  return [
    `Translate one YouTube transcript line from ${input.sourceLang} to ${input.targetLang}.`,
    "Return JSON only with shape {\"index\":number,\"text\":string}.",
    "Preserve the index exactly.",
    "Return only one translated line.",
    "Do not wrap the JSON in markdown code fences."
  ].join(" ");
}

function buildHighlightsPrompt(input: YoutubeInferenceHighlightsInput) {
  const kw = input.keywords?.trim();
  const def = input.highlightDefinition?.trim();

  if (kw) {
    return [
      def ? `Context: ${def}` : "",
      `Find transcript moments specifically about "${kw}". Only include segments that directly relate to this topic.`,
      `Return JSON only with shape {"items":[{"title":string,"quote":string,"startMs":number,"endMs":number,"confidence":number}]}.`,
      `Return at most ${input.maxHighlights} items. Omit any moment that is not clearly about: ${kw}.`,
      "Each item MUST cover a different part of the video — no two items may have overlapping startMs/endMs ranges.",
      "Quote must be grounded in the transcript. Confidence between 0 and 1.",
      "Write title and quote in Chinese (Simplified)."
    ].filter(Boolean).join(" ");
  }

  return [
    def ? `Context: ${def}` : "",
    "Find the most useful highlight moments from the transcript.",
    `Return JSON only with shape {"items":[{"title":string,"quote":string,"startMs":number,"endMs":number,"confidence":number}]}.`,
    `Return at most ${input.maxHighlights} items.`,
    "Each item MUST cover a different part of the video — no two items may have overlapping startMs/endMs ranges.",
    "Spread highlights across the full video timeline, not clustered in one section.",
    "Keep quote grounded in the transcript text and confidence between 0 and 1.",
    "Write title and quote in Chinese (Simplified)."
  ].filter(Boolean).join(" ");
}

function buildHighlightsFromMetadataPrompt(input: YoutubeInferenceHighlightsFromMetadataInput) {
  const dur = input.durationSec ?? 600;
  const kw = input.keywords?.trim();

  if (kw) {
    return [
      `You are finding highlight moments specifically about "${kw}" in a YouTube video.`,
      "The attached images are storyboard sprite sheets — each image is a grid of video frames in chronological order (left→right, top→bottom), evenly sampled across the video timeline.",
      `Scan every frame and select ONLY moments that clearly show content related to: ${kw}.`,
      "Skip frames that do not visually relate to this topic.",
      `Video duration: ${dur} seconds (${dur * 1000} ms).`,
      "Estimate startMs and endMs based on the frame's position in the storyboard grid.",
      `Return JSON only with shape {"items":[{"title":string,"quote":string,"startMs":number,"endMs":number,"confidence":number}]}.`,
      `Return at most ${input.maxHighlights} items that match the topic: ${kw}.`,
      "Set confidence between 0.4-0.8.",
      "Write title and quote in Chinese (Simplified), incorporating the keyword theme.",
      "Do not wrap JSON in markdown fences."
    ].join(" ");
  }

  return [
    "You are identifying highlight moments in a YouTube video.",
    "The attached images are storyboard sprite sheets — each image is a grid of video frames in chronological order (left→right, top→bottom), evenly sampled across the video timeline.",
    "Analyze the visual content across all frames to find the most interesting, action-packed, or informative moments.",
    `Video duration: ${dur} seconds (${dur * 1000} ms).`,
    "Estimate startMs and endMs for each highlight based on where in the storyboard grid the moment appears.",
    `Return JSON only with shape {"items":[{"title":string,"quote":string,"startMs":number,"endMs":number,"confidence":number}]}.`,
    `Return at most ${input.maxHighlights} items, ordered by interest level.`,
    "Set confidence between 0.4-0.75 since timestamps are estimated from visual analysis.",
    "Write title and quote in Chinese (Simplified).",
    "Do not wrap JSON in markdown fences."
  ].join(" ");
}

function parseTranslationSegmentIndex(value: unknown) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }

  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }

  return null;
}

function getTranslationSegmentCandidates(data: unknown) {
  if (Array.isArray(data)) {
    return data;
  }

  if (!data || typeof data !== "object") {
    return null;
  }

  const directSegments = (data as { segments?: unknown }).segments;
  if (Array.isArray(directSegments)) {
    return directSegments;
  }

  const nestedSegments = (data as { data?: { segments?: unknown } }).data?.segments;
  if (Array.isArray(nestedSegments)) {
    return nestedSegments;
  }

  return null;
}

function normalizeTranslationSegments(
  input: YoutubeInferenceTranslateInput,
  data: unknown
) {
  const candidates = getTranslationSegmentCandidates(data);
  if (!candidates || candidates.length === 0) {
    return null;
  }

  const requestedIndexes = new Set(input.segments.map((segment) => segment.index));
  const normalized = candidates
    .filter(
      (segment) =>
        requestedIndexes.has(parseTranslationSegmentIndex((segment as { index?: unknown }).index) ?? -1) &&
        typeof (segment as { text?: unknown }).text === "string" &&
        segment.text.trim().length > 0
    )
    .map((segment) => ({
      index: parseTranslationSegmentIndex(segment.index) as number,
      text: segment.text.trim()
    }));

  return normalized.length > 0 ? normalized : null;
}

function normalizeSingleTranslationSegment(
  input: YoutubeInferenceTranslateInput,
  data: unknown
): YoutubeTranslationSegment | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return null;
  }

  const candidate =
    "segment" in data && data.segment && typeof data.segment === "object"
      ? (data.segment as { index?: unknown; text?: unknown; translation?: unknown })
      : (data as { index?: unknown; text?: unknown; translation?: unknown });
  const index = parseTranslationSegmentIndex(candidate.index);
  const textValue =
    typeof candidate.text === "string"
      ? candidate.text
      : typeof candidate.translation === "string"
        ? candidate.translation
        : null;

  if (index === null || !textValue?.trim()) {
    return null;
  }

  const requestedIndexes = new Set(input.segments.map((segment) => segment.index));
  if (!requestedIndexes.has(index)) {
    return null;
  }

  return {
    index,
    text: textValue.trim()
  };
}

const MIN_HIGHLIGHT_MS = 10_000;   // 10 seconds minimum
const DEFAULT_HIGHLIGHT_MS = 30_000; // 30 seconds default duration

function normalizeHighlightItems(
  input: YoutubeInferenceHighlightsInput,
  data: { items?: Array<Partial<YoutubeHighlightItem>> } | null
) {
  if (!data?.items || data.items.length === 0) {
    return null;
  }

  const rawItems = data.items.slice(0, input.maxHighlights);

  // Detect seconds vs milliseconds: if all timestamps < 7200, LLM returned seconds (< 2h in s)
  const maxTs = Math.max(
    0,
    ...rawItems.map((item) =>
      Math.max(
        typeof item.startMs === "number" ? item.startMs : 0,
        typeof item.endMs === "number" ? item.endMs : 0
      )
    )
  );
  const tsScale = maxTs > 0 && maxTs < 7200 ? 1000 : 1;

  const normalized = rawItems
    .map((item, index) => {
      let startMs = (typeof item.startMs === "number" ? item.startMs : 0) * tsScale;
      let endMs = (typeof item.endMs === "number" ? item.endMs : 0) * tsScale;

      // Fix reversed timestamps
      if (endMs < startMs) [startMs, endMs] = [endMs, startMs];

      // Enforce minimum highlight duration
      if (endMs - startMs < MIN_HIGHLIGHT_MS) {
        endMs = startMs + DEFAULT_HIGHLIGHT_MS;
      }

      const quote = typeof item.quote === "string" ? item.quote.trim() : "";
      const title = typeof item.title === "string" ? item.title.trim() : "";

      if (!title) return null;

      const normalizedItem: YoutubeHighlightItem = {
        id: item.id?.trim() || `inference-highlight-${index + 1}`,
        title,
        quote,
        startMs,
        endMs
      };

      if (typeof item.confidence === "number") {
        normalizedItem.confidence = Math.max(0, Math.min(1, Number(item.confidence.toFixed(2))));
      }

      return normalizedItem;
    })
    .filter((item): item is YoutubeHighlightItem => item !== null);

  return normalized.length > 0 ? normalized : null;
}

export function createYoutubeInferenceRuntime(
  options: YoutubeInferenceRuntimeOptions = {}
): YoutubeInferenceRuntime {
  const fetchImpl = options.fetchImpl ?? fetch;
  const requestProviderStructuredJsonImpl =
    options.requestProviderStructuredJsonImpl ?? requestProviderStructuredJson;
  const vllmBaseUrl =
    getConfiguredBaseUrl(options.vllm?.baseUrl) ??
    getConfiguredBaseUrl(process.env.SKILLHARBOR_YOUTUBE_VLLM_BASE_URL);
  const vllmModel =
    options.vllm?.model?.trim() ||
    process.env.SKILLHARBOR_YOUTUBE_VLLM_MODEL?.trim() ||
    "Qwen/Qwen2.5-7B-Instruct";
  const ollamaBaseUrl =
    getConfiguredBaseUrl(options.ollama?.baseUrl) ??
    getConfiguredBaseUrl(process.env.SKILLHARBOR_YOUTUBE_OLLAMA_BASE_URL);
  const ollamaModel =
    options.ollama?.model?.trim() ||
    process.env.SKILLHARBOR_YOUTUBE_OLLAMA_MODEL?.trim() ||
    "qwen2.5:7b-instruct";

  async function requestSummaryFromBackends(
    input: YoutubeInferenceSummaryInput
  ): Promise<YoutubeBackendResult<{ summary: string }> | null> {
    const payload = {
      url: input.url,
      title: input.title,
      description: input.description,
      transcript: getTranscriptExcerpt(input.transcript)
    };

    if (vllmBaseUrl && (await isHealthy(fetchImpl, `${vllmBaseUrl}/health`))) {
      const data = await requestOpenAiCompatibleJson<{ summary?: string }>({
        fetchImpl,
        baseUrl: vllmBaseUrl,
        model: vllmModel,
        systemPrompt: buildSummaryPrompt(),
        input: payload
      });
      if (typeof data?.summary === "string" && data.summary.trim()) {
        return {
          data: {
            summary: data.summary.trim()
          },
          backend: "vllm",
          model: vllmModel
        };
      }
    }

    if (ollamaBaseUrl && (await isHealthy(fetchImpl, `${ollamaBaseUrl}/api/tags`))) {
      const data = await requestOllamaJson<{ summary?: string }>({
        fetchImpl,
        baseUrl: ollamaBaseUrl,
        model: ollamaModel,
        systemPrompt: buildSummaryPrompt(),
        input: payload
      });
      if (typeof data?.summary === "string" && data.summary.trim()) {
        return {
          data: {
            summary: data.summary.trim()
          },
          backend: "ollama",
          model: ollamaModel
        };
      }
    }

    const providerResult = await requestProviderStructuredJsonImpl<{ summary?: string }>(payload, {
      db: options.db,
      systemPrompt: buildSummaryPrompt(),
      usageSource: "llm.youtube_summary"
    });
    if (providerResult.ok && typeof providerResult.data?.summary === "string" && providerResult.data.summary.trim()) {
      return {
        data: {
          summary: providerResult.data.summary.trim()
        },
        backend: "openai",
        model: providerResult.model ?? "provider"
      };
    }

    return null;
  }

  async function requestTranslationFromBackends(
    input: YoutubeInferenceTranslateInput
  ): Promise<YoutubeBackendResult<{ segments: YoutubeTranslationSegment[] }> | null> {
    if (input.segments.length === 0) {
      return null;
    }

    const payload = {
      videoId: input.videoId,
      sourceLang: input.sourceLang,
      targetLang: input.targetLang,
      transcriptVersion: input.transcriptVersion,
      segments: input.segments
    };

    if (vllmBaseUrl && (await isHealthy(fetchImpl, `${vllmBaseUrl}/health`))) {
      const data = await requestOpenAiCompatibleJson<{ segments?: YoutubeTranslationSegment[] }>({
        fetchImpl,
        baseUrl: vllmBaseUrl,
        model: vllmModel,
        systemPrompt: buildTranslationPrompt(input),
        input: payload
      });
      const normalized = normalizeTranslationSegments(input, data);
      if (normalized) {
        return {
          data: {
            segments: normalized
          },
          backend: "vllm",
          model: vllmModel
        };
      }
    }

    if (ollamaBaseUrl && (await isHealthy(fetchImpl, `${ollamaBaseUrl}/api/tags`))) {
      const data = await requestOllamaJson<{ segments?: YoutubeTranslationSegment[] }>({
        fetchImpl,
        baseUrl: ollamaBaseUrl,
        model: ollamaModel,
        systemPrompt: buildTranslationPrompt(input),
        input: payload
      });
      const normalized = normalizeTranslationSegments(input, data);
      if (normalized) {
        return {
          data: {
            segments: normalized
          },
          backend: "ollama",
          model: ollamaModel
        };
      }
    }

    const providerResult = await requestProviderStructuredJsonImpl<{ segments?: YoutubeTranslationSegment[] }>(
      payload,
      {
        db: options.db,
        systemPrompt: buildTranslationPrompt(input),
        usageSource: "llm.youtube_translation"
      }
    );
    const normalized = providerResult.ok
      ? normalizeTranslationSegments(input, providerResult.data ?? null)
      : null;
    if (normalized) {
      return {
        data: {
          segments: normalized
        },
        backend: "openai",
        model: providerResult.model ?? "provider"
      };
    }

    if (providerResult.ok) {
      const translatedSegments = (
        await Promise.all(
          input.segments.map(async (segment) => {
            const singleResult = await requestProviderStructuredJsonImpl<{
              index?: number | string;
              text?: string;
              translation?: string;
              segment?: {
                index?: number | string;
                text?: string;
                translation?: string;
              };
            }>(
              {
                videoId: input.videoId,
                sourceLang: input.sourceLang,
                targetLang: input.targetLang,
                transcriptVersion: input.transcriptVersion,
                segment
              },
              {
                db: options.db,
                systemPrompt: buildSingleTranslationPrompt(input),
                usageSource: "llm.youtube_translation"
              }
            );

            return singleResult.ok
              ? normalizeSingleTranslationSegment(
                  {
                    ...input,
                    segments: [segment]
                  },
                  singleResult.data ?? null
                )
              : null;
          })
        )
      ).filter((segment): segment is YoutubeTranslationSegment => segment !== null);

      if (translatedSegments.length > 0) {
        return {
          data: {
            segments: translatedSegments
          },
          backend: "openai",
          model: providerResult.model ?? "provider"
        };
      }
    }

    return null;
  }

  async function requestHighlightsFromBackends(
    input: YoutubeInferenceHighlightsInput
  ): Promise<YoutubeBackendResult<{ items: YoutubeHighlightItem[] }> | null> {
    if (input.segments.length === 0) {
      return null;
    }

    const payload = {
      videoId: input.videoId,
      sourceLang: input.sourceLang,
      transcriptVersion: input.transcriptVersion,
      maxHighlights: input.maxHighlights,
      transcript: input.segments.map((segment) => ({
        index: segment.index,
        startMs: segment.startMs,
        endMs: segment.endMs,
        text: segment.text
      }))
    };

    if (vllmBaseUrl && (await isHealthy(fetchImpl, `${vllmBaseUrl}/health`))) {
      const data = await requestOpenAiCompatibleJson<{ items?: Array<Partial<YoutubeHighlightItem>> }>({
        fetchImpl,
        baseUrl: vllmBaseUrl,
        model: vllmModel,
        systemPrompt: buildHighlightsPrompt(input),
        input: payload
      });
      const normalized = normalizeHighlightItems(input, data);
      if (normalized) {
        return {
          data: {
            items: normalized
          },
          backend: "vllm",
          model: vllmModel
        };
      }
    }

    if (ollamaBaseUrl && (await isHealthy(fetchImpl, `${ollamaBaseUrl}/api/tags`))) {
      const data = await requestOllamaJson<{ items?: Array<Partial<YoutubeHighlightItem>> }>({
        fetchImpl,
        baseUrl: ollamaBaseUrl,
        model: ollamaModel,
        systemPrompt: buildHighlightsPrompt(input),
        input: payload
      });
      const normalized = normalizeHighlightItems(input, data);
      if (normalized) {
        return {
          data: {
            items: normalized
          },
          backend: "ollama",
          model: ollamaModel
        };
      }
    }

    const providerResult = await requestProviderStructuredJsonImpl<{
      items?: Array<Partial<YoutubeHighlightItem>>;
    }>(payload, {
      db: options.db,
      systemPrompt: buildHighlightsPrompt(input),
      usageSource: "llm.youtube_highlights"
    });
    const normalized = providerResult.ok
      ? normalizeHighlightItems(input, providerResult.data ?? null)
      : null;
    if (normalized) {
      return {
        data: {
          items: normalized
        },
        backend: "openai",
        model: providerResult.model ?? "provider"
      };
    }

    return null;
  }

  return {
    async summarize(input) {
      const result = await requestSummaryFromBackends(input);
      if (!result) {
        return null;
      }

      return {
        text: result.data.summary,
        backend: result.backend,
        model: result.model
      };
    },
    async translate(input) {
      const result = await requestTranslationFromBackends(input);
      if (!result) {
        return null;
      }

      return {
        segments: result.data.segments,
        backend: result.backend,
        model: result.model
      };
    },
    async generateHighlights(input) {
      const result = await requestHighlightsFromBackends(input);
      if (!result) {
        return null;
      }

      return {
        items: result.data.items,
        backend: result.backend,
        model: result.model
      };
    },

    async generateHighlightsFromMetadata(input) {
      // Fetch YouTube storyboard sprite sheets (100+ frames, no video download needed).
      // Each sheet URL is a grid image the vision LLM can interpret.
      const frames = await fetchYoutubeStoryboardFrames(input.videoId, {
        fetchImpl,
        maxFrames: 60
      }).catch(() => []);

      const sheets = uniqueSheetUrls(frames);
      // Cap at 8 sprite sheets to stay within LLM image limits; prefer even coverage.
      const step = Math.max(1, Math.ceil(sheets.length / 8));
      const imageUrls = sheets.length > 0
        ? sheets.filter((_, i) => i % step === 0).slice(0, 8)
        : [
            `https://img.youtube.com/vi/${input.videoId}/maxresdefault.jpg`,
            `https://img.youtube.com/vi/${input.videoId}/1.jpg`,
            `https://img.youtube.com/vi/${input.videoId}/2.jpg`,
            `https://img.youtube.com/vi/${input.videoId}/3.jpg`
          ];

      const durationMs = (input.durationSec ?? 0) * 1000;
      const frameIntervalSec = frames.length > 1 && input.durationSec
        ? Math.round(input.durationSec / frames.length)
        : null;

      const payload = {
        videoId: input.videoId,
        title: input.title,
        channelTitle: input.channelTitle ?? "",
        description: (input.description ?? "").slice(0, 800),
        durationSec: input.durationSec ?? 0,
        durationMs,
        storyboardFrameCount: frames.length,
        frameIntervalSec,
        maxHighlights: input.maxHighlights
      };

      console.log(`[高光生成] 无字幕模式 — 故事板帧数=${frames.length} 发送图片=${imageUrls.length} (videoId=${input.videoId})`);

      const providerResult = await requestProviderStructuredJsonImpl<{
        items?: Array<Partial<YoutubeHighlightItem>>;
      }>(payload, {
        db: options.db,
        systemPrompt: buildHighlightsFromMetadataPrompt(input),
        usageSource: "llm.youtube_highlights_metadata",
        imageUrls
      });

      const normalized = providerResult.ok
        ? normalizeHighlightItems(
            {
              videoId: input.videoId,
              sourceLang: "und",
              transcriptVersion: "metadata",
              segments: [],
              maxHighlights: input.maxHighlights
            },
            providerResult.data ?? null
          )
        : null;

      if (!normalized) return null;

      return {
        items: normalized,
        backend: "openai",
        model: providerResult.model ?? "provider"
      };
    }
  };
}
