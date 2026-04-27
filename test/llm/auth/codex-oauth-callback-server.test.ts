import { afterEach, describe, expect, test, vi } from "vitest";

import { createMemoryDatabase } from "../../../src/db/client";
import {
  OPENAI_CODEX_CLIENT_ID,
  OPENAI_CODEX_REDIRECT_URI,
  startCodexOAuthSession
} from "../../../src/llm/auth/codex-oauth";
import { handleCodexOAuthCallback } from "../../../src/llm/auth/codex-oauth-callback-server";

const originalFetch = global.fetch;

describe("codex oauth callback server", () => {
  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  test("completes oauth from localhost callback and stores a connection", async () => {
    const db = createMemoryDatabase();
    const started = startCodexOAuthSession(db, {
      clientId: OPENAI_CODEX_CLIENT_ID,
      redirectUri: OPENAI_CODEX_REDIRECT_URI,
      mode: "local-callback"
    });

    const accessToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_123"
          }
        })
      ).toString("base64url"),
      "sig"
    ].join(".");

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: accessToken,
        refresh_token: "refresh-token",
        expires_in: 3600
      })
    }) as typeof fetch;

    const connection = await handleCodexOAuthCallback(
      db,
      `http://localhost:1455/auth/callback?code=abc123&state=${started.session.oauthState}`
    );

    expect(connection.authType).toBe("codex-oauth");
    expect(connection.accountLabel).toBe("acct_123");
    expect(db.listLlmConnections()[0]?.authType).toBe("codex-oauth");
  });
});
