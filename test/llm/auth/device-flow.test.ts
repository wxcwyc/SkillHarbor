import { describe, expect, test } from "vitest";

import { createMemoryDatabase } from "../../../src/db/client";
import {
  completeDeviceFlowSession,
  pollDeviceFlowSession,
  startDeviceFlowSession
} from "../../../src/llm/auth/device-flow";

describe("device flow auth", () => {
  test("start creates an auth session with a verification url", () => {
    const db = createMemoryDatabase();

    const started = startDeviceFlowSession(db, {
      provider: "openai",
      verificationUrl: "https://example.com/verify"
    });

    expect(started.state).toBe("missing");
    expect(started.verificationUrl).toBe("https://example.com/verify");
    expect(db.listLlmAuthSessions()).toHaveLength(1);
  });

  test("poll returns pending before approval", () => {
    const db = createMemoryDatabase();
    const started = startDeviceFlowSession(db, {
      provider: "openai",
      verificationUrl: "https://example.com/verify"
    });

    const polled = pollDeviceFlowSession(db, started.id);

    expect(polled.state).toBe("missing");
    expect(polled.completed).toBe(false);
  });

  test("poll stores a connection after approval", () => {
    const db = createMemoryDatabase();
    const started = startDeviceFlowSession(db, {
      provider: "openai",
      verificationUrl: "https://example.com/verify"
    });

    completeDeviceFlowSession(db, started.id, {
      accessToken: "device-access-token",
      refreshToken: "device-refresh-token",
      accountLabel: "browser-login"
    });

    const polled = pollDeviceFlowSession(db, started.id);

    expect(polled.state).toBe("connected");
    expect(polled.completed).toBe(true);
    expect(db.listLlmConnections()).toHaveLength(1);
    expect(db.listLlmConnections()[0]?.authType).toBe("codex-oauth");
  });

  test("expired sessions return reauth_required", () => {
    const db = createMemoryDatabase();
    const started = startDeviceFlowSession(db, {
      provider: "openai",
      verificationUrl: "https://example.com/verify",
      expiresAt: "2020-01-01T00:00:00.000Z"
    });

    const polled = pollDeviceFlowSession(db, started.id);

    expect(polled.state).toBe("reauth_required");
    expect(polled.completed).toBe(false);
  });
});
