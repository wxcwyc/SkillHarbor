import { createMemoryDatabase, type MemoryDatabase } from "../db/client";
import {
  resolveConnection,
  resolveConnectionWithRefresh,
  type ResolveConnectionOptions
} from "./auth/resolve-connection";
import { forceRefreshPreferredCodexOAuthConnection } from "./auth/refresh-preferred-connection";
import type { LlmAuthType, LlmConnectionState, ResolvedLlmConnection } from "./auth/types";
import type { ItemDetailInput, ItemDetailOutput, SummaryInput, SummaryOutput } from "./summarize";
import { buildChineseItemDetail, buildChineseSummary } from "./summarize";
import { extractTokenUsage, type LlmTokenUsage } from "./token-usage";
import {
  assertLlmDailyTokenBudgetAvailable,
  recordLlmTokenUsage
} from "./token-budget";

export type ProviderSummaryResult = {
  ok: boolean;
  connectionState: LlmConnectionState;
  authType?: LlmAuthType;
  summary?: SummaryOutput;
  error?: string;
};

export type ProviderItemDetailResult = {
  ok: boolean;
  connectionState: LlmConnectionState;
  authType?: LlmAuthType;
  detail?: ItemDetailOutput;
  error?: string;
};

export type ProviderStructuredJsonResult<T> = {
  ok: boolean;
  connectionState: LlmConnectionState;
  authType?: LlmAuthType;
  data?: T;
  rawContent?: string;
  error?: string;
  model?: string;
};

export type GenerateChineseSummaryOptions = ResolveConnectionOptions & {
  db?: MemoryDatabase;
  connection?: ResolvedLlmConnection | null;
};

function normalizeRequestedConnection(connection: ResolvedLlmConnection | null | undefined) {
  if (connection?.authType === "codex-session") {
    return {
      ...connection,
      state: "missing" as const,
      lastError: "Codex session is not supported as a model connection in SkillHarbor"
    };
  }

  return connection;
}

function usesResponsesApi(baseUrl: string) {
  return /\/responses$/.test(baseUrl);
}

function usesCodexResponsesApi(baseUrl: string) {
  return /chatgpt\.com\/backend-api\/codex\/responses$/.test(baseUrl);
}

function buildSystemContent(prompt: string) {
  return [
    {
      role: "system",
      content: prompt
    }
  ];
}

function buildChatCompletionsBody(
  model: string,
  systemPrompt: string,
  userInput: unknown,
  imageUrls?: string[]
) {
  const userContent = imageUrls?.length
    ? [
        { type: "text" as const, text: JSON.stringify(userInput) },
        ...imageUrls.map((url) => ({
          type: "image_url" as const,
          image_url: { url, detail: "low" as const }
        }))
      ]
    : JSON.stringify(userInput);

  return {
    model,
    messages: [
      ...buildSystemContent(systemPrompt),
      { role: "user", content: userContent }
    ]
  };
}

function buildResponsesBody(
  model: string,
  systemPrompt: string,
  userInput: unknown,
  imageUrls?: string[]
) {
  return {
    model,
    input: [
      {
        role: "system",
        content: [
          {
            type: "input_text",
            text: systemPrompt
          }
        ]
      },
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: JSON.stringify(userInput)
          },
          ...(imageUrls ?? []).map((url) => ({
            type: "input_image" as const,
            image_url: url,
            detail: "low" as const
          }))
        ]
      }
    ]
  };
}

function buildCodexResponsesBody(model: string, systemPrompt: string, userInput: unknown) {
  return {
    model,
    stream: true,
    store: false,
    instructions: systemPrompt,
    input: [
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: JSON.stringify(userInput)
          }
        ]
      }
    ],
    text: {
      verbosity: "medium"
    },
    include: ["reasoning.encrypted_content"]
  };
}

function parseSseData(raw: string) {
  const events: unknown[] = [];
  for (const chunk of raw.split("\n\n")) {
    const dataLines = chunk
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim());

    if (dataLines.length === 0) {
      continue;
    }

    const joined = dataLines.join("\n").trim();
    if (!joined || joined === "[DONE]") {
      continue;
    }

    try {
      events.push(JSON.parse(joined));
    } catch {
      // Ignore malformed chunks.
    }
  }

  return events;
}

