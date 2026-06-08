import { createHash, randomBytes } from "node:crypto";
import type { MemoryDatabase } from "../../db/client";
import {
  createAuthSession,
  getConnectionById,
  makeAuthSession,
  makeStoredConnection,
  saveConnection,
  updateConnectionState
} from "./store";

export const OPENAI_CODEX_CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann";
export const OPENAI_CODEX_REDIRECT_URI = "http://localhost:1455/auth/callback";
export const OPENAI_CODEX_SCOPE = "openid profile email offline_access";
export const OPENAI_CODEX_BASE_URL = "https://chatgpt.com/backend-api/codex/responses";

function base64Url(buffer: Buffer) {
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function createCodexOAuthPkcePair() {
  const codeVerifier = base64Url(randomBytes(48));
  const codeChallenge = base64Url(
    createHash("sha256").update(codeVerifier).digest()
  );
  const state = base64Url(randomBytes(24));

  return {
    codeVerifier,
    codeChallenge,
    state
  };
}

export function buildCodexOAuthAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  originator?: string;
}) {
  const url = new URL("https://auth.openai.com/oauth/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", OPENAI_CODEX_SCOPE);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", input.state);
  url.searchParams.set("id_token_add_organizations", "true");
  url.searchParams.set("codex_cli_simplified_flow", "true");
  url.searchParams.set("originator", input.originator ?? "pi");

  return url.toString();
}

export function parseCodexOAuthRedirect(redirectUrl: string) {
  const parsed = new URL(redirectUrl);
  const code = parsed.searchParams.get("code");
  const state = parsed.searchParams.get("state");

  if (!code) {
    throw new Error("Redirect URL is missing code");
  }
  if (!state) {
    throw new Error("Redirect URL is missing state");
  }

  return { code, state };
}

export function extractChatGptAccountId(accessToken: string) {
  try {
    const parts = accessToken.split(".");
    if (parts.length !== 3) {
      throw new Error("Invalid token");
    }

    const payload = JSON.parse(Buffer.from(parts[1] ?? "", "base64url").toString("utf8")) as {
      ["https://api.openai.com/auth"]?: {
        chatgpt_account_id?: string;
      };
    };

    const accountId = payload["https://api.openai.com/auth"]?.chatgpt_account_id;
    if (!accountId) {
      throw new Error("No account ID in token");
    }

    return accountId;
  } catch {
    throw new Error("Failed to extract accountId from token");
  }
}

export function startCodexOAuthSession(
  db: MemoryDatabase,
  input: {
    clientId?: string;
    redirectUri?: string;
    mode: "local-callback" | "manual-paste";
    originator?: string;
  }
) {
  const pkce = createCodexOAuthPkcePair();
  const session = makeAuthSession({
    authType: "codex-oauth",
    provider: "openai",
    state: "missing",
    oauthState: pkce.state,
    codeVerifier: pkce.codeVerifier,
    redirectUri: input.redirectUri ?? OPENAI_CODEX_REDIRECT_URI,
    mode: input.mode
  });

  createAuthSession(db, session);

  return {
    session,
    authorizeUrl: buildCodexOAuthAuthorizeUrl({
      clientId: input.clientId ?? OPENAI_CODEX_CLIENT_ID,
      redirectUri: input.redirectUri ?? OPENAI_CODEX_REDIRECT_URI,
      codeChallenge: pkce.codeChallenge,
      state: pkce.state,
      originator: input.originator
    })
  };
}

async function readOauthTokenError(response: Response) {
  const text = await response.text();
  if (!text) {
    return `Token exchange failed with ${response.status}`;
  }

  try {
    const payload = JSON.parse(text) as {
      error?: string;
      error_description?: string;
      message?: string;
    };
    const detail =
      payload.error_description?.trim() ||
      payload.message?.trim() ||
      payload.error?.trim();

    if (response.status === 400) {
      return detail
        ? `Token exchange failed with 400: ${detail}`
        : "Token exchange failed with 400: authorization code is invalid, expired, or already used";
    }

    return detail
      ? `Token exchange failed with ${response.status}: ${detail}`
      : `Token exchange failed with ${response.status}`;
  } catch {
    if (response.status === 400) {
      return `Token exchange failed with 400: ${text}`;
    }

    return `Token exchange failed with ${response.status}: ${text}`;
  }
}

