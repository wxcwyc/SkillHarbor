import { describe, expect, test } from "vitest";

import { createMemoryDatabase } from "../../../src/db/client";
import {
  OPENAI_CODEX_CLIENT_ID,
  OPENAI_CODEX_REDIRECT_URI,
  completeCodexOAuthSessionFromRedirect,
  startCodexOAuthSession
} from "../../../src/llm/auth/codex-oauth";

describe("codex oauth routes backing behavior", () => {
  test("start handoff returns authorize url for route responses", () => {
    const db = createMemoryDatabase();
    const started = startCodexOAuthSession(db, {
      clientId: OPENAI_CODEX_CLIENT_ID,
      redirectUri: OPENAI_CODEX_REDIRECT_URI,
      mode: "manual-paste"
    });

    expect(started.authorizeUrl).toContain(`client_id=${OPENAI_CODEX_CLIENT_ID}`);
  });

  test("manual complete flow can consume a pasted redirect url", () => {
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
  });
});
