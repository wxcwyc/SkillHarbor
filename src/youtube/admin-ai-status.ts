import { createMemoryDatabase, type MemoryDatabase } from "../db/client";
import { createYoutubeInferenceRuntime } from "./inference";
import { resolveConnectionWithRefresh } from "../llm/auth/resolve-connection";
import type { LlmAuthType, LlmConnectionState } from "../llm/auth/types";
import type { YoutubeTranscriptRecord } from "./types";
import { buildLocalYoutubeTranscriptSummary } from "./local-summary";
import { createYoutubeTranslationService } from "./translation-service";
import { createYoutubeHighlightService } from "./highlight-service";

type FetchLike = typeof fetch;

export type YoutubeAiBackendKey = "vllm" | "ollama" | "openai";

export type YoutubeAiBackendStatus = {
  key: YoutubeAiBackendKey;
  label: string;
  configured: boolean;
  available: boolean;
  detail: string;
  authType?: LlmAuthType;
  connectionState?: LlmConnectionState;
  model?: string;
};

export type YoutubeAdminAiStatus = {
  backendOrder: YoutubeAiBackendKey[];
  preferredBackend: YoutubeAiBackendKey | null;
  backends: Record<YoutubeAiBackendKey, YoutubeAiBackendStatus>;
  features: {
    summary: boolean;
    translation: boolean;
    highlights: boolean;
  };
  summaryMessage: string;
};

export type YoutubeAdminAiProbeResult = {
  status: YoutubeAdminAiStatus;
  probes: {
    summary: {
      ok: boolean;
      message: string;
      backend?: YoutubeAiBackendKey;
      model?: string;
    };
    translation: {
      ok: boolean;
      message: string;
      backend?: YoutubeAiBackendKey;
      model?: string;
    };
    highlights: {
      ok: boolean;
      message: string;
      backend?: YoutubeAiBackendKey;
      model?: string;
    };
  };
};

type BuildYoutubeAdminAiStatusOptions = {
  db?: MemoryDatabase;
  fetchImpl?: FetchLike;
  resolveConnectionImpl?: typeof resolveConnectionWithRefresh;
};

type ProbeYoutubeAdminAiOptions = BuildYoutubeAdminAiStatusOptions & {
  runtime?: ReturnType<typeof createYoutubeInferenceRuntime>;
};

const BACKEND_ORDER: YoutubeAiBackendKey[] = ["vllm", "ollama", "openai"];

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function getConfiguredBaseUrl(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimTrailingSlash(trimmed) : undefined;
}

function getConfiguredModel(value: string | undefined, fallback: string) {
  const trimmed = value?.trim();
  return trimmed || fallback;
}

async function isHealthy(fetchImpl: FetchLike, url: string) {
  try {
    const response = await fetchImpl(url, { method: "GET" });
    return response.ok;
  } catch {
    return false;
  }
}

function authTypeLabel(authType: LlmAuthType | undefined) {
  if (authType === "codex-oauth") {
    return "Codex OAuth";
  }

  if (authType === "api-key") {
    return "API Key";
  }

  return "OpenAI";
}

function getSummaryMessage(preferredBackend: YoutubeAiBackendKey | null) {
  if (preferredBackend === "vllm") {
    return "当前 YouTube AI 会优先尝试使用 vLLM。实际摘要、翻译和高光能力请以下方测试结果为准。";
  }

  if (preferredBackend === "ollama") {
    return "当前 YouTube AI 会优先尝试使用 Ollama。实际摘要、翻译和高光能力请以下方测试结果为准。";
  }

  if (preferredBackend === "openai") {
    return "当前 YouTube AI 会优先尝试复用项目里的 OpenAI 连接。实际摘要、翻译和高光能力请以下方测试结果为准。";
  }

  return "当前没有检测到优先 AI 后端。部分能力可能依赖本地降级逻辑，实际结果请以下方测试为准。";
}