function extractCodexSseContent(raw: string) {
  const events = parseSseData(raw) as Array<{
    type?: string;
    delta?: string;
    response?: {
      output_text?: string;
      output?: Array<{
        content?: Array<{
          type?: string;
          text?: string;
        }>;
      }>;
      error?: {
        message?: string;
      };
      usage?: unknown;
    };
  }>;

  let outputText = "";
  let usage: LlmTokenUsage | null = null;

  for (const event of events) {
    if (event.type === "error") {
      throw new Error("Codex stream returned an error event");
    }

    if (event.type === "response.output_text.delta" && event.delta) {
      outputText += event.delta;
    }

    if ((event.type === "response.completed" || event.type === "response.done") && event.response) {
      usage = extractTokenUsage(event.response);
      return {
        content:
          extractProviderContent(event.response, "https://chatgpt.com/backend-api/codex/responses") ??
          outputText,
        usage
      };
    }
  }

  return {
    content: outputText || undefined,
    usage
  };
}

async function readProviderError(response: Response) {
  const text = await response.text();
  if (!text) {
    return `LLM provider failed with ${response.status}`;
  }

  try {
    const payload = JSON.parse(text) as {
      error?: {
        message?: string;
        type?: string;
        code?: string;
      };
    };
    const message = payload.error?.message ?? text;
    return `LLM provider failed with ${response.status}: ${message}`;
  } catch {
    return `LLM provider failed with ${response.status}: ${text}`;
  }
}

function extractProviderContent(payload: unknown, baseUrl: string) {
  if (usesResponsesApi(baseUrl) || usesCodexResponsesApi(baseUrl)) {
    const typed = payload as {
      output_text?: string;
      output?: Array<{
        content?: Array<{
          type?: string;
          text?: string;
        }>;
      }>;
    };

    if (typed.output_text) {
      return typed.output_text;
    }

    const text = typed.output
      ?.flatMap((entry) => entry.content ?? [])
      .find((entry) => (entry.type === "output_text" || entry.type === "text") && entry.text)?.text;

    return text;
  }

  const typed = payload as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  return typed.choices?.[0]?.message?.content;
}

function tryParseJson<T>(raw: string) {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function extractBalancedJsonSnippet(raw: string) {
  const start = raw.search(/[{\[]/);
  if (start < 0) {
    return null;
  }

  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let index = start; index < raw.length; index += 1) {
    const char = raw[index];

    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }

      if (char === "\\") {
        escaped = true;
        continue;
      }

      if (char === "\"") {
        inString = false;
      }

      continue;
    }

    if (char === "\"") {
      inString = true;
      continue;
    }

    if (char === "{" || char === "[") {
      stack.push(char);
      continue;
    }

    if (char === "}" || char === "]") {
      const expected = char === "}" ? "{" : "[";
      if (stack[stack.length - 1] !== expected) {
        return null;
      }

      stack.pop();
      if (stack.length === 0) {
        return raw.slice(start, index + 1);
      }
    }
  }

  return null;
}

function parseStructuredJsonContent<T>(raw: string) {
  const trimmed = raw.trim();
  const candidates = [trimmed];
  const fencedMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fencedMatch?.[1]) {
    candidates.push(fencedMatch[1].trim());
  }

  const balancedSnippet = extractBalancedJsonSnippet(trimmed);
  if (balancedSnippet) {
    candidates.push(balancedSnippet.trim());
  }

  for (const candidate of candidates) {
    const parsed = tryParseJson<T>(candidate);
    if (parsed !== null) {
      return parsed;
    }
  }

  throw new Error("LLM provider returned invalid structured JSON");
}

async function resolveSummaryConnection(options: GenerateChineseSummaryOptions) {
  if (options.connection !== undefined) {
    return normalizeRequestedConnection(options.connection);
  }

  return resolveConnectionWithRefresh(options.db ?? createMemoryDatabase(), {
    codexAuthFilePath: options.codexAuthFilePath,
    baseUrl: options.baseUrl,
    model: options.model,
    apiKeyConfig: options.apiKeyConfig,
    enableApiKeyFallback: options.enableApiKeyFallback
  });
}

function shouldRetryCodexOauthAfterAuthFailure(params: {
  status: number;
  errorMessage: string;
  connection: ResolvedLlmConnection | null;
  options: GenerateChineseSummaryOptions;
}) {
  return (
    params.status === 401 &&
    params.connection?.authType === "codex-oauth" &&
    params.options.connection === undefined &&
    /expired|sign in again|signing in again/i.test(params.errorMessage)
  );
}

