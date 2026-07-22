import { getSharedDatabase } from "../db/shared";
import { resolveApiKeyConnection } from "../llm/auth/api-key";
import { resolveConnection } from "../llm/auth/resolve-connection";
import { getPreferredConnection } from "../llm/auth/store";
import type { ResolvedLlmConnection } from "../llm/auth/types";

export function resolveVideoOpsLlmConnection(options: { model?: string } = {}): ResolvedLlmConnection | null {
  const model = options.model ?? process.env.SKILLHARBOR_LLM_MODEL ?? "gpt-5.4";
  const apiKey = (process.env.OPENAI_API_KEY ?? process.env.SKILLHARBOR_LLM_API_KEY)?.trim();
  const baseUrl = process.env.SKILLHARBOR_OPENAI_BASE_URL ?? process.env.SKILLHARBOR_LLM_BASE_URL;
  if (apiKey) {
    const environmentConnection = resolveApiKeyConnection(
      { apiKey, baseUrl },
      { enabled: true, model },
    );
    return environmentConnection.state === "connected" ? environmentConnection : null;
  }
  const db = getSharedDatabase();
  const stored = getPreferredConnection(db);
  const connection = resolveConnection(db, {
    model,
    baseUrl: stored?.authType === "api-key" ? baseUrl : undefined,
    enableApiKeyFallback: true,
    apiKeyConfig: { apiKey, baseUrl },
  });

  return connection?.state === "connected" ? connection : null;
}
