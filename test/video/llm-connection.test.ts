import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, test } from "vitest";

import { makeLlmConnection } from "../../src/db/client";
import { clearSharedDatabaseForTests, getSharedDatabase } from "../../src/db/shared";
import { resolveVideoOpsLlmConnection } from "../../src/video/llm-connection";
import { OPENAI_CODEX_BASE_URL } from "../../src/llm/auth/codex-oauth";

let tempDir: string | undefined;
const originalOpenAiBaseUrl = process.env.SKILLHARBOR_OPENAI_BASE_URL;
const originalOpenAiApiKey = process.env.OPENAI_API_KEY;

afterEach(() => {
  clearSharedDatabaseForTests();
  delete process.env.SKILLHARBOR_DB_PATH;
  if (originalOpenAiBaseUrl === undefined) delete process.env.SKILLHARBOR_OPENAI_BASE_URL;
  else process.env.SKILLHARBOR_OPENAI_BASE_URL = originalOpenAiBaseUrl;
  if (originalOpenAiApiKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalOpenAiApiKey;
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  tempDir = undefined;
});

describe("resolveVideoOpsLlmConnection", () => {
  test("uses an API key saved through the shared model connection store", () => {
    tempDir = mkdtempSync(join(tmpdir(), "skillharbor-video-llm-"));
    process.env.SKILLHARBOR_DB_PATH = join(tempDir, "skillharbor.sqlite");
    clearSharedDatabaseForTests();
    getSharedDatabase().upsertLlmConnection(makeLlmConnection({
      authType: "api-key",
      accountLabel: "VideoOps",
      accessToken: "stored-video-api-key",
    }));

    const connection = resolveVideoOpsLlmConnection({ model: "gpt-test" });

    expect(connection).toMatchObject({
      authType: "api-key",
      state: "connected",
      model: "gpt-test",
    });
    expect(connection?.headers.Authorization).toBe("Bearer stored-video-api-key");
  });

  test("does not apply an API-key base URL override to a saved OAuth connection", () => {
    tempDir = mkdtempSync(join(tmpdir(), "skillharbor-video-llm-"));
    process.env.SKILLHARBOR_DB_PATH = join(tempDir, "skillharbor.sqlite");
    process.env.SKILLHARBOR_OPENAI_BASE_URL = "https://gateway.example/v1/responses";
    clearSharedDatabaseForTests();
    getSharedDatabase().upsertLlmConnection(makeLlmConnection({
      authType: "codex-oauth",
      accountLabel: "acct_videoops",
      accessToken: "stored-oauth-token",
    }));

    const connection = resolveVideoOpsLlmConnection();

    expect(connection?.authType).toBe("codex-oauth");
    expect(connection?.baseUrl).toBe(OPENAI_CODEX_BASE_URL);
  });

  test("prefers an explicitly configured environment API key over a stale saved key", () => {
    tempDir = mkdtempSync(join(tmpdir(), "skillharbor-video-llm-"));
    process.env.SKILLHARBOR_DB_PATH = join(tempDir, "skillharbor.sqlite");
    process.env.OPENAI_API_KEY = "current-environment-key";
    clearSharedDatabaseForTests();
    getSharedDatabase().upsertLlmConnection(makeLlmConnection({
      authType: "api-key",
      accountLabel: "Old key",
      accessToken: "stale-saved-key",
    }));

    const connection = resolveVideoOpsLlmConnection();

    expect(connection?.headers.Authorization).toBe("Bearer current-environment-key");
  });
});
