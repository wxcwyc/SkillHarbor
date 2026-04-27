import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

import {
  extractChatGptAccountId,
  OPENAI_CODEX_BASE_URL,
  OPENAI_CODEX_CLIENT_ID
} from "./codex-oauth";
import type { ResolvedLlmConnection } from "./types";

export type ResolveCodexSessionOptions = {
  authFilePath?: string;
  baseUrl?: string;
  model?: string;
};

function defaultAuthFilePath() {
  return join(homedir(), ".codex", "auth.json");
}

export type CodexSessionSnapshot = {
  provider: string;
  authType: "codex-session";
  state: ResolvedLlmConnection["state"];
  model: string;
  baseUrl: string;
  accessToken?: string;
  refreshToken?: string;
  accountId?: string;
  accountLabel: string;
  headers: Record<string, string>;
  lastError?: string;
};

function getDefaultBaseUrl(options: ResolveCodexSessionOptions) {
  return (
    options.baseUrl ??
    process.env.SKILLHARBOR_LLM_BASE_URL ??
    OPENAI_CODEX_BASE_URL
  );
}

function getDefaultModel(options: ResolveCodexSessionOptions) {
  return options.model ?? process.env.SKILLHARBOR_LLM_MODEL ?? "gpt-5.4";
}

export function readCodexSessionSnapshot(
  options: ResolveCodexSessionOptions = {}
): CodexSessionSnapshot {
  const authFilePath = options.authFilePath ?? defaultAuthFilePath();
  const baseUrl = getDefaultBaseUrl(options);
  const model = getDefaultModel(options);

  if (!existsSync(authFilePath)) {
    return {
      provider: "openai",
      authType: "codex-session",
      state: "missing",
      model,
      baseUrl,
      accountLabel: "本机 Codex 会话",
      headers: {}
    };
  }

  try {
    const parsed = JSON.parse(readFileSync(authFilePath, "utf8")) as {
      tokens?: {
        access_token?: string;
        refresh_token?: string;
        account_id?: string;
      };
      account_id?: string;
      user_id?: string;
      email?: string;
    };
    const accessToken = parsed.tokens?.access_token;
    const refreshToken = parsed.tokens?.refresh_token;
    const accountLabel =
      parsed.email ??
      parsed.tokens?.account_id ??
      parsed.account_id ??
      parsed.user_id ??
      "本机 Codex 会话";

    if (!accessToken) {
      return {
        provider: "openai",
        authType: "codex-session",
        state: "reauth_required",
        model,
        baseUrl,
        accountLabel,
        headers: {},
        lastError: "Missing tokens.access_token in Codex auth file"
      };
    }

    const accountId = parsed.tokens?.account_id ?? extractChatGptAccountId(accessToken);

    return {
        provider: "openai",
        authType: "codex-session",
        state: "connected",
        model,
        baseUrl,
        accessToken,
        refreshToken,
        accountId,
        accountLabel,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          "chatgpt-account-id": accountId,
          "OpenAI-Beta": "responses=experimental",
          originator: "pi",
          accept: "text/event-stream"
        }
      };
  } catch (error) {
    return {
      provider: "openai",
      authType: "codex-session",
      state: "reauth_required",
      model,
      baseUrl,
      accountLabel: "本机 Codex 会话",
      headers: {},
      lastError:
        error instanceof Error ? error.message : "Failed to parse Codex auth file"
    };
  }
}

export function resolveCodexSessionConnection(
  options: ResolveCodexSessionOptions = {}
): ResolvedLlmConnection {
  const snapshot = readCodexSessionSnapshot(options);

  return {
    provider: snapshot.provider,
    authType: snapshot.authType,
    state: snapshot.state,
    model: snapshot.model,
    baseUrl: snapshot.baseUrl,
    headers: snapshot.headers,
    accountId: snapshot.accountId,
    lastError: snapshot.lastError
  };
}

export async function refreshCodexSessionConnection(
  options: ResolveCodexSessionOptions = {}
) {
  const authFilePath = options.authFilePath ?? defaultAuthFilePath();
  const parsed = JSON.parse(readFileSync(authFilePath, "utf8")) as {
    tokens?: {
      refresh_token?: string;
      access_token?: string;
    };
  };

  const refreshToken = parsed.tokens?.refresh_token;
  if (!refreshToken) {
    throw new Error("Missing tokens.refresh_token in Codex auth file");
  }

  const response = await fetch("https://auth.openai.com/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: OPENAI_CODEX_CLIENT_ID
    })
  });

  if (!response.ok) {
    throw new Error(`Codex session refresh failed with ${response.status}`);
  }

  const payload = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
  };

  if (!payload.access_token) {
    throw new Error("Codex session refresh returned no access_token");
  }

  writeFileSync(
    authFilePath,
    JSON.stringify(
      {
        ...parsed,
        tokens: {
          ...parsed.tokens,
          access_token: payload.access_token,
          refresh_token: payload.refresh_token ?? refreshToken
        }
      },
      null,
      2
    )
  );

  return resolveCodexSessionConnection(options);
}
