import { randomBytes as nodeRandomBytes } from "node:crypto";

import { decryptSecret, encryptSecret } from "./crypto";
import type { PublishingDatabase } from "./database";
import type {
  YouTubeConnection,
  YouTubeConnectionDefaultPrivacyStatus,
  YouTubeConnectionDefaultScheduleMode,
  YouTubeConnectionErrorCategory,
  YouTubeConnectionSummary,
} from "./types";

const GOOGLE_AUTHORIZATION_ENDPOINT =
  "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";
const YOUTUBE_CHANNELS_ENDPOINT =
  "https://www.googleapis.com/youtube/v3/channels";
const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

export const YOUTUBE_REQUIRED_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
] as const;

const DEFAULT_CONNECTION_PRIVACY_STATUS: YouTubeConnectionDefaultPrivacyStatus =
  "private";
const DEFAULT_CONNECTION_SCHEDULE_MODE: YouTubeConnectionDefaultScheduleMode =
  "immediate";

type RouteCode =
  | "YOUTUBE_OAUTH_NOT_CONFIGURED"
  | "YOUTUBE_OAUTH_STATE_INVALID"
  | "YOUTUBE_OAUTH_STATE_EXPIRED"
  | "YOUTUBE_CHANNEL_NOT_FOUND"
  | "YOUTUBE_REAUTH_REQUIRED"
  | "YOUTUBE_CONNECTION_NOT_FOUND"
  | "YOUTUBE_PROVIDER_QUOTA_EXCEEDED"
  | "YOUTUBE_PROVIDER_ERROR";

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
}

interface ExchangedAuthorizationToken {
  accessToken: string;
  expiresIn: number;
  refreshToken: string | null;
}

type ProviderOperation =
  | "authorization_code"
  | "refresh_token"
  | "youtube_data";

interface YouTubeChannelListResponse {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
    };
  }>;
}

export class YouTubeOAuthError extends Error {
  readonly routeCode: RouteCode;
  readonly status: number;
  readonly category: YouTubeConnectionErrorCategory;

  constructor(
    message: string,
    routeCode: RouteCode,
    status: number,
    category: YouTubeConnectionErrorCategory,
  ) {
    super(message);
    this.name = "YouTubeOAuthError";
    this.routeCode = routeCode;
    this.status = status;
    this.category = category;
  }
}

export interface YouTubeOAuthServiceOptions {
  db: PublishingDatabase;
  fetch: typeof fetch;
  now?: () => Date;
  randomBytes?: (size: number) => Uint8Array;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
}

function routeError(
  message: string,
  routeCode: RouteCode,
  status: number,
  category: YouTubeConnectionErrorCategory = "provider_error",
): YouTubeOAuthError {
  return new YouTubeOAuthError(message, routeCode, status, category);
}

function randomToken(randomBytes: (size: number) => Uint8Array, size: number): string {
  return Buffer.from(randomBytes(size)).toString("base64url");
}

function nowIso(now: () => Date): string {
  return now().toISOString();
}

function expiryIso(now: () => Date, expiresInSeconds: number): string {
  return new Date(now().getTime() + expiresInSeconds * 1000).toISOString();
}

function requireConfig(options: YouTubeOAuthServiceOptions): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} {
  const clientId = options.clientId?.trim();
  const clientSecret = options.clientSecret?.trim();
  const redirectUri = options.redirectUri?.trim();

  if (!clientId || !clientSecret || !redirectUri) {
    throw routeError(
      "YouTube OAuth is not configured",
      "YOUTUBE_OAUTH_NOT_CONFIGURED",
      500,
    );
  }

  return { clientId, clientSecret, redirectUri };
}

function normalizeScopes(scopeText: string | undefined): string[] {
  return [...new Set((scopeText ?? "").split(/\s+/).filter(Boolean))];
}

