import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, test, vi } from "vitest";

import { getSharedDatabase, clearSharedDatabaseForTests } from "../../src/db/shared";
import { makeStoredConnection } from "../../src/llm/auth/store";
import { GET as getConnections } from "../../app/api/llm/connection/route";
import { POST as connectCodexSession } from "../../app/api/llm/connection/codex-session/route";
import { POST as saveApiKeyConnection } from "../../app/api/llm/connection/api-key/route";
import { POST as startCodexOAuth } from "../../app/api/llm/codex-oauth/start/route";
import { POST as completeCodexOAuth } from "../../app/api/llm/codex-oauth/complete/route";
import { OPENAI_CODEX_CLIENT_ID } from "../../src/llm/auth/codex-oauth";

const tempDirs: string[] = [];
const originalHome = process.env.HOME;
const originalFetch = global.fetch;

function useTempSharedDb() {
  const dir = mkdtempSync(join(tmpdir(), "skillharbor-routes-"));
  tempDirs.push(dir);
  process.env.SKILLHARBOR_DB_PATH = join(dir, "skillharbor.sqlite");
  clearSharedDatabaseForTests();
}

afterEach(() => {
  clearSharedDatabaseForTests();
  delete process.env.SKILLHARBOR_DB_PATH;
  process.env.HOME = originalHome;
  global.fetch = originalFetch;
  vi.restoreAllMocks();

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("llm routes persistence", () => {
  test("codex oauth start and complete share one persisted auth session", async () => {
    useTempSharedDb();

    const startResponse = await startCodexOAuth(
      new Request("http://localhost/api/llm/codex-oauth/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: OPENAI_CODEX_CLIENT_ID,
          redirectUri: "http://localhost:1455/auth/callback",
          mode: "manual-paste"
        })
      })
    );

    const started = (await startResponse.json()) as {
      session: { id: string; oauthState?: string };
    };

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

    const completeResponse = await completeCodexOAuth(
      new Request("http://localhost/api/llm/codex-oauth/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: started.session.id,
          redirectUrl: `http://localhost:1455/auth/callback?code=abc123&state=${started.session.oauthState}`
        })
      })
    );

    expect(completeResponse.status).toBe(200);

    const db = getSharedDatabase();
    const session = db.listLlmAuthSessions()[0];
    const connection = db.listLlmConnections()[0];

    expect(session?.id).toBe(started.session.id);
    expect(session?.code).toBe("abc123");
    expect(session?.state).toBe("connected");
    expect(connection?.authType).toBe("codex-oauth");
    expect(connection?.accountLabel).toBe("acct_123");
  });

  test("connection route returns persisted connections from the shared database", async () => {
    useTempSharedDb();

    const db = getSharedDatabase();
    db.upsertLlmConnection(
      makeStoredConnection({
        authType: "codex-oauth",
        accountLabel: "browser-login",
        accessToken: "access_123"
      })
    );

    const response = await getConnections();
    const payload = (await response.json()) as {
      connections: Array<{ accountLabel: string; authType: string }>;
    };

    expect(
      payload.connections.some(
        (connection) =>
          connection.accountLabel === "browser-login" && connection.authType === "codex-oauth"
      )
    ).toBe(true);
  });

  test("connection route auto-refreshes an expired codex oauth connection when refresh succeeds", async () => {
    useTempSharedDb();

    const refreshedToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_refreshed"
          }
        })
      ).toString("base64url"),
      "sig"
    ].join(".");

    getSharedDatabase().upsertLlmConnection(
      makeStoredConnection({
        authType: "codex-oauth",
        accountLabel: "browser-login",
        accessToken: "expired-token",
        refreshToken: "refresh-token",
        state: "connected",
        expiresAt: "2020-01-01T00:00:00.000Z"
      })
    );

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: refreshedToken,
        refresh_token: "new-refresh-token",
        expires_in: 3600
      })
    }) as typeof fetch;

    const response = await getConnections();
    const payload = (await response.json()) as {
      connections: Array<{ accountLabel: string; authType: string; state: string }>;
    };

    expect(payload.connections[0]?.authType).toBe("codex-oauth");
    expect(payload.connections[0]?.state).toBe("connected");
    expect(payload.connections[0]?.accountLabel).toBe("acct_refreshed");
  });

  test("connection route ignores detected codex session from the machine", async () => {
    useTempSharedDb();

    const homeDir = mkdtempSync(join(tmpdir(), "skillharbor-home-"));
    tempDirs.push(homeDir);
    mkdirSync(join(homeDir, ".codex"), { recursive: true });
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
    writeFileSync(
      join(homeDir, ".codex", "auth.json"),
      JSON.stringify({
        email: "demo@example.com",
        tokens: {
          access_token: accessToken,
          refresh_token: "session-refresh-token"
        }
      })
    );
    process.env.HOME = homeDir;

    const response = await getConnections();
    const payload = (await response.json()) as {
      connections: Array<{ accountLabel: string; authType: string; origin: string }>;
    };

    expect(payload.connections).toHaveLength(0);
  });

  test("codex session connect route is disabled for model connections", async () => {
    useTempSharedDb();

    const homeDir = mkdtempSync(join(tmpdir(), "skillharbor-home-"));
    tempDirs.push(homeDir);
    mkdirSync(join(homeDir, ".codex"), { recursive: true });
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
    writeFileSync(
      join(homeDir, ".codex", "auth.json"),
      JSON.stringify({
        email: "demo@example.com",
        tokens: {
          access_token: accessToken,
          refresh_token: "session-refresh-token"
        }
      })
    );
    process.env.HOME = homeDir;

    const response = await connectCodexSession();

    expect(response.status).toBe(410);
    expect(getSharedDatabase().listLlmConnections()).toHaveLength(0);
  });

  test("api key route persists an explicit api key connection", async () => {
    useTempSharedDb();

    const response = await saveApiKeyConnection(
      new Request("http://localhost/api/llm/connection/api-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: "sk-demo",
          accountLabel: "Primary OpenAI Key"
        })
      })
    );

    expect(response.status).toBe(200);
    expect(getSharedDatabase().listLlmConnections()[0]?.authType).toBe("api-key");
    expect(getSharedDatabase().listLlmConnections()[0]?.accountLabel).toBe("Primary OpenAI Key");
  });
});