async function requestProviderContent(
  connection: ResolvedLlmConnection,
  systemPrompt: string,
  input: unknown,
  usageSource: string,
  imageUrls?: string[]
) {
  const response = await fetch(connection.baseUrl, {
    method: "POST",
    headers: connection.headers,
    body: JSON.stringify(
      usesCodexResponsesApi(connection.baseUrl)
        ? buildCodexResponsesBody(connection.model, systemPrompt, input)
        : usesResponsesApi(connection.baseUrl)
          ? buildResponsesBody(connection.model, systemPrompt, input, imageUrls)
          : buildChatCompletionsBody(connection.model, systemPrompt, input, imageUrls)
    )
  });

  if (!response.ok) {
    return {
      ok: false as const,
      status: response.status,
      errorMessage: await readProviderError(response)
    };
  }

  if (usesCodexResponsesApi(connection.baseUrl)) {
    const extracted = extractCodexSseContent(await response.text());
    if (!extracted.content) {
      throw new Error("LLM provider returned empty content");
    }
    if (extracted.usage) {
      recordLlmTokenUsage({
        source: usageSource,
        model: connection.model,
        usage: extracted.usage
      });
    }

    return {
      ok: true as const,
      content: extracted.content
    };
  }

  const payload = await response.json();
  const content = extractProviderContent(payload, connection.baseUrl);
  if (!content) {
    throw new Error("LLM provider returned empty content");
  }
  const usage = extractTokenUsage(payload);
  if (usage) {
    recordLlmTokenUsage({
      source: usageSource,
      model: connection.model,
      usage
    });
  }

  return {
    ok: true as const,
    content
  };
}

export async function requestProviderStructuredJson<T>(
  input: unknown,
  options: GenerateChineseSummaryOptions & {
    systemPrompt: string;
    usageSource: string;
    imageUrls?: string[];
  }
): Promise<ProviderStructuredJsonResult<T>> {
  let connection = await resolveSummaryConnection(options);

  if (!connection || connection.state === "missing") {
    return {
      ok: false,
      authType: connection?.authType,
      connectionState: "missing",
      error: connection?.lastError ?? "No LLM connection is available"
    };
  }

  if (connection.state !== "connected") {
    return {
      ok: false,
      authType: connection.authType,
      connectionState: connection.state,
      error: `LLM connection is ${connection.state}`
    };
  }

  try {
    assertLlmDailyTokenBudgetAvailable(options.usageSource);
  } catch (error) {
    return {
      ok: false,
      authType: connection.authType,
      connectionState: connection.state,
      error: error instanceof Error ? error.message : "LLM daily token limit reached"
    };
  }

  try {
    let providerResult = await requestProviderContent(
      connection,
      options.systemPrompt,
      input,
      options.usageSource,
      options.imageUrls
    );

    if (
      !providerResult.ok &&
      shouldRetryCodexOauthAfterAuthFailure({
        status: providerResult.status,
        errorMessage: providerResult.errorMessage,
        connection,
        options
      })
    ) {
      await forceRefreshPreferredCodexOAuthConnection(options.db ?? createMemoryDatabase());
      const refreshedConnection = await resolveSummaryConnection(options);
      if (refreshedConnection?.state === "connected") {
        providerResult = await requestProviderContent(
          refreshedConnection,
          options.systemPrompt,
          input,
          options.usageSource,
          options.imageUrls
        );
        connection = refreshedConnection;
      }
    }

    if (!providerResult.ok) {
      throw new Error(providerResult.errorMessage);
    }

    try {
      return {
        ok: true,
        authType: connection.authType,
        connectionState: connection.state,
        data: parseStructuredJsonContent<T>(providerResult.content),
        rawContent: providerResult.content,
        model: connection.model
      };
    } catch (error) {
      return {
        ok: false,
        authType: connection.authType,
        connectionState: connection.state,
        rawContent: providerResult.content,
        error: error instanceof Error ? error.message : "Invalid structured JSON response",
        model: connection.model
      };
    }
  } catch (error) {
    return {
      ok: false,
      authType: connection.authType,
      connectionState: connection.state,
      error: error instanceof Error ? error.message : "Unknown LLM provider failure"
    };
  }
}

