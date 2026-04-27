import type { MemoryDatabase } from "../../db/client";
import type {
  LlmAuthSession,
  LlmConnectionState,
  ResolvedLlmConnection,
  StoredLlmConnection
} from "./types";

function nowIso() {
  return new Date().toISOString();
}

function makeId(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

const AUTH_PRIORITY = ["codex-oauth", "api-key", "codex-session"] as const;

function compareAuthPriority<
  T extends {
    authType: SafeConnection["authType"];
  }
>(left: T, right: T) {
  return AUTH_PRIORITY.indexOf(left.authType) - AUTH_PRIORITY.indexOf(right.authType);
}

export type SafeConnection = {
  id: string;
  provider: string;
  authType: "codex-session" | "codex-oauth" | "api-key";
  accountLabel: string;
  state: "connected" | "expired" | "reauth_required" | "missing";
  scopes: string[];
  createdAt: string;
  updatedAt: string;
  lastError?: string;
  origin: "saved" | "detected";
};

export function isSupportedModelConnectionAuthType(authType: SafeConnection["authType"]) {
  return authType !== "codex-session";
}

export function makeStoredConnection(
  input: Partial<StoredLlmConnection> &
    Pick<StoredLlmConnection, "authType" | "accountLabel">
): StoredLlmConnection {
  const timestamp = nowIso();

  return {
    id: input.id ?? makeId("llm_conn"),
    provider: input.provider ?? "openai",
    authType: input.authType,
    accountLabel: input.accountLabel,
    state: input.state ?? "connected",
    accessToken: input.accessToken ?? "access-token",
    refreshToken: input.refreshToken,
    expiresAt: input.expiresAt,
    scopes: input.scopes ?? ["model:read"],
    createdAt: input.createdAt ?? timestamp,
    updatedAt: input.updatedAt ?? timestamp,
    lastError: input.lastError
  };
}

export function makeAuthSession(
  input: Partial<LlmAuthSession> &
    Pick<LlmAuthSession, "authType">
): LlmAuthSession {
  const timestamp = nowIso();

  return {
    id: input.id ?? makeId("llm_session"),
    provider: input.provider ?? "openai",
    authType: input.authType,
    state: input.state ?? "missing",
    verificationUrl: input.verificationUrl,
    code: input.code,
    codeVerifier: input.codeVerifier,
    redirectUri: input.redirectUri,
    mode: input.mode,
    createdAt: input.createdAt ?? timestamp,
    updatedAt: input.updatedAt ?? timestamp,
    expiresAt: input.expiresAt,
    oauthState: input.oauthState
  };
}

export function saveConnection(
  db: MemoryDatabase,
  connection: StoredLlmConnection
) {
  db.upsertLlmConnection({
    ...connection,
    updatedAt: nowIso()
  });
}

export function getEffectiveConnectionState(
  connection: Pick<StoredLlmConnection, "state" | "expiresAt">
): LlmConnectionState {
  if (
    connection.state === "connected" &&
    connection.expiresAt &&
    new Date(connection.expiresAt).getTime() <= Date.now()
  ) {
    return "expired";
  }

  return connection.state;
}

export function listConnectionsForUi(db: MemoryDatabase) {
  return db
    .listLlmConnections()
    .map(({ accessToken, refreshToken, ...safe }) => ({
      ...safe,
      state: getEffectiveConnectionState(safe),
      origin: "saved"
    })) as SafeConnection[];
}

export function makeDetectedConnectionUi(input: {
  authType: SafeConnection["authType"];
  state: SafeConnection["state"];
  provider?: string;
  accountLabel: string;
  lastError?: string;
}): SafeConnection {
  const timestamp = nowIso();

  return {
    id: `detected_${input.authType}`,
    provider: input.provider ?? "openai",
    authType: input.authType,
    accountLabel: input.accountLabel,
    state: input.state,
    scopes: ["model:read"],
    createdAt: timestamp,
    updatedAt: timestamp,
    lastError: input.lastError,
    origin: "detected"
  };
}

export function mergeConnectionsForUi(
  stored: SafeConnection[],
  detected: SafeConnection[]
) {
  const merged = new Map<SafeConnection["authType"], SafeConnection>();

  for (const connection of stored) {
    merged.set(connection.authType, connection);
  }

  for (const connection of detected) {
    const existing = merged.get(connection.authType);
    if (!existing || connection.state === "connected") {
      merged.set(connection.authType, connection);
    }
  }

  return [...merged.values()]
    .filter((connection) => isSupportedModelConnectionAuthType(connection.authType))
    .sort(compareAuthPriority);
}

export function getStoredConnectionsByPriority(db: MemoryDatabase) {
  return db
    .listLlmConnections()
    .filter((connection) => isSupportedModelConnectionAuthType(connection.authType))
    .sort(compareAuthPriority);
}

export function getPreferredConnection(db: MemoryDatabase) {
  const active = db
    .listLlmConnections()
    .filter(
      (connection) =>
        isSupportedModelConnectionAuthType(connection.authType) &&
        getEffectiveConnectionState(connection) === "connected"
    );

  return active.sort(compareAuthPriority)[0] ?? null;
}

export function updateConnectionState(
  db: MemoryDatabase,
  id: string,
  state: LlmConnectionState,
  lastError?: string
) {
  return db.updateLlmConnection(id, {
    state,
    lastError,
    updatedAt: nowIso()
  });
}

export function createAuthSession(db: MemoryDatabase, session: LlmAuthSession) {
  db.insertLlmAuthSession(session);
}

export function getConnectionById(db: MemoryDatabase, id: string) {
  return db.listLlmConnections().find((connection) => connection.id === id) ?? null;
}

export function saveResolvedConnection(
  db: MemoryDatabase,
  input: Pick<ResolvedLlmConnection, "provider" | "authType" | "state" | "lastError"> & {
    accountLabel: string;
    accessToken: string;
    refreshToken?: string;
    scopes?: string[];
  }
) {
  const existing = db
    .listLlmConnections()
    .find((connection) => connection.authType === input.authType);
  const timestamp = nowIso();

  saveConnection(
    db,
    makeStoredConnection({
      id: existing?.id,
      provider: input.provider,
      authType: input.authType,
      accountLabel: input.accountLabel,
      state: input.state,
      accessToken: input.accessToken,
      refreshToken: input.refreshToken,
      scopes: input.scopes ?? existing?.scopes ?? ["model:read"],
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
      lastError: input.lastError
    })
  );
}
