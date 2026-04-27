import type { Database } from "../../db/client";
import { refreshCodexOAuthConnection } from "./codex-oauth";
import {
  getEffectiveConnectionState,
  getStoredConnectionsByPriority,
  updateConnectionState
} from "./store";

export async function refreshPreferredConnectionIfNeeded(db: Database) {
  const preferred = getStoredConnectionsByPriority(db)[0];
  if (!preferred) {
    return null;
  }

  const effectiveState = getEffectiveConnectionState(preferred);
  if (preferred.authType !== "codex-oauth" || effectiveState !== "expired") {
    return preferred;
  }

  if (!preferred.refreshToken) {
    updateConnectionState(
      db,
      preferred.id,
      "reauth_required",
      "OAuth connection is expired and missing refresh token"
    );
    return db.listLlmConnections().find((connection) => connection.id === preferred.id) ?? null;
  }

  try {
    return await refreshCodexOAuthConnection(db, preferred.id);
  } catch {
    return db.listLlmConnections().find((connection) => connection.id === preferred.id) ?? null;
  }
}

export async function forceRefreshPreferredCodexOAuthConnection(db: Database) {
  const preferred = getStoredConnectionsByPriority(db)[0];
  if (!preferred || preferred.authType !== "codex-oauth") {
    return preferred ?? null;
  }

  if (!preferred.refreshToken) {
    updateConnectionState(
      db,
      preferred.id,
      "reauth_required",
      "OAuth connection is missing refresh token"
    );
    return db.listLlmConnections().find((connection) => connection.id === preferred.id) ?? null;
  }

  try {
    return await refreshCodexOAuthConnection(db, preferred.id);
  } catch {
    return db.listLlmConnections().find((connection) => connection.id === preferred.id) ?? null;
  }
}
