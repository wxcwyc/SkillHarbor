import type { MemoryDatabase } from "../../db/client";
import {
  createAuthSession,
  getConnectionById,
  makeAuthSession,
  makeStoredConnection,
  saveConnection,
  updateConnectionState
} from "./store";
import type { LlmAuthSession } from "./types";

export type StartDeviceFlowInput = {
  provider?: string;
  verificationUrl: string;
  expiresAt?: string;
};

export type CompleteDeviceFlowInput = {
  accessToken: string;
  refreshToken?: string;
  accountLabel: string;
  expiresAt?: string;
};

export type RefreshDeviceFlowResult = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
};

export function startDeviceFlowSession(
  db: MemoryDatabase,
  input: StartDeviceFlowInput
) {
  const session = makeAuthSession({
    provider: input.provider ?? "openai",
    authType: "codex-oauth",
    state: "missing",
    verificationUrl: input.verificationUrl,
    expiresAt: input.expiresAt
  });

  createAuthSession(db, session);
  return session;
}

export function completeDeviceFlowSession(
  db: MemoryDatabase,
  sessionId: string,
  input: CompleteDeviceFlowInput
) {
  const session = db.listLlmAuthSessions().find((record) => record.id === sessionId);
  if (!session) {
    return null;
  }

  session.state = "connected";
  session.updatedAt = new Date().toISOString();

  saveConnection(
    db,
    makeStoredConnection({
      provider: session.provider,
      authType: "codex-oauth",
      accountLabel: input.accountLabel,
      accessToken: input.accessToken,
      refreshToken: input.refreshToken,
      expiresAt: input.expiresAt
    })
  );

  return session;
}

export function pollDeviceFlowSession(db: MemoryDatabase, sessionId: string) {
  const session = db.listLlmAuthSessions().find((record) => record.id === sessionId);
  if (!session) {
    return {
      completed: false,
      state: "reauth_required" as const
    };
  }

  if (session.expiresAt && new Date(session.expiresAt).getTime() < Date.now()) {
    session.state = "reauth_required";
    session.updatedAt = new Date().toISOString();
  }

  return {
    id: session.id,
    verificationUrl: session.verificationUrl,
    state: session.state,
    completed: session.state === "connected"
  };
}

export function serializeDeviceFlowSession(session: LlmAuthSession) {
  return {
    id: session.id,
    provider: session.provider,
    authType: session.authType,
    state: session.state,
    verificationUrl: session.verificationUrl,
    expiresAt: session.expiresAt
  };
}

export async function refreshDeviceFlowConnection(
  db: MemoryDatabase,
  connectionId: string,
  refresh: () => Promise<RefreshDeviceFlowResult>
) {
  const existing = getConnectionById(db, connectionId);
  if (!existing) {
    return null;
  }

  try {
    const refreshed = await refresh();
    const updated = {
      ...existing,
      state: "connected" as const,
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken ?? existing.refreshToken,
      expiresAt: refreshed.expiresAt,
      lastError: undefined
    };

    saveConnection(db, updated);
    return getConnectionById(db, connectionId);
  } catch (error) {
    updateConnectionState(
      db,
      connectionId,
      "reauth_required",
      error instanceof Error ? error.message : "refresh failed"
    );
    return getConnectionById(db, connectionId);
  }
}
