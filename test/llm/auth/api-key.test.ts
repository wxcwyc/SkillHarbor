import { describe, expect, test } from "vitest";

import { resolveApiKeyConnection } from "../../../src/llm/auth/api-key";
import { resolveConnection } from "../../../src/llm/auth/resolve-connection";
import {
  getPreferredConnection,
  makeStoredConnection,
  saveConnection,
  saveResolvedConnection
} from "../../../src/llm/auth/store";
import { createMemoryDatabase } from "../../../src/db/client";

describe("api key auth fallback", () => {
  test("does not activate env api key config unless explicitly enabled", () => {
    const resolved = resolveApiKeyConnection(
      {
        apiKey: "demo-key",
        baseUrl: "https://example.com/v1/chat/completions"
      },
      {
        enabled: false
      }
    );

    expect(resolved.state).toBe("missing");
    expect(resolved.authType).toBe("api-key");
  });

  test("resolves api key config when explicitly enabled", () => {
    const resolved = resolveApiKeyConnection(
      {
        apiKey: "demo-key",
        baseUrl: "https://example.com/v1/chat/completions"
      },
      {
        enabled: true,
        model: "gpt-5.4"
      }
    );

    expect(resolved.state).toBe("connected");
    expect(resolved.headers.Authorization).toBe("Bearer demo-key");
  });

  test("resolver still prefers saved codex oauth connections over api key", () => {
    const db = createMemoryDatabase();

    saveConnection(
      db,
      makeStoredConnection({
        authType: "codex-oauth",
        accountLabel: "browser-login"
      })
    );

    const resolved = resolveConnection(db, {
      apiKeyConfig: {
        apiKey: "demo-key",
        baseUrl: "https://example.com/v1/chat/completions"
      },
      enableApiKeyFallback: true
    });

    expect(resolved?.authType).toBe("codex-oauth");
  });

  test("can persist an explicit api key connection", () => {
    const db = createMemoryDatabase();

    saveResolvedConnection(db, {
      provider: "openai",
      authType: "api-key",
      state: "connected",
      accountLabel: "Primary OpenAI Key",
      accessToken: "sk-demo"
    });

    expect(getPreferredConnection(db)?.authType).toBe("api-key");
    expect(db.listLlmConnections()[0]?.accountLabel).toBe("Primary OpenAI Key");
  });
});
