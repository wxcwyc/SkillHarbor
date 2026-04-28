import { describe, expect, test, vi } from "vitest";

import { createYoutubeInferenceRuntime } from "../../src/youtube/inference";
import type { YoutubeTranscriptRecord } from "../../src/youtube/types";

const transcript: YoutubeTranscriptRecord = {
  id: "youtube:demo123:en:v1-demo",
  videoId: "demo123",
  lang: "en",
  version: "v1-demo",
  source: "youtube-manual",
  segments: [
    { index: 0, text: "Intro", startMs: 0, durationMs: 1_000, endMs: 1_000 },
    { index: 1, text: "Problem", startMs: 1_000, durationMs: 1_000, endMs: 2_000 }
  ],
  segmentCount: 2,
  createdAt: "2026-04-23T00:00:00.000Z",
  updatedAt: "2026-04-23T00:00:00.000Z"
};

describe("youtube inference runtime", () => {
  test("prefers vLLM when configured and healthy", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/health")) {
        return { ok: true, json: async () => ({}) } as Response;
      }

      return {
        ok: true,
        json: async () => ({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: "vLLM 摘要"
                })
              }
            }
          ]
        })
      } as Response;
    });
    const requestProviderStructuredJsonImpl = vi.fn(async () => ({
      ok: true,
      connectionState: "connected" as const,
      data: {
        summary: "OpenAI 摘要"
      },
      model: "gpt-5.4"
    }));
    const runtime = createYoutubeInferenceRuntime({
      fetchImpl: fetchMock,
      requestProviderStructuredJsonImpl,
      vllm: {
        baseUrl: "http://vllm.local",
        model: "qwen2.5"
      }
    });

    const result = await runtime.summarize({
      url: "https://www.youtube.com/watch?v=demo123",
      title: "demo",
      transcript
    });

    expect(result).toEqual({
      text: "vLLM 摘要",
      backend: "vllm",
      model: "qwen2.5"
    });
    expect(requestProviderStructuredJsonImpl).not.toHaveBeenCalled();
  });

  test("falls back to Ollama when vLLM is unhealthy", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "http://vllm.local/health") {
        return { ok: false, json: async () => ({}) } as Response;
      }

      if (url === "http://ollama.local/api/tags") {
        return { ok: true, json: async () => ({ models: [] }) } as Response;
      }

      return {
        ok: true,
        json: async () => ({
          message: {
            content: JSON.stringify({
              segments: [{ index: 0, text: "Ollama 翻译" }]
            })
          }
        })
      } as Response;
    });
    const requestProviderStructuredJsonImpl = vi.fn(async () => ({
      ok: true,
      connectionState: "connected" as const,
      data: {
        segments: [{ index: 0, text: "OpenAI 翻译" }]
      },
      model: "gpt-5.4"
    }));
    const runtime = createYoutubeInferenceRuntime({
      fetchImpl: fetchMock,
      requestProviderStructuredJsonImpl,
      vllm: {
        baseUrl: "http://vllm.local",
        model: "qwen2.5"
      },
      ollama: {
        baseUrl: "http://ollama.local",
        model: "qwen2.5:7b"
      }
    });

    const result = await runtime.translate({
      videoId: "demo123",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segments: [{ index: 0, text: "Intro" }]
    });

    expect(result).toEqual({
      segments: [{ index: 0, text: "Ollama 翻译" }],
      backend: "ollama",
      model: "qwen2.5:7b"
    });
    expect(requestProviderStructuredJsonImpl).not.toHaveBeenCalled();
  });

  test("falls back to OpenAI auth/provider when local runtimes are unavailable", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/health") || url.endsWith("/api/tags")) {
        return { ok: false, json: async () => ({}) } as Response;
      }

      throw new Error(`unexpected fetch ${url}`);
    });
    const requestProviderStructuredJsonImpl = vi.fn(async () => ({
      ok: true,
      connectionState: "connected" as const,
      data: {
        items: [
          {
            title: "OpenAI 高光",
            quote: "Problem",
            startMs: 1_000,
            endMs: 2_000,
            confidence: 0.9
          }
        ]
      },
      model: "gpt-5.4"
    }));
    const runtime = createYoutubeInferenceRuntime({
      fetchImpl: fetchMock,
      requestProviderStructuredJsonImpl,
      vllm: {
        baseUrl: "http://vllm.local",
        model: "qwen2.5"
      },
      ollama: {
        baseUrl: "http://ollama.local",
        model: "qwen2.5:7b"
      }
    });

    const result = await runtime.generateHighlights({
      videoId: "demo123",
      sourceLang: "en",
      transcriptVersion: "v1-demo",
      segments: transcript.segments,
      maxHighlights: 3
    });

    expect(result).toEqual({
      items: [
        {
          id: "inference-highlight-1",
          title: "OpenAI 高光",
          quote: "Problem",
          startMs: 1_000,
          endMs: 2_000,
          confidence: 0.9
        }
      ],
      backend: "openai",
      model: "gpt-5.4"
    });
  });

  test("returns null when no backend can satisfy the request", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/health") || url.endsWith("/api/tags")) {
        return { ok: false, json: async () => ({}) } as Response;
      }

      throw new Error(`unexpected fetch ${url}`);
    });
    const requestProviderStructuredJsonImpl = vi.fn(async () => ({
      ok: false,
      connectionState: "missing" as const,
      error: "No LLM connection is available"
    }));
    const runtime = createYoutubeInferenceRuntime({
      fetchImpl: fetchMock,
      requestProviderStructuredJsonImpl,
      vllm: {
        baseUrl: "http://vllm.local"
      },
      ollama: {
        baseUrl: "http://ollama.local"
      }
    });

    const result = await runtime.summarize({
      url: "https://www.youtube.com/watch?v=demo123",
      title: "demo"
    });

    expect(result).toBeNull();
  });
});