function assertRequiredScopes(scopeText: string | undefined): void {
  if (scopeText === undefined) {
    return;
  }
  const granted = normalizeScopes(scopeText);
  if (YOUTUBE_REQUIRED_SCOPES.some((scope) => !granted.includes(scope))) {
    throw routeError(
      "YouTube OAuth provider returned unexpected scopes",
      "YOUTUBE_PROVIDER_ERROR",
      502,
    );
  }
}

function toConnectionSummary(connection: YouTubeConnection): YouTubeConnectionSummary {
  return {
    id: connection.id,
    channelId: connection.channelId,
    channelTitle: connection.channelTitle,
    scopes: [...connection.scopes],
    status: connection.status,
    hasRefreshToken: connection.encryptedRefreshToken !== null,
    lastValidatedAt: connection.lastValidatedAt,
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt,
    defaultPrivacyStatus:
      connection.defaultPrivacyStatus ?? DEFAULT_CONNECTION_PRIVACY_STATUS,
    defaultScheduleMode:
      connection.defaultScheduleMode ?? DEFAULT_CONNECTION_SCHEDULE_MODE,
  };
}

function inferProviderCategory(
  responseStatus: number,
  payload: Record<string, unknown> | null,
  operation: ProviderOperation,
): {
  routeCode: RouteCode;
  status: number;
  category: YouTubeConnectionErrorCategory;
  message: string;
} {
  const nestedError =
    typeof payload?.error === "object" && payload.error !== null
      ? (payload.error as Record<string, unknown>)
      : null;
  const errorCode = typeof payload?.error === "string" ? payload.error : null;
  const errorSubtype =
    typeof payload?.error_subtype === "string" ? payload.error_subtype : null;
  const nestedCode =
    typeof nestedError?.code === "number" ? nestedError.code : null;
  const errorEntries = Array.isArray(nestedError?.errors)
    ? (nestedError.errors as Array<Record<string, unknown>>)
    : Array.isArray(payload?.errors)
      ? (payload.errors as Array<Record<string, unknown>>)
      : null;
  const reasons = errorEntries
    ?.map((entry) => (typeof entry.reason === "string" ? entry.reason : null))
    .filter((value): value is string => value !== null) ?? [];
  const authReasons = new Set(["authError", "expired", "required"]);
  const quotaReasons = new Set([
    "quotaExceeded",
    "rateLimitExceeded",
    "userRateLimitExceeded",
    "dailyLimitExceeded",
  ]);

  if (reasons.some((reason) => quotaReasons.has(reason))) {
    return {
      routeCode: "YOUTUBE_PROVIDER_QUOTA_EXCEEDED",
      status: 429,
      category: "quota",
      message: "YouTube provider quota exceeded",
    };
  }

  if (operation === "refresh_token" && errorCode === "invalid_grant") {
    return {
      routeCode: "YOUTUBE_REAUTH_REQUIRED",
      status: 401,
      category: "revoked",
      message: "YouTube connection requires reauthorization",
    };
  }

  if (
    responseStatus === 401 ||
    nestedCode === 401 ||
    errorCode === "invalid_token" ||
    errorSubtype === "invalid_token" ||
    reasons.some((reason) => authReasons.has(reason))
  ) {
    return {
      routeCode: "YOUTUBE_REAUTH_REQUIRED",
      status: 401,
      category: "needs_reauth",
      message: "YouTube connection requires reauthorization",
    };
  }

  return {
    routeCode: "YOUTUBE_PROVIDER_ERROR",
    status: responseStatus >= 400 ? responseStatus : 502,
    category: "provider_error",
    message: "YouTube provider request failed",
  };
}

async function parseJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function postForm(
  serviceFetch: typeof fetch,
  url: string,
  body: URLSearchParams,
): Promise<Response> {
  return serviceFetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
}

