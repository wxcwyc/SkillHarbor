import { describe, expect, test } from "vitest";

import { createMemoryDatabase } from "../../../src/db/client";
import {
  refreshDeviceFlowConnection
} from "../../../src/llm/auth/device-flow";
import { makeStoredConnection, saveConnection } from "../../../src/llm/auth/store";

describe("llm auth refresh", () => {
  test("refreshes an expired codex-oauth connection when refresh succeeds", async () => {
    const db = createMemoryDatabase();
    const connection = makeStoredConnection({
      authType: "codex-oauth",
      accountLabel: "browser-login",
      state: "expired",
      refreshToken: "refresh-token"
    });

    saveConnection(db, connection);

    const refreshed = await refreshDeviceFlowConnection(
      db,
      connection.id,
      async () => ({
        accessToken: "new-access-token",
        refreshToken: "new-refresh-token"
      })
    );

    expect(refreshed?.state).toBe("connected");
    expect(db.listLlmConnections()[0]?.state).toBe("connected");
  });

  test("marks connection reauth_required when refresh fails", async () => {
    const db = createMemoryDatabase();
    const connection = makeStoredConnection({
      authType: "codex-oauth",
      accountLabel: "browser-login",
      state: "expired",
      refreshToken: "refresh-token"
    });

    saveConnection(db, connection);

    const refreshed = await refreshDeviceFlowConnection(
      db,
      connection.id,
      async () => {
        throw new Error("refresh failed");
      }
    );

    expect(refreshed?.state).toBe("reauth_required");
    expect(refreshed?.lastError).toContain("refresh failed");
  });
});
