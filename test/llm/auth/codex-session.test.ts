import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { afterEach, describe, expect, test } from "vitest";

import {
  makeDetectedConnectionUi,
  makeStoredConnection,
  mergeConnectionsForUi,
  saveConnection
} from "../../../src/llm/auth/store";
import {
  readCodexSessionSnapshot,
  resolveCodexSessionConnection
} from "../../../src/llm/auth/codex-session";
import { resolveConnection } from "../../../src/llm/auth/resolve-connection";
import { createMemoryDatabase } from "../../../src/db/client";

const tempDirs: string[] = [];

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), "skillharbor-codex-auth-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("codex session auth", () => {
  test("detects a valid codex auth file", () => {
    const dir = makeTempDir();
    const authPath = join(dir, "auth.json");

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
      authPath,
      JSON.stringify({
        tokens: {
          access_token: accessToken,
          refresh_token: "session-refresh-token",
          account_id: "acct_123"
        }
      })
    );

    const resolved = resolveCodexSessionConnection({
      authFilePath: authPath
    });

    expect(resolved.authType).toBe("codex-session");
    expect(resolved.state).toBe("connected");
    expect(resolved.headers.Authorization).toBe(`Bearer ${accessToken}`);
    expect(resolved.headers["chatgpt-account-id"]).toBe("acct_123");
    expect(resolved.baseUrl).toBe("https://chatgpt.com/backend-api/codex/responses");
  });

  test("returns missing when no codex auth file is present", () => {
    const resolved = resolveCodexSessionConnection({
      authFilePath: join(makeTempDir(), "missing-auth.json")
    });

    expect(resolved.state).toBe("missing");
    expect(resolved.authType).toBe("codex-session");
  });

  test("returns reauth_required for malformed auth metadata", () => {
    const dir = makeTempDir();
    const authPath = join(dir, "auth.json");

    writeFileSync(authPath, JSON.stringify({ tokens: {} }));

    const resolved = resolveCodexSessionConnection({
      authFilePath: authPath
    });

    expect(resolved.state).toBe("reauth_required");
    expect(resolved.lastError).toContain("access_token");
  });

  test("prefers an explicit saved codex oauth connection over detected codex session", () => {
    const dir = makeTempDir();
    const authPath = join(dir, "auth.json");
    const db = createMemoryDatabase();

    const sessionToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_session"
          }
        })
      ).toString("base64url"),
      "sig"
    ].join(".");

    const oauthToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_oauth"
          }
        })
      ).toString("base64url"),
      "sig"
    ].join(".");

    writeFileSync(
      authPath,
      JSON.stringify({
        tokens: {
          access_token: sessionToken
        }
      })
    );

    saveConnection(
      db,
      makeStoredConnection({
        authType: "codex-oauth",
        accountLabel: "acct_oauth",
        accessToken: oauthToken
      })
    );

    const resolved = resolveConnection(db, {
      codexAuthFilePath: authPath
    });

    expect(resolved?.authType).toBe("codex-oauth");
    expect(resolved?.state).toBe("connected");
  });

  test("reads account label and refresh token from codex auth file", () => {
    const dir = makeTempDir();
    const authPath = join(dir, "auth.json");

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
      authPath,
      JSON.stringify({
        email: "demo@example.com",
        tokens: {
          access_token: accessToken,
          refresh_token: "session-refresh-token"
        }
      })
    );

    const snapshot = readCodexSessionSnapshot({
      authFilePath: authPath
    });

    expect(snapshot.accountLabel).toBe("demo@example.com");
    expect(snapshot.refreshToken).toBe("session-refresh-token");
    expect(snapshot.accountId).toBe("acct_123");
  });

  test("prefers detected codex session in ui merge", () => {
    const db = createMemoryDatabase();

    saveConnection(
      db,
      makeStoredConnection({
        authType: "codex-session",
        accountLabel: "stale-db-connection",
        state: "reauth_required"
      })
    );

    const merged = mergeConnectionsForUi(
      db.listLlmConnections().map(({ accessToken, refreshToken, ...safe }) => ({
        ...safe,
        origin: "saved" as const
      })),
      [
        makeDetectedConnectionUi({
          authType: "codex-session",
          state: "connected",
          accountLabel: "本机 Codex 会话"
        })
      ]
    );

    expect(merged).toHaveLength(1);
    expect(merged[0]?.origin).toBe("detected");
    expect(merged[0]?.state).toBe("connected");
  });
});
