export const LLM_AUTH_TYPES = [
  "codex-session",
  "codex-oauth",
  "api-key"
] as const;

export type LlmAuthType = (typeof LLM_AUTH_TYPES)[number];

export const LLM_CONNECTION_STATES = [
  "connected",
  "expired",
  "reauth_required",
  "missing"
] as const;

export type LlmConnectionState = (typeof LLM_CONNECTION_STATES)[number];

export type ResolvedLlmConnection = {
  provider: string;
  authType: LlmAuthType;
  state: LlmConnectionState;
  model: string;
  baseUrl: string;
  headers: Record<string, string>;
  accountId?: string;
  lastError?: string;
};

export type StoredLlmConnection = {
  id: string;
  provider: string;
  authType: LlmAuthType;
  accountLabel: string;
  state: LlmConnectionState;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  scopes: string[];
  createdAt: string;
  updatedAt: string;
  lastError?: string;
};

export type LlmAuthSession = {
  id: string;
  provider: string;
  authType: LlmAuthType;
  state: LlmConnectionState;
  verificationUrl?: string;
  code?: string;
  codeVerifier?: string;
  redirectUri?: string;
  mode?: "local-callback" | "manual-paste";
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  oauthState?: string;
};
