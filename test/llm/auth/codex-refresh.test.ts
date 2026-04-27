import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { afterEach, describe, expect, test, vi } from "vitest";

import { createMemoryDatabase } from "../../../src/db/client";
import {
  refreshCodexOAuthConnection
} from "../../../src/llm/auth/codex-oauth";
import {
  refreshCodexSessionConnection
} from "../../../src/llm/auth/codex-session";
import { resolveConnection } from "../../../src/llm/auth/resolve-connection";
import { makeStoredConnection, saveConnection } from "../../../src/llm/auth/store";

const tempDirs: string[] = [];
const originalFetch = global.fetch;

function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), "skillharbor-codex-refresh-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("codex auth refresh", () => {
  test("refreshes an expired codex-session auth file", async () => {
    const dir = makeTempDir();
    const authPath = join(dir, "auth.json");

    const expiredToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_old"
          }
        })
      ).toString("base64url"),
      "sig"
    ].join(".");

    const refreshedToken = [
      "header",
      Buffer.from(
        JSON.stringify({
          "https://api.openai.com/auth": {
            chatgpt_account_id: "acct_new"
          }
        })
      ).toString("base64url"),
      "sig"
    ].join(".");

    writeFileSync(
      authPath,
      JSON.stringify({
        tokens: {
          access_token: expiredToken,
          refresh_token: "refresh-token"
        }
      })
    );

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: refreshedToken,
        refresh_token: "new-refresh-token"
      })
    }) as typeof fetch;

    const refreshed = await refreshCodexSessionConnection({
      authFilePath: authPath
    });

    expect(refreshed?.state).toBe("connected");
    expect(refreshed?.headers.Authorization).toBe(`Bearer ${refreshedToken}`);
    expect(refreshed?.headers["chatgpt-account-id"]).toBe("acct_new");
  });

  test("resolver can use a refreshed codex-oauth connection", async () => {
    const db = createMemoryDatabase();
    const refreshedToken = [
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
    const connection = makeStoredConnection({
      authType: "codex-oauth",
      accountLabel: "acct_oauth",
      state: "expired",
      refreshToken: "refresh-token"
    });

    saveConnection(db, connection);

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        access_token: refreshedToken,
        refresh_token: "new-refresh-token",
        expires_in: 3600
      })
    }) as typeof fetch;

    await refreshCodexOAuthConnection(db, connection.id);

    const resolved = resolveConnection(db);

    expect(resolved?.authType).toBe("codex-oauth");
    expect(resolved?.headers.Authorization).toBe(`Bearer ${refreshedToken}`);
    expect(resolved?.baseUrl).toBe("https://chatgpt.com/backend-api/codex/responses");
  });
});
