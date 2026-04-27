import { describe, expect, test } from "vitest";

import { createMemoryDatabase } from "../../../src/db/client";
import {
  OPENAI_CODEX_CLIENT_ID,
  OPENAI_CODEX_REDIRECT_URI,
  completeCodexOAuthSessionFromRedirect,
  startCodexOAuthSession
} from "../../../src/llm/auth/codex-oauth";

describe("codex oauth login handoff", () => {
  test("start creates an auth session and returns an authorize url", () => {
    const db = createMemoryDatabase();

    const started = startCodexOAuthSession(db, {
      clientId: OPENAI_CODEX_CLIENT_ID,
      redirectUri: OPENAI_CODEX_REDIRECT_URI,
      mode: "manual-paste"
    });

    expect(started.authorizeUrl).toContain("https://auth.openai.com/oauth/authorize");
    expect(started.session.authType).toBe("codex-oauth");
    expect(db.listLlmAuthSessions()).toHaveLength(1);
  });

  test("completes a session from a valid redirect url", () => {
    const db = createMemoryDatabase();
    const started = startCodexOAuthSession(db, {
      clientId: OPENAI_CODEX_CLIENT_ID,
      redirectUri: OPENAI_CODEX_REDIRECT_URI,
      mode: "manual-paste"
    });

    const completed = completeCodexOAuthSessionFromRedirect(
      db,
      started.session.id,
      `http://localhost:1455/auth/callback?code=abc123&state=${started.session.oauthState}`
    );

    expect(completed?.code).toBe("abc123");
    expect(completed?.state).toBe("connected");
  });

  test("rejects invalid oauth state", () => {
    const db = createMemoryDatabase();
    const started = startCodexOAuthSession(db, {
      clientId: OPENAI_CODEX_CLIENT_ID,
      redirectUri: OPENAI_CODEX_REDIRECT_URI,
      mode: "manual-paste"
    });

    expect(() =>
      completeCodexOAuthSessionFromRedirect(
        db,
        started.session.id,
        "http://localhost:1455/auth/callback?code=abc123&state=wrong-state"
      )
    ).toThrow(/state/i);
  });
});