function buildFeatureAvailability(preferredBackend: YoutubeAiBackendKey | null) {
  const available = preferredBackend !== null;
  return {
    summary: available,
    translation: available,
    highlights: available
  };
}

function pickPreferredBackend(backends: Record<YoutubeAiBackendKey, YoutubeAiBackendStatus>) {
  return BACKEND_ORDER.find((backend) => backends[backend].available) ?? null;
}

export async function buildYoutubeAdminAiStatus(
  options: BuildYoutubeAdminAiStatusOptions = {}
): Promise<YoutubeAdminAiStatus> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const resolveConnectionImpl = options.resolveConnectionImpl ?? resolveConnectionWithRefresh;
  const db = options.db ?? createMemoryDatabase();

  const vllmBaseUrl = getConfiguredBaseUrl(process.env.SKILLHARBOR_YOUTUBE_VLLM_BASE_URL);
  const vllmModel = getConfiguredModel(process.env.SKILLHARBOR_YOUTUBE_VLLM_MODEL, "qwen2.5");
  const ollamaBaseUrl = getConfiguredBaseUrl(process.env.SKILLHARBOR_YOUTUBE_OLLAMA_BASE_URL);
  const ollamaModel = getConfiguredModel(
    process.env.SKILLHARBOR_YOUTUBE_OLLAMA_MODEL,
    "qwen2.5:7b-instruct"
  );

  const [vllmHealthy, ollamaHealthy, connection] = await Promise.all([
    vllmBaseUrl ? isHealthy(fetchImpl, `${vllmBaseUrl}/health`) : Promise.resolve(false),
    ollamaBaseUrl ? isHealthy(fetchImpl, `${ollamaBaseUrl}/api/tags`) : Promise.resolve(false),
    resolveConnectionImpl(db)
  ]);

  const connectedOpenAi = connection?.state === "connected" ? connection : null;

  const backends: Record<YoutubeAiBackendKey, YoutubeAiBackendStatus> = {
    vllm: {
      key: "vllm",
      label: "vLLM",
      configured: Boolean(vllmBaseUrl),
      available: Boolean(vllmBaseUrl && vllmHealthy),
      detail: vllmBaseUrl
        ? vllmHealthy
          ? `${vllmBaseUrl} · ${vllmModel}`
          : `${vllmBaseUrl} 已配置，但健康检查失败`
        : "未配置",
      model: vllmModel
    },
    ollama: {
      key: "ollama",
      label: "Ollama",
      configured: Boolean(ollamaBaseUrl),
      available: Boolean(ollamaBaseUrl && ollamaHealthy),
      detail: ollamaBaseUrl
        ? ollamaHealthy
          ? `${ollamaBaseUrl} · ${ollamaModel}`
          : `${ollamaBaseUrl} 已配置，但健康检查失败`
        : "未配置",
      model: ollamaModel
    },
    openai: {
      key: "openai",
      label: "OpenAI",
      configured: Boolean(connection && connection.state !== "missing"),
      available: Boolean(connectedOpenAi),
      detail: connectedOpenAi
        ? `${authTypeLabel(connectedOpenAi.authType)} · ${connectedOpenAi.model}`
        : connection?.lastError ??
          (connection && connection.state !== "missing"
            ? `连接当前为 ${connection.state}`
            : "当前没有项目内保存的 OpenAI 连接"),
      authType: connectedOpenAi?.authType,
      connectionState: connection?.state ?? "missing",
      model: connection?.model
    }
  };

  const preferredBackend = pickPreferredBackend(backends);
  return {
    backendOrder: BACKEND_ORDER,
    preferredBackend,
    backends,
    features: buildFeatureAvailability(preferredBackend),
    summaryMessage: getSummaryMessage(preferredBackend)
  };
}

