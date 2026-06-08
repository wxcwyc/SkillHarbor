import { afterEach, describe, expect, test, vi } from "vitest";

import { createMemoryDatabase } from "../../src/db/client";
import { makeStoredConnection } from "../../src/llm/auth/store";
import { buildYoutubeAdminAiStatus, probeYoutubeAdminAiCapability } from "../../src/youtube/admin-ai-status";

const originalEnv = {
  vllmBaseUrl: process.env.SKILLHARBOR_YOUTUBE_VLLM_BASE_URL,
  vllmModel: process.env.SKILLHARBOR_YOUTUBE_VLLM_MODEL,
  ollamaBaseUrl: process.env.SKILLHARBOR_YOUTUBE_OLLAMA_BASE_URL,
  ollamaModel: process.env.SKILLHARBOR_YOUTUBE_OLLAMA_MODEL
};

afterEach(() => {
  process.env.SKILLHARBOR_YOUTUBE_VLLM_BASE_URL = originalEnv.vllmBaseUrl;
  process.env.SKILLHARBOR_YOUTUBE_VLLM_MODEL = originalEnv.vllmModel;
  process.env.SKILLHARBOR_YOUTUBE_OLLAMA_BASE_URL = originalEnv.ollamaBaseUrl;
  process.env.SKILLHARBOR_YOUTUBE_OLLAMA_MODEL = originalEnv.ollamaModel;
  vi.restoreAllMocks();
});

describe("youtube admin ai status", () => {
  test("reports no backend when nothing is configured", async () => {
    delete process.env.SKILLHARBOR_YOUTUBE_VLLM_BASE_URL;
    delete process.env.SKILLHARBOR_YOUTUBE_OLLAMA_BASE_URL;

    const status = await buildYoutubeAdminAiStatus({
      db: createMemoryDatabase(),
      fetchImpl: vi.fn()
    });

    expect(status.preferredBackend).toBeNull();
    expect(status.features.translation).toBe(false);
    expect(status.backends.openai.available).toBe(false);
    expect(status.summaryMessage).toContain("当前没有检测到优先 AI 后端");
  });

  test("uses project openai connection when local backends are unavailable", async () => {
    const db = createMemoryDatabase();
    db.upsertLlmConnection(
      makeStoredConnection({
        authType: "codex-oauth",
        accountLabel: "acct_123",
        state: "connected"
      })
    );

    const status = await buildYoutubeAdminAiStatus({
      db,
      fetchImpl: vi.fn()
    });

    expect(status.preferredBackend).toBe("openai");
    expect(status.backends.openai.available).toBe(true);
    expect(status.backends.openai.detail).toContain("Codex OAuth");
    expect(status.features.summary).toBe(true);
  });

  test("prefers vllm over ollama and openai when vllm is healthy", async () => {
    process.env.SKILLHARBOR_YOUTUBE_VLLM_BASE_URL = "http://127.0.0.1:8000";
    process.env.SKILLHARBOR_YOUTUBE_VLLM_MODEL = "qwen-test";
    process.env.SKILLHARBOR_YOUTUBE_OLLAMA_BASE_URL = "http://127.0.0.1:11434";

    const db = createMemoryDatabase();
    db.upsertLlmConnection(
      makeStoredConnection({
        authType: "api-key",
        accountLabel: "Primary Key",
        state: "connected"
      })
    );

    const fetchImpl = (vi.fn(async (url: string | URL) => ({
      ok: String(url).endsWith("/health")
    })) as unknown) as typeof fetch;

    const status = await buildYoutubeAdminAiStatus({
      db,
      fetchImpl
    });

    expect(status.backends.vllm.available).toBe(true);
    expect(status.backends.ollama.available).toBe(false);
    expect(status.preferredBackend).toBe("vllm");
  });

  test("probes summary, translation, and highlights independently", async () => {
    const result = await probeYoutubeAdminAiCapability({
      db: createMemoryDatabase(),
      fetchImpl: vi.fn(),
      runtime: {
        summarize: vi.fn(async () => ({
          text: "摘要",
          backend: "openai" as const,
          model: "gpt-5.4"
        })),
        translate: vi.fn(async () => null),
        generateHighlights: vi.fn(async () => ({
          items: [
            {
              id: "highlight-1",
              title: "亮点",
              quote: "quote",
              startMs: 0,
              endMs: 1_000,
              confidence: 0.9
            }
          ],
          backend: "openai" as const,
          model: "gpt-5.4"
        })),
        generateHighlightsFromMetadata: vi.fn(async () => null)
      }
    });

    expect(result.probes.summary.ok).toBe(true);
    expect(result.probes.summary.backend).toBe("openai");
    expect(result.probes.translation.ok).toBe(false);
    expect(result.probes.translation.message).toContain("没有可用的翻译后端");
    expect(result.probes.highlights.ok).toBe(true);
  });
});
