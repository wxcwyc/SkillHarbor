import type { ResolvedLlmConnection } from "./types";

export type ApiKeyConnectionConfig = {
  apiKey?: string;
  baseUrl?: string;
};

export type ResolveApiKeyOptions = {
  enabled: boolean;
  model?: string;
};

export function resolveApiKeyConnection(
  config: ApiKeyConnectionConfig,
  options: ResolveApiKeyOptions
): ResolvedLlmConnection {
  const model = options.model ?? process.env.SKILLHARBOR_LLM_MODEL ?? "gpt-5.4";
  const baseUrl =
    config.baseUrl ??
    process.env.SKILLHARBOR_LLM_BASE_URL ??
    "https://api.openai.com/v1/responses";

  if (!options.enabled || !config.apiKey || !baseUrl) {
    return {
      provider: "openai",
      authType: "api-key",
      state: "missing",
      model,
      baseUrl,
      headers: {}
    };
  }

  return {
    provider: "openai",
    authType: "api-key",
    state: "connected",
    model,
    baseUrl,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json"
    }
  };
}