export async function probeYoutubeAdminAiCapability(
  options: ProbeYoutubeAdminAiOptions = {}
): Promise<YoutubeAdminAiProbeResult> {
  const status = await buildYoutubeAdminAiStatus(options);
  const runtime = options.runtime ?? createYoutubeInferenceRuntime({ db: options.db });
  const demoTranscript: YoutubeTranscriptRecord = {
    id: "youtube:admin-probe:en:v1",
    videoId: "admin-probe",
    lang: "en",
    version: "v1",
    source: "youtube-manual",
    segments: [
      {
        index: 0,
        text: "This video explains how to automate a workflow with an AI agent.",
        startMs: 0,
        durationMs: 3_000,
        endMs: 3_000
      },
      {
        index: 1,
        text: "It shows the setup, the decision loop, and the final execution step.",
        startMs: 3_000,
        durationMs: 3_000,
        endMs: 6_000
      }
    ],
    segmentCount: 2,
    createdAt: "2026-04-28T00:00:00.000Z",
    updatedAt: "2026-04-28T00:00:00.000Z"
  };

  const translationService = createYoutubeTranslationService({
    store: {
      getYoutubeTranscript: async () => demoTranscript,
      getYoutubeTranslationRecord: async () => null,
      upsertYoutubeTranslationRecord: async (record) => record
    }
  });
  const highlightService = createYoutubeHighlightService({
    store: {
      getYoutubeVideoRecord: async () => ({
        id: "youtube:admin-probe",
        videoId: "admin-probe",
        url: "https://www.youtube.com/watch?v=admin-probe",
        title: "Admin probe video",
        transcriptStatus: "ready",
        sourceLang: "en",
        transcriptVersion: "v1",
        createdAt: "2026-04-28T00:00:00.000Z",
        updatedAt: "2026-04-28T00:00:00.000Z"
      }),
      getYoutubeTranscript: async () => demoTranscript,
      getYoutubeHighlightRecord: async () => null,
      upsertYoutubeHighlightRecord: async (record) => record
    }
  });

  const [summaryProbe, translationProbe, highlightsProbe] = await Promise.all([
    runtime.summarize({
      url: "https://www.youtube.com/watch?v=admin-probe",
      title: "Admin probe video",
      description: "Probe summary generation",
      transcript: demoTranscript
    }),
    translationService
      .translateSegments({
        videoId: "admin-probe",
        sourceLang: "en",
        targetLang: "zh-CN",
        transcriptVersion: "v1",
        segmentIndexes: demoTranscript.segments.map((segment) => segment.index)
      })
      .then((result) => result)
      .catch(() => null),
    highlightService.generateHighlights({ videoId: "admin-probe" }).catch(() => null)
  ]);

  const localSummary = buildLocalYoutubeTranscriptSummary({
    url: "https://www.youtube.com/watch?v=admin-probe",
    transcript: demoTranscript,
    maxChars: 240
  });

  return {
    status,
    probes: {
      summary: summaryProbe
        ? {
            ok: true,
            message: `摘要测试成功`,
            backend: summaryProbe.backend,
            model: summaryProbe.model
          }
        : localSummary
          ? {
              ok: true,
              message: "摘要可通过本地 transcript fallback 生成"
            }
        : {
            ok: false,
            message: "没有可用的摘要后端，或后端没有返回有效摘要"
          },
      translation: translationProbe
        ? {
            ok: true,
            message: `翻译测试成功`,
            backend:
              status.backends.vllm.available
                ? "vllm"
                : status.backends.ollama.available
                  ? "ollama"
                  : status.backends.openai.available
                    ? "openai"
                    : undefined
          }
        : {
            ok: false,
            message: "没有可用的翻译后端，或后端没有返回有效字幕分段"
          },
      highlights: highlightsProbe
        ? {
            ok: true,
            message: status.preferredBackend
              ? "高光测试成功"
              : "高光可通过本地启发式 fallback 生成"
          }
        : {
            ok: false,
            message: "没有可用的高光后端，或后端没有返回有效高光结果"
          }
    }
  };
}
