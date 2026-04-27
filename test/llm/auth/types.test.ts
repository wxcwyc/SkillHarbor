import { describe, expect, test } from "vitest";

import {
  LLM_AUTH_TYPES,
  LLM_CONNECTION_STATES
} from "../../../src/llm/auth/types";
import type {
  LlmAuthSession,
  LlmAuthType,
  LlmConnectionState,
  ResolvedLlmConnection,
  StoredLlmConnection
} from "../../../src/llm/auth/types";

describe("llm auth types", () => {
  test("defines supported auth types and connection states", () => {
    const authTypes: LlmAuthType[] = [...LLM_AUTH_TYPES];
    const states: LlmConnectionState[] = [...LLM_CONNECTION_STATES];

    expect(authTypes).toEqual([
      "codex-session",
      "codex-oauth",
      "api-key"
    ]);
    expect(states).toEqual([
      "connected",
      "expired",
      "reauth_required",
      "missing"
    ]);
  });

  test("models resolved provider configuration with auth metadata", () => {
    const resolved: ResolvedLlmConnection = {
      provider: "openai",
      authType: "codex-session",
      state: "connected",
      model: "gpt-5.4",
      baseUrl: "https://example.com/v1/chat/completions",
      headers: {
        Authorization: "Bearer session-token"
      }
    };

    expect(resolved.authType).toBe("codex-session");
    expect(resolved.state).toBe("connected");
    expect(resolved.headers.Authorization).toContain("Bearer");
  });

  test("separates stored connections from transient auth sessions", () => {
    const stored: StoredLlmConnection = {
      id: "conn_1",
      provider: "openai",
      authType: "codex-oauth",
      accountLabel: "workspace-default",
      state: "connected",
      accessToken: "access-token",
      refreshToken: "refresh-token",
      expiresAt: "2026-03-12T12:00:00.000Z",
      scopes: ["model:read"],
      createdAt: "2026-03-12T10:00:00.000Z",
      updatedAt: "2026-03-12T10:05:00.000Z"
    };
    const session: LlmAuthSession = {
      id: "session_1",
      provider: "openai",
      authType: "codex-oauth",
      state: "missing",
      verificationUrl: "https://example.com/verify",
      createdAt: "2026-03-12T10:00:00.000Z",
      updatedAt: "2026-03-12T10:00:00.000Z"
    };

    expect(stored.authType).toBe("codex-oauth");
    expect(stored.scopes).toContain("model:read");
    expect(session.verificationUrl).toContain("verify");
  });
});
