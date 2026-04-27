import { describe, expect, test } from "vitest";

import { createMemoryDatabase } from "../../../src/db/client";
import { createAuthSession, listConnectionsForUi, makeAuthSession } from "../../../src/llm/auth/store";

describe("codex oauth auth session store", () => {
  test("stores pkce session fields needed for callback validation", () => {
    const db = createMemoryDatabase();
    const session = makeAuthSession({
      authType: "codex-oauth",
      provider: "openai",
      oauthState: "csrf-state-123",
      codeVerifier: "pkce-verifier-123",
      redirectUri: "http://127.0.0.1:1455/auth/callback",
      mode: "manual-paste",
      expiresAt: "2026-03-12T13:00:00.000Z"
    });

    createAuthSession(db, session);

    const stored = db.listLlmAuthSessions()[0];
    expect(stored?.oauthState).toBe("csrf-state-123");
    expect(stored?.codeVerifier).toBe("pkce-verifier-123");
    expect(stored?.redirectUri).toBe("http://127.0.0.1:1455/auth/callback");
    expect(stored?.mode).toBe("manual-paste");
  });

  test("ui-facing connection reads still exclude secrets", () => {
    const db = createMemoryDatabase();
    expect(listConnectionsForUi(db)).toEqual([]);
  });
});