export function createYouTubeOAuthService(options: YouTubeOAuthServiceOptions) {
  const serviceNow = options.now ?? (() => new Date());
  const serviceRandomBytes = options.randomBytes ?? ((size: number) => nodeRandomBytes(size));

  async function exchangeAuthorizationCode(
    code: string,
  ): Promise<ExchangedAuthorizationToken> {
    const config = requireConfig(options);
    const response = await postForm(
      options.fetch,
      GOOGLE_TOKEN_ENDPOINT,
      new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: config.redirectUri,
        grant_type: "authorization_code",
      }),
    );
    const payload = await parseJson(response);
    if (!response.ok) {
      const inferred = inferProviderCategory(
        response.status,
        payload,
        "authorization_code",
      );
      throw routeError(
        inferred.message,
        inferred.routeCode,
        inferred.status,
        inferred.category,
      );
    }
    const token = payload as TokenResponse | null;
    if (!token?.access_token || typeof token.expires_in !== "number") {
      throw routeError(
        "YouTube token exchange returned an invalid response",
        "YOUTUBE_PROVIDER_ERROR",
        502,
      );
    }
    assertRequiredScopes(token.scope);
    return {
      accessToken: token.access_token,
      expiresIn: token.expires_in,
      refreshToken: token.refresh_token?.trim() || null,
    };
  }

  async function fetchCurrentChannel(accessToken: string): Promise<{
    channelId: string;
    channelTitle: string;
  }> {
    const url = new URL(YOUTUBE_CHANNELS_ENDPOINT);
    url.searchParams.set("part", "id,snippet");
    url.searchParams.set("mine", "true");
    const response = await options.fetch(url, {
      headers: {
        authorization: `Bearer ${accessToken}`,
      },
    });
    const payload = (await parseJson(response)) as YouTubeChannelListResponse | null;
    if (!response.ok) {
      const inferred = inferProviderCategory(
        response.status,
        payload as Record<string, unknown> | null,
        "youtube_data",
      );
      throw routeError(
        inferred.message,
        inferred.routeCode,
        inferred.status,
        inferred.category,
      );
    }

    const channel = payload?.items?.[0];
    const channelId = channel?.id?.trim();
    const channelTitle = channel?.snippet?.title?.trim();
    if (!channelId || !channelTitle) {
      throw routeError(
        "YouTube channel not found",
        "YOUTUBE_CHANNEL_NOT_FOUND",
        404,
      );
    }
    return { channelId, channelTitle };
  }

  async function refreshAccessToken(connection: YouTubeConnection): Promise<{
    accessToken: string;
    expiresAt: string | null;
  }> {
    const config = requireConfig(options);
    if (!connection.encryptedRefreshToken) {
      throw routeError(
        "YouTube connection requires reauthorization",
        "YOUTUBE_REAUTH_REQUIRED",
        401,
        "needs_reauth",
      );
    }

    let refreshToken: string;
    try {
      refreshToken = decryptSecret(connection.encryptedRefreshToken);
    } catch {
      throw routeError(
        "YouTube connection requires reauthorization",
        "YOUTUBE_REAUTH_REQUIRED",
        401,
        "needs_reauth",
      );
    }

    const response = await postForm(
      options.fetch,
      GOOGLE_TOKEN_ENDPOINT,
      new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    );
    const payload = await parseJson(response);
    if (!response.ok) {
      const inferred = inferProviderCategory(
        response.status,
        payload,
        "refresh_token",
      );
      throw routeError(
        inferred.message,
        inferred.routeCode,
        inferred.status,
        inferred.category,
      );
    }
    const token = payload as TokenResponse | null;
    if (!token?.access_token) {
      throw routeError(
        "YouTube provider request failed",
        "YOUTUBE_PROVIDER_ERROR",
        502,
      );
    }
    return {
      accessToken: token.access_token,
      expiresAt:
        typeof token.expires_in === "number"
          ? expiryIso(serviceNow, token.expires_in)
          : null,
    };
  }

  function getConnectionSummaryOrThrow(
    connectionId: string,
  ): YouTubeConnectionSummary {
    const connection = options.db.connections.get(connectionId);
    if (!connection) {
      throw routeError(
        "YouTube connection not found",
        "YOUTUBE_CONNECTION_NOT_FOUND",
        404,
      );
    }
    return toConnectionSummary(connection);
  }

  async function getAccessTokenForConnection(connectionId: string): Promise<{
    accessToken: string;
    expiresAt: string | null;
  }> {
    const connection = options.db.connections.get(connectionId);
    if (!connection) {
      throw routeError(
        "YouTube connection not found",
        "YOUTUBE_CONNECTION_NOT_FOUND",
        404,
      );
    }
    const refreshedAt = nowIso(serviceNow);
    try {
      const refreshed = await refreshAccessToken(connection);
      options.db.connections.markValidation(connectionId, {
        status: "active",
        lastValidatedAt: refreshedAt,
        accessTokenExpiresAt: refreshed.expiresAt,
        updatedAt: refreshedAt,
      });
      return refreshed;
    } catch (error) {
      if (error instanceof YouTubeOAuthError) {
        if (error.category === "needs_reauth" || error.category === "revoked") {
          options.db.connections.updateStatus(connectionId, {
            status: "needs_reauth",
            accessTokenExpiresAt: null,
            updatedAt: refreshedAt,
          });
        } else if (error.category === "provider_error") {
          options.db.connections.updateStatus(connectionId, {
            status: "error",
            updatedAt: refreshedAt,
          });
        }
      }
      throw error;
    }
  }

  return {
    start(): { authorizationUrl: string } {
      const config = requireConfig(options);
      const issuedAt = serviceNow();
      const state = randomToken(serviceRandomBytes, 32);
      options.db.oauthStates.create({
        state,
        createdAt: issuedAt.toISOString(),
        expiresAt: new Date(issuedAt.getTime() + OAUTH_STATE_TTL_MS).toISOString(),
      });

      const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
      url.searchParams.set("client_id", config.clientId);
      url.searchParams.set("redirect_uri", config.redirectUri);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", YOUTUBE_REQUIRED_SCOPES.join(" "));
      url.searchParams.set("access_type", "offline");
      url.searchParams.set("include_granted_scopes", "true");
      url.searchParams.set("prompt", "consent");
      url.searchParams.set("state", state);

      return { authorizationUrl: url.toString() };
    },

    listConnections(): YouTubeConnectionSummary[] {
      return options.db.connections.list().map(toConnectionSummary);
    },

    async completeCallback(args: {
      code: string | null;
      state: string | null;
    }): Promise<YouTubeConnection> {
      requireConfig(options);

      if (!args.state?.trim()) {
        throw routeError(
          "YouTube OAuth state is invalid",
          "YOUTUBE_OAUTH_STATE_INVALID",
          400,
        );
      }
      if (!args.code?.trim()) {
        throw routeError(
          "YouTube OAuth callback is missing the authorization code",
          "YOUTUBE_PROVIDER_ERROR",
          400,
        );
      }

      const consumed = options.db.oauthStates.consume(args.state.trim(), nowIso(serviceNow));
      if (consumed.status === "missing" || consumed.status === "consumed") {
        throw routeError(
          "YouTube OAuth state is invalid",
          "YOUTUBE_OAUTH_STATE_INVALID",
          400,
        );
      }
      if (consumed.status === "expired") {
        throw routeError(
          "YouTube OAuth state expired",
          "YOUTUBE_OAUTH_STATE_EXPIRED",
          410,
        );
      }

      const exchanged = await exchangeAuthorizationCode(args.code.trim());
      const currentChannel = await fetchCurrentChannel(exchanged.accessToken);
      const existing = options.db.connections
        .list()
        .find((connection) => connection.channelId === currentChannel.channelId);
      const canReuseExistingRefreshToken = existing?.status === "active";
      const persistedRefreshToken =
        exchanged.refreshToken ||
        (canReuseExistingRefreshToken && existing?.encryptedRefreshToken
          ? decryptSecret(existing.encryptedRefreshToken)
          : null);

      if (!persistedRefreshToken) {
        throw routeError(
          "YouTube connection requires reauthorization",
          "YOUTUBE_REAUTH_REQUIRED",
          401,
          "needs_reauth",
        );
      }

      const connection: YouTubeConnection = {
        id: existing?.id ?? `youtube_connection_${randomToken(serviceRandomBytes, 12)}`,
        channelId: currentChannel.channelId,
        channelTitle: currentChannel.channelTitle,
        scopes: [...YOUTUBE_REQUIRED_SCOPES],
        encryptedRefreshToken: encryptSecret(persistedRefreshToken),
        accessTokenExpiresAt: expiryIso(serviceNow, exchanged.expiresIn),
        status: "active",
        lastValidatedAt: nowIso(serviceNow),
        createdAt: existing?.createdAt ?? nowIso(serviceNow),
        updatedAt: nowIso(serviceNow),
        defaultPrivacyStatus:
          existing?.defaultPrivacyStatus ?? DEFAULT_CONNECTION_PRIVACY_STATUS,
        defaultScheduleMode:
          existing?.defaultScheduleMode ?? DEFAULT_CONNECTION_SCHEDULE_MODE,
      };

      return options.db.connections.upsertByChannel(connection);
    },

    async getAccessToken(connectionId: string): Promise<{
      accessToken: string;
      expiresAt: string | null;
    }> {
      return getAccessTokenForConnection(connectionId);
    },

    updateConnectionPolicy(input: {
      connectionId: string;
      defaultPrivacyStatus: YouTubeConnectionDefaultPrivacyStatus;
      defaultScheduleMode: YouTubeConnectionDefaultScheduleMode;
    }): YouTubeConnectionSummary {
      const updated = options.db.connections.updatePolicy(input.connectionId, {
        defaultPrivacyStatus: input.defaultPrivacyStatus,
        defaultScheduleMode: input.defaultScheduleMode,
        updatedAt: nowIso(serviceNow),
      });
      if (!updated) {
        throw routeError(
          "YouTube connection not found",
          "YOUTUBE_CONNECTION_NOT_FOUND",
          404,
        );
      }
      return toConnectionSummary(updated);
    },

    async refreshConnection(
      connectionId: string,
    ): Promise<YouTubeConnectionSummary> {
      await getAccessTokenForConnection(connectionId);
      return getConnectionSummaryOrThrow(connectionId);
    },

    async revokeConnection(connectionId: string): Promise<{
      connection: YouTubeConnection;
      remoteRevoked: boolean;
    }> {
      const connection = options.db.connections.get(connectionId);
      if (!connection) {
        throw routeError(
          "YouTube connection not found",
          "YOUTUBE_CONNECTION_NOT_FOUND",
          404,
        );
      }

      let remoteRevoked = false;
      if (connection.encryptedRefreshToken) {
        try {
          const refreshToken = decryptSecret(connection.encryptedRefreshToken);
          const response = await postForm(
            options.fetch,
            GOOGLE_REVOKE_ENDPOINT,
            new URLSearchParams({ token: refreshToken }),
          );
          remoteRevoked = response.ok;
        } catch {
          remoteRevoked = false;
        }
      }

      const revoked = options.db.connections.clearCredentials(
        connectionId,
        nowIso(serviceNow),
      );
      if (!revoked) {
        throw routeError(
          "YouTube connection not found",
          "YOUTUBE_CONNECTION_NOT_FOUND",
          404,
        );
      }
      return { connection: revoked, remoteRevoked };
    },
  };
}

export function toYouTubeOAuthErrorResponse(error: unknown): {
  status: number;
  body: {
    code: RouteCode;
    error: string;
    category: YouTubeConnectionErrorCategory;
  };
} {
  if (error instanceof YouTubeOAuthError) {
    return {
      status: error.status,
      body: {
        code: error.routeCode,
        error: error.message,
        category: error.category,
      },
    };
  }

  return {
    status: 500,
    body: {
      code: "YOUTUBE_PROVIDER_ERROR",
      error: "YouTube provider request failed",
      category: "provider_error",
    },
  };
}
