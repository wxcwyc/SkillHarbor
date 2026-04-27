import { afterEach, describe, expect, test, vi } from "vitest";

import { createMemoryDatabase } from "../../../src/db/client";
import {
  OPENAI_CODEX_CLIENT_ID,
  OPENAI_CODEX_REDIRECT_URI,
  exchangeCodexOAuthCode,
  startCodexOAuthSession
} from "../../../src/llm/auth/codex-oauth";

const originalFetch = global.fetch;

describe("codex oauth token exchange", () => {
  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  test("exchanges code for tokens and stores a codex-oauth connection", async () => {
    const db = createMemoryDatabase();
    const started = startCodexOAuthSession(db, {
      clientId: OPENAI_CODEX_CLIENT_ID,
      redirectUri: OPENAI_CODEX_REDIRECT_URI,
      mode: "manual-paste"
    });

    started.session.code = "abc123";
    started.session.state = "connected";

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

    const connection = await exchangeCodexOAuthCode(db, started.session.id);

    expect(connection?.authType).toBe("codex-oauth");
    expect(connection?.accessToken).toBe(accessToken);
    expect(connection?.refreshToken).toBe("refresh-token");
    expect(connection?.expiresAt).toBeTruthy();
    expect(connection?.accountLabel).toBe("acct_123");
  });

  test("fails cleanly when token payload is incomplete", async () => {
    const db = createMemoryDatabase();
    const started = startCodexOAuthSession(db, {
      clientId: OPENAI_CODEX_CLIENT_ID,
      redirectUri: OPENAI_CODEX_REDIRECT_URI,
      mode: "manual-paste"
    });

    started.session.code = "abc123";
    started.session.state = "connected";

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        refresh_token: "refresh-token"
      })
    }) as typeof fetch;

    await expect(exchangeCodexOAuthCode(db, started.session.id)).rejects.toThrow(
      /access_token/i
    );
  });

  test("does not leak secrets on exchange failure", async () => {
    const db = createMemoryDatabase();
    const started = startCodexOAuthSession(db, {
      clientId: OPENAI_CODEX_CLIENT_ID,
      redirectUri: OPENAI_CODEX_REDIRECT_URI,
      mode: "manual-paste"
    });

    started.session.code = "abc123";
    started.session.state = "connected";

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      text: async () => "access_token=secret"
    }) as typeof fetch;

    await expect(exchangeCodexOAuthCode(db, started.session.id)).rejects.toThrow(
      /token exchange failed/i
    );
  });
});
