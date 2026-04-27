import { describe, expect, test } from "vitest";

import { createMemoryDatabase } from "../../../src/db/client";
import {
  getEffectiveConnectionState,
  createAuthSession,
  getPreferredConnection,
  listConnectionsForUi,
  makeAuthSession,
  makeStoredConnection,
  saveConnection,
  updateConnectionState
} from "../../../src/llm/auth/store";

describe("llm auth store", () => {
  test("stores one active connection per auth type and resolves preferred connection", () => {
    const db = createMemoryDatabase();

    const apiKey = makeStoredConnection({
      authType: "api-key",
      accountLabel: "env-fallback"
    });
    const deviceFlow = makeStoredConnection({
      authType: "codex-oauth",
      accountLabel: "browser-login"
    });

    saveConnection(db, apiKey);
    saveConnection(db, deviceFlow);

    const replacementApiKey = makeStoredConnection({
      authType: "api-key",
      accountLabel: "explicit-env-choice"
    });
    saveConnection(db, replacementApiKey);

    expect(listConnectionsForUi(db)).toHaveLength(2);
    expect(getPreferredConnection(db)?.authType).toBe("codex-oauth");
  });

  test("updates connection state and hides secrets from ui-facing reads", () => {
    const db = createMemoryDatabase();
    const connection = makeStoredConnection({
      authType: "codex-oauth",
      accountLabel: "workspace-default"
    });

    saveConnection(db, connection);
    updateConnectionState(db, connection.id, "reauth_required", "refresh failed");

    const stored = listConnectionsForUi(db)[0];

    expect(stored?.state).toBe("reauth_required");
    expect(stored?.lastError).toBe("refresh failed");
    expect(stored).not.toHaveProperty("accessToken");
    expect(stored).not.toHaveProperty("refreshToken");
  });

  test("treats connected connections with past expiresAt as expired", () => {
    const db = createMemoryDatabase();
    const expiredOauth = makeStoredConnection({
      authType: "codex-oauth",
      accountLabel: "browser-login",
      state: "connected",
      expiresAt: "2020-01-01T00:00:00.000Z"
    });

    saveConnection(db, expiredOauth);

    expect(getEffectiveConnectionState(expiredOauth)).toBe("expired");
    expect(listConnectionsForUi(db)[0]?.state).toBe("expired");
    expect(getPreferredConnection(db)).toBeNull();
  });

  test("ignores codex session connections when resolving preferred runtime connection", () => {
    const db = createMemoryDatabase();

    saveConnection(
      db,
      makeStoredConnection({
        authType: "codex-session",
        accountLabel: "local-codex"
      })
    );
    saveConnection(
      db,
      makeStoredConnection({
        authType: "api-key",
        accountLabel: "Primary OpenAI Key"
      })
    );

    expect(getPreferredConnection(db)?.authType).toBe("api-key");
  });

  test("creates and consumes auth sessions", () => {
    const db = createMemoryDatabase();
    const session = makeAuthSession({
      authType: "codex-oauth",
      verificationUrl: "https://example.com/verify"
    });

    createAuthSession(db, session);

    expect(db.listLlmAuthSessions()).toHaveLength(1);
    expect(db.consumeLlmAuthSession(session.id)?.id).toBe(session.id);
    expect(db.consumeLlmAuthSession(session.id)).toBeNull();
  });
});
