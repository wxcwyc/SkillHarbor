import type { MemoryDatabase } from "../../db/client";
import { resolveApiKeyConnection, type ApiKeyConnectionConfig } from "./api-key";
import { refreshPreferredConnectionIfNeeded } from "./refresh-preferred-connection";
import { getPreferredConnection } from "./store";
import { extractChatGptAccountId, OPENAI_CODEX_BASE_URL } from "./codex-oauth";
import type { ResolvedLlmConnection } from "./types";

export type ResolveConnectionOptions = {
  codexAuthFilePath?: string;
  baseUrl?: string;
  model?: string;
  apiKeyConfig?: ApiKeyConnectionConfig;
  enableApiKeyFallback?: boolean;
};

export function resolveConnection(
  db: MemoryDatabase,
  options: ResolveConnectionOptions = {}
): ResolvedLlmConnection | null {
  const stored = getPreferredConnection(db);
  if (stored) {
    if (stored.authType === "codex-oauth" || stored.authType === "codex-session") {
      let accountId: string;
      try {
        accountId =
          stored.accountLabel.startsWith("acct_") || stored.accountLabel.startsWith("org_")
            ? stored.accountLabel
            : extractChatGptAccountId(stored.accessToken);
      } catch {
        return {
          provider: stored.provider,
          authType: stored.authType,
          state: "reauth_required",
          model: options.model ?? process.env.SKILLHARBOR_LLM_MODEL ?? "gpt-5.4",
          baseUrl: options.baseUrl ?? process.env.SKILLHARBOR_LLM_BASE_URL ?? OPENAI_CODEX_BASE_URL,
          headers: {},
          lastError: "Failed to extract accountId from stored Codex token"
        };
      }

      return {
        provider: stored.provider,
        authType: stored.authType,
        state: stored.state,
        model: options.model ?? process.env.SKILLHARBOR_LLM_MODEL ?? "gpt-5.4",
        baseUrl: options.baseUrl ?? process.env.SKILLHARBOR_LLM_BASE_URL ?? OPENAI_CODEX_BASE_URL,
        headers: {
          Authorization: `Bearer ${stored.accessToken}`,
          "Content-Type": "application/json",
          "chatgpt-account-id": accountId,
          "OpenAI-Beta": "responses=experimental",
          originator: "pi",
          accept: "text/event-stream"
        },
        accountId,
        lastError: stored.lastError
      };
    }

    return {
      provider: stored.provider,
      authType: stored.authType,
      state: stored.state,
      model: options.model ?? process.env.SKILLHARBOR_LLM_MODEL ?? "gpt-5.4",
      baseUrl:
        options.baseUrl ??
        process.env.SKILLHARBOR_LLM_BASE_URL ??
        "https://api.openai.com/v1/responses",
      headers: {
        Authorization: `Bearer ${stored.accessToken}`,
        "Content-Type": "application/json"
      },
      lastError: stored.lastError
    };
  }

  const apiKeyConnection = resolveApiKeyConnection(
    options.apiKeyConfig ?? {
      apiKey: process.env.SKILLHARBOR_LLM_API_KEY,
      baseUrl: options.baseUrl ?? process.env.SKILLHARBOR_LLM_BASE_URL
    },
    {
      enabled: options.enableApiKeyFallback ?? false,
      model: options.model
    }
  );

  if (apiKeyConnection.state === "connected") {
    return apiKeyConnection;
  }

  return apiKeyConnection;
}

export async function resolveConnectionWithRefresh(
  db: MemoryDatabase,
  options: ResolveConnectionOptions = {}
) {
  await refreshPreferredConnectionIfNeeded(db);
  return resolveConnection(db, options);
}