export async function requestChineseSummary(
  input: SummaryInput,
  options: GenerateChineseSummaryOptions = {}
): Promise<ProviderSummaryResult> {
  let connection = await resolveSummaryConnection(options);

  if (!connection || connection.state === "missing") {
    return {
      ok: false,
      authType: connection?.authType,
      connectionState: "missing",
      error: connection?.lastError ?? "No LLM connection is available"
    };
  }

  if (connection.state !== "connected") {
    return {
      ok: false,
      authType: connection.authType,
      connectionState: connection.state,
      error: `LLM connection is ${connection.state}`
    };
  }

  try {
    assertLlmDailyTokenBudgetAvailable("llm.summary");
  } catch (error) {
    return {
      ok: false,
      authType: connection.authType,
      connectionState: connection.state,
      error: error instanceof Error ? error.message : "LLM daily token limit reached"
    };
  }

  try {
    const systemPrompt = "Return compact JSON with summary, useCases, recommendationReason in Chinese.";
    let providerResult = await requestProviderContent(
      connection,
      systemPrompt,
      input,
      "llm.summary"
    );

    if (
      !providerResult.ok &&
      shouldRetryCodexOauthAfterAuthFailure({
        status: providerResult.status,
        errorMessage: providerResult.errorMessage,
        connection,
        options
      })
    ) {
      await forceRefreshPreferredCodexOAuthConnection(options.db ?? createMemoryDatabase());
      const refreshedConnection = await resolveSummaryConnection(options);
      if (refreshedConnection?.state === "connected") {
        providerResult = await requestProviderContent(
          refreshedConnection,
          systemPrompt,
          input,
          "llm.summary"
        );
        connection = refreshedConnection;
      }
    }

    if (!providerResult.ok) {
      throw new Error(providerResult.errorMessage);
    }

    const parsed = JSON.parse(providerResult.content) as Omit<SummaryOutput, "prompt">;
    return {
      ok: true,
      authType: connection.authType,
      connectionState: connection.state,
      summary: {
        ...parsed,
        prompt: `provider:${connection.model}`
      }
    };
  } catch (error) {
    return {
      ok: false,
      authType: connection.authType,
      connectionState: connection.state,
      error: error instanceof Error ? error.message : "Unknown LLM provider failure"
    };
  }
}

export async function requestChineseItemDetail(
  input: ItemDetailInput,
  options: GenerateChineseSummaryOptions = {}
): Promise<ProviderItemDetailResult> {
  let connection = await resolveSummaryConnection(options);

  if (!connection || connection.state === "missing") {
    return {
      ok: false,
      authType: connection?.authType,
      connectionState: "missing",
      error: connection?.lastError ?? "No LLM connection is available"
    };
  }

  if (connection.state !== "connected") {
    return {
      ok: false,
      authType: connection.authType,
      connectionState: connection.state,
      error: `LLM connection is ${connection.state}`
    };
  }

  try {
    assertLlmDailyTokenBudgetAvailable("llm.item_detail");
  } catch (error) {
    return {
      ok: false,
      authType: connection.authType,
      connectionState: connection.state,
      error: error instanceof Error ? error.message : "LLM daily token limit reached"
    };
  }

  try {
    const systemPrompt =
      "Return compact JSON with valueProposition, projectIdeas, reasonsToWatch, bestFor, quickStart in Chinese.";
    let providerResult = await requestProviderContent(
      connection,
      systemPrompt,
      input,
      "llm.item_detail"
    );

    if (
      !providerResult.ok &&
      shouldRetryCodexOauthAfterAuthFailure({
        status: providerResult.status,
        errorMessage: providerResult.errorMessage,
        connection,
        options
      })
    ) {
      await forceRefreshPreferredCodexOAuthConnection(options.db ?? createMemoryDatabase());
      const refreshedConnection = await resolveSummaryConnection(options);
      if (refreshedConnection?.state === "connected") {
        providerResult = await requestProviderContent(
          refreshedConnection,
          systemPrompt,
          input,
          "llm.item_detail"
        );
        connection = refreshedConnection;
      }
    }

    if (!providerResult.ok) {
      throw new Error(providerResult.errorMessage);
    }

    const parsed = JSON.parse(providerResult.content) as Omit<ItemDetailOutput, "prompt">;
    return {
      ok: true,
      authType: connection.authType,
      connectionState: connection.state,
      detail: {
        ...parsed,
        prompt: `provider:${connection.model}`
      }
    };
  } catch (error) {
    return {
      ok: false,
      authType: connection.authType,
      connectionState: connection.state,
      error: error instanceof Error ? error.message : "Unknown LLM provider failure"
    };
  }
}

export async function generateChineseSummary(
  input: SummaryInput,
  options: GenerateChineseSummaryOptions = {}
): Promise<SummaryOutput> {
  const result = await requestChineseSummary(input, options);
  return result.ok && result.summary ? result.summary : buildChineseSummary(input);
}

export async function generateChineseItemDetail(
  input: ItemDetailInput,
  options: GenerateChineseSummaryOptions = {}
): Promise<ItemDetailOutput> {
  const result = await requestChineseItemDetail(input, options);
  return result.ok && result.detail ? result.detail : buildChineseItemDetail(input);
}