export function completeCodexOAuthSessionFromRedirect(
  db: MemoryDatabase,
  sessionId: string,
  redirectUrl: string
) {
  const session = db.consumeLlmAuthSession(sessionId);
  if (!session) {
    throw new Error("OAuth session not found");
  }

  const parsed = parseCodexOAuthRedirect(redirectUrl);
  if (parsed.state !== session.oauthState) {
    throw new Error("OAuth state mismatch");
  }

  const completedSession = {
    ...session,
    code: parsed.code,
    state: "connected" as const,
    updatedAt: new Date().toISOString()
  };

  db.insertLlmAuthSession(completedSession);

  return completedSession;
}

export async function exchangeCodexOAuthCode(
  db: MemoryDatabase,
  sessionId: string,
  options: {
    clientId?: string;
    tokenEndpoint?: string;
  } = {}
) {
  const session = db.listLlmAuthSessions().find((record) => record.id === sessionId);
  if (!session) {
    throw new Error("OAuth session not found");
  }
  if (!session.code) {
    throw new Error("OAuth session is missing authorization code");
  }
  if (!session.codeVerifier) {
    throw new Error("OAuth session is missing code verifier");
  }
  if (!session.redirectUri) {
    throw new Error("OAuth session is missing redirect uri");
  }

  const response = await fetch(
    options.tokenEndpoint ?? "https://auth.openai.com/oauth/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: options.clientId ?? OPENAI_CODEX_CLIENT_ID,
        code: session.code,
        code_verifier: session.codeVerifier,
        redirect_uri: session.redirectUri
      })
    }
  );

  if (!response.ok) {
    throw new Error(await readOauthTokenError(response));
  }

  const payload = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    account_id?: string;
  };

  if (!payload.access_token) {
    throw new Error("Token exchange returned no access_token");
  }

  const accountId = payload.account_id ?? extractChatGptAccountId(payload.access_token);

  const expiresAt =
    typeof payload.expires_in === "number"
      ? new Date(Date.now() + payload.expires_in * 1000).toISOString()
      : undefined;

  const connection = makeStoredConnection({
    provider: "openai",
    authType: "codex-oauth",
    accountLabel: accountId,
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt,
    scopes: [OPENAI_CODEX_SCOPE]
  });

  saveConnection(db, connection);
  return connection;
}

export async function refreshCodexOAuthConnection(
  db: MemoryDatabase,
  connectionId: string,
  options: {
    clientId?: string;
    tokenEndpoint?: string;
  } = {}
) {
  const connection = getConnectionById(db, connectionId);
  if (!connection) {
    throw new Error("OAuth connection not found");
  }
  if (!connection.refreshToken) {
    throw new Error("OAuth connection is missing refresh token");
  }

  const response = await fetch(
    options.tokenEndpoint ?? "https://auth.openai.com/oauth/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: options.clientId ?? OPENAI_CODEX_CLIENT_ID,
        refresh_token: connection.refreshToken
      })
    }
  );

  if (!response.ok) {
    updateConnectionState(db, connectionId, "reauth_required", `refresh failed: ${response.status}`);
    throw new Error(`OAuth refresh failed with ${response.status}`);
  }

  const payload = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    account_id?: string;
  };

  if (!payload.access_token) {
    updateConnectionState(db, connectionId, "reauth_required", "refresh failed");
    throw new Error("OAuth refresh returned no access_token");
  }

  const accountId = payload.account_id ?? extractChatGptAccountId(payload.access_token);

  const refreshed = {
    ...connection,
    state: "connected" as const,
    accountLabel: accountId,
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token ?? connection.refreshToken,
    expiresAt:
      typeof payload.expires_in === "number"
        ? new Date(Date.now() + payload.expires_in * 1000).toISOString()
        : connection.expiresAt,
    lastError: undefined
  };

  saveConnection(db, refreshed);
  return getConnectionById(db, connectionId);
}
