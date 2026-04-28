import { requestProviderStructuredJson } from "../llm/provider";
import type { YoutubeHighlightItem, YoutubeTranscriptRecord, YoutubeTranslationSegment } from "./types";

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
};

type YoutubeStructuredBackendConfig = {
  baseUrl?: string;
  model?: string;
};

type YoutubeInferenceRuntimeOptions = {
  fetchImpl?: FetchLike;
  requestProviderStructuredJsonImpl?: typeof requestProviderStructuredJson;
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
    "Use natural Chinese when targetLang is zh-CN."
  ].join(" ");
}

function buildHighlightsPrompt(input: YoutubeInferenceHighlightsInput) {
  return [
    "Find the most useful highlight moments from the transcript.",
    `Return JSON only with shape {"items":[{"title":string,"quote":string,"startMs":number,"endMs":number,"confidence":number}]}.`,
    `Return at most ${input.maxHighlights} items.`,
    "Keep quote grounded in the transcript text and confidence between 0 and 1."
  ].join(" ");
}

function normalizeTranslationSegments(
  input: YoutubeInferenceTranslateInput,
  data: { segments?: YoutubeTranslationSegment[] } | null
) {
  if (!data?.segments || data.segments.length === 0) {
    return null;
  }

  const requestedIndexes = new Set(input.segments.map((segment) => segment.index));
  const normalized = data.segments
    .filter(
      (segment) =>
        typeof segment.index === "number" &&
        requestedIndexes.has(segment.index) &&
        typeof segment.text === "string" &&
        segment.text.trim().length > 0
    )
    .map((segment) => ({
      index: segment.index,
      text: segment.text.trim()
    }));

  return normalized.length > 0 ? normalized : null;
}

function normalizeHighlightItems(
  input: YoutubeInferenceHighlightsInput,
  data: { items?: Array<Partial<YoutubeHighlightItem>> } | null
) {
  if (!data?.items || data.items.length === 0) {
    return null;
  }

  const normalized = data.items
    .slice(0, input.maxHighlights)
    .map((item, index) => {
      const startMs = typeof item.startMs === "number" ? item.startMs : 0;
      const endMs =
        typeof item.endMs === "number" && item.endMs >= startMs ? item.endMs : startMs + 1_000;
      const quote = typeof item.quote === "string" ? item.quote.trim() : "";
      const title = typeof item.title === "string" ? item.title.trim() : "";

      if (!quote || !title) {
        return null;
      }

      return {
        id: item.id?.trim() || `inference-highlight-${index + 1}`,
        title,
        quote,
        startMs,
        endMs,
        confidence:
          typeof item.confidence === "number"
            ? Math.max(0, Math.min(1, Number(item.confidence.toFixed(2))))
            : undefined
      };
    })
    .filter((item): item is YoutubeHighlightItem => Boolean(item));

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
    }
  };
}
