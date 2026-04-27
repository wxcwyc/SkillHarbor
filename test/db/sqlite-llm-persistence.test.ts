import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, test } from "vitest";

import {
  createSqliteDatabase,
  type Database,
  makeLlmAuthSession,
  makeLlmConnection
} from "../../src/db/client";
import {
  clearSharedDatabaseForTests,
  DEFAULT_SHARED_DB_PATH,
  getSharedDatabase
} from "../../src/db/shared";

const tempDirs: string[] = [];

function makeTempDbPath() {
  const dir = mkdtempSync(join(tmpdir(), "skillharbor-sqlite-"));
  tempDirs.push(dir);
  return join(dir, "skillharbor.sqlite");
}

afterEach(() => {
  clearSharedDatabaseForTests();
  delete process.env.SKILLHARBOR_DB_PATH;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function seedSession(db: Database) {
  const session = makeLlmAuthSession({
    authType: "codex-oauth",
    state: "missing",
    verificationUrl: "https://auth.openai.com/verify",
    oauthState: "oauth_state_123",
    codeVerifier: "verifier_123",
    redirectUri: "http://127.0.0.1:1455/auth/callback",
    mode: "manual-paste"
  });

  db.insertLlmAuthSession(session);
  return session;
}

function seedConnection(db: Database) {
  const connection = makeLlmConnection({
    authType: "codex-oauth",
    accountLabel: "browser-login",
    state: "connected",
    accessToken: "access_123",
    refreshToken: "refresh_123",
    expiresAt: "2026-03-13T00:00:00.000Z",
    scopes: ["model:read"]
  });

  db.upsertLlmConnection(connection);
  return connection;
}

describe("sqlite llm persistence", () => {
  test("persists llm auth sessions across database instances", () => {
    const dbPath = makeTempDbPath();
    const first = createSqliteDatabase(dbPath);
    const session = seedSession(first);

    const second = createSqliteDatabase(dbPath);
    const stored = second.listLlmAuthSessions();

    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(session.id);
    expect(stored[0]?.oauthState).toBe("oauth_state_123");
    expect(stored[0]?.codeVerifier).toBe("verifier_123");
  });

  test("consumeLlmAuthSession removes persisted rows", () => {
    const dbPath = makeTempDbPath();
    const first = createSqliteDatabase(dbPath);
    const session = seedSession(first);

    const second = createSqliteDatabase(dbPath);
    expect(second.consumeLlmAuthSession(session.id)?.id).toBe(session.id);

    const third = createSqliteDatabase(dbPath);
    expect(third.listLlmAuthSessions()).toHaveLength(0);
  });

  test("persists llm connections across database instances", () => {
    const dbPath = makeTempDbPath();
    const first = createSqliteDatabase(dbPath);
    const connection = seedConnection(first);

    const second = createSqliteDatabase(dbPath);
    const stored = second.listLlmConnections();

    expect(stored).toHaveLength(1);
    expect(stored[0]?.id).toBe(connection.id);
    expect(stored[0]?.authType).toBe("codex-oauth");
    expect(stored[0]?.scopes).toEqual(["model:read"]);
  });

  test("updateLlmConnection updates persisted state", () => {
    const dbPath = makeTempDbPath();
    const first = createSqliteDatabase(dbPath);
    const connection = seedConnection(first);

    first.updateLlmConnection(connection.id, {
      state: "expired",
      lastError: "token expired",
      updatedAt: "2026-03-14T00:00:00.000Z",
      expiresAt: "2026-03-14T00:00:00.000Z"
    });

    const second = createSqliteDatabase(dbPath);
    const stored = second.listLlmConnections()[0];

    expect(stored?.state).toBe("expired");
    expect(stored?.lastError).toBe("token expired");
    expect(stored?.updatedAt).toBe("2026-03-14T00:00:00.000Z");
    expect(stored?.expiresAt).toBe("2026-03-14T00:00:00.000Z");
  });

  test("getSharedDatabase reuses one logical sqlite store in-process", () => {
    process.env.SKILLHARBOR_DB_PATH = makeTempDbPath();
    clearSharedDatabaseForTests();

    const first = getSharedDatabase();
    const session = seedSession(first);
    const second = getSharedDatabase();

    expect(second.listLlmAuthSessions()).toHaveLength(1);
    expect(second.listLlmAuthSessions()[0]?.id).toBe(session.id);
  });

  test("shared database path defaults to a project-local sqlite file", () => {
    expect(DEFAULT_SHARED_DB_PATH.endsWith(".data/skillharbor.sqlite")).toBe(true);
  });

  test("vitest workers get isolated default shared database paths when no override is provided", async () => {
    const originalWorkerId = process.env.VITEST_WORKER_ID;
    const workerA = `7-${Date.now()}`;
    const workerB = `8-${Date.now()}`;

    try {
      delete process.env.SKILLHARBOR_DB_PATH;
      process.env.VITEST_WORKER_ID = workerA;
      clearSharedDatabaseForTests();

      const sharedModule = await import("../../src/db/shared");
      const firstDb = sharedModule.getSharedDatabase();

      firstDb.insertLlmAuthSession(
        makeLlmAuthSession({
          authType: "codex-oauth",
          state: "missing",
          verificationUrl: "https://auth.openai.com/verify"
        })
      );

      expect(sharedModule.getSharedDatabase().listLlmAuthSessions()).toHaveLength(1);

      process.env.VITEST_WORKER_ID = workerB;
      clearSharedDatabaseForTests();

      const secondDb = sharedModule.getSharedDatabase();
      expect(secondDb.listLlmAuthSessions()).toHaveLength(0);
    } finally {
      if (originalWorkerId === undefined) {
        delete process.env.VITEST_WORKER_ID;
      } else {
        process.env.VITEST_WORKER_ID = originalWorkerId;
      }
      clearSharedDatabaseForTests();
    }
  });
});
