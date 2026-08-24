import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { decryptSecret, encryptSecret } from "../../src/video/publishing/crypto";
import {
  openPublishingDatabase,
  type PublishingDatabase,
} from "../../src/video/publishing/database";
import type { YouTubeConnection } from "../../src/video/publishing/types";
import {
  YOUTUBE_REQUIRED_SCOPES,
  YouTubeOAuthError,
  createYouTubeOAuthService,
} from "../../src/video/publishing/youtube-oauth";

const baseNow = "2026-07-30T03:00:00.000Z";
const later = "2026-07-30T04:00:00.000Z";
const redirectUri = "https://skillharbor.test/api/youtube/oauth/callback";

function jsonResponse(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      "content-type": "application/json",
      ...init.headers,
    },
  });
}

function makeConnection(overrides: Partial<YouTubeConnection> = {}): YouTubeConnection {
  return {
    id: "connection-1",
    channelId: "channel-1",
    channelTitle: "Example Channel",
    scopes: [...YOUTUBE_REQUIRED_SCOPES],
    encryptedRefreshToken: encryptSecret("refresh-token-1"),
    accessTokenExpiresAt: null,
    status: "active",
    lastValidatedAt: baseNow,
    createdAt: baseNow,
    updatedAt: baseNow,
    defaultPrivacyStatus: "private",
    defaultScheduleMode: "immediate",
    ...overrides,
  } as YouTubeConnection;
}

describe("youtube oauth service", () => {
  let directory: string;
  let databasePath: string;
  let database: PublishingDatabase;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "youtube-oauth-"));
    databasePath = join(directory, "publishing.sqlite");
    process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    database = openPublishingDatabase({ path: databasePath });
  });

  afterEach(() => {
    database.close();
    delete process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;
    vi.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  it("persists a hashed 15-minute state and builds the required authorization url", () => {
    const service = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 7),
      fetch: vi.fn(),
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });

    const started = service.start();
    const authorizationUrl = new URL(started.authorizationUrl);
    const rawState = authorizationUrl.searchParams.get("state");

    expect(authorizationUrl.origin + authorizationUrl.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(authorizationUrl.searchParams.get("client_id")).toBe(
      "youtube-client-id",
    );
    expect(authorizationUrl.searchParams.get("redirect_uri")).toBe(redirectUri);
    expect(authorizationUrl.searchParams.get("response_type")).toBe("code");
    expect(authorizationUrl.searchParams.get("access_type")).toBe("offline");
    expect(authorizationUrl.searchParams.get("include_granted_scopes")).toBe(
      "true",
    );
    expect(authorizationUrl.searchParams.get("prompt")).toBe("consent");
    expect(authorizationUrl.searchParams.get("scope")?.split(" ")).toEqual(
      YOUTUBE_REQUIRED_SCOPES,
    );
    expect(rawState).toBeTruthy();

    const sqlite = new DatabaseSync(databasePath);
    const row = sqlite
      .prepare(
        "SELECT state_hash, expires_at, consumed_at FROM youtube_oauth_states",
      )
      .get() as {
      state_hash: string;
      expires_at: string;
      consumed_at: string | null;
    };
    sqlite.close();

    expect(row.state_hash).not.toBe(rawState);
    expect(row.state_hash).not.toContain(String(rawState));
    expect(row.expires_at).toBe("2026-07-30T03:15:00.000Z");
    expect(row.consumed_at).toBeNull();
  });

  it("rejects invalid, expired, and consumed states without exchanging the code", async () => {
    const fetchMock = vi.fn();
    const service = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 8),
      fetch: fetchMock,
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });

    const started = service.start();
    const state = new URL(started.authorizationUrl).searchParams.get("state");
    expect(state).toBeTruthy();

    await expect(
      service.completeCallback({
        code: "sensitive-code-value",
        state: "different-state",
      }),
    ).rejects.toMatchObject({
      routeCode: "YOUTUBE_OAUTH_STATE_INVALID",
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const expiredService = createYouTubeOAuthService({
      db: database,
      now: () => new Date("2026-07-30T03:16:00.000Z"),
      randomBytes: (size) => Buffer.alloc(size, 9),
      fetch: fetchMock,
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });
    await expect(
      expiredService.completeCallback({
        code: "sensitive-code-value",
        state: String(state),
      }),
    ).rejects.toMatchObject({
      routeCode: "YOUTUBE_OAUTH_STATE_EXPIRED",
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const consumedDatabase = openPublishingDatabase({
      path: join(directory, "consumed.sqlite"),
    });
    try {
      const consumedService = createYouTubeOAuthService({
        db: consumedDatabase,
        now: () => new Date(baseNow),
        randomBytes: (size) => Buffer.alloc(size, 10),
        fetch: fetchMock,
        clientId: "youtube-client-id",
        clientSecret: "youtube-client-secret",
        redirectUri,
      });
      const consumedStarted = consumedService.start();
      const consumedState = new URL(consumedStarted.authorizationUrl).searchParams.get(
        "state",
      );
      consumedDatabase.oauthStates.consume(String(consumedState), baseNow);

      await expect(
        consumedService.completeCallback({
          code: "sensitive-code-value",
          state: String(consumedState),
        }),
      ).rejects.toMatchObject({
        routeCode: "YOUTUBE_OAUTH_STATE_INVALID",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      consumedDatabase.close();
    }
  });

  it("exchanges the code, fetches the current channel, encrypts refresh tokens, and upserts by channel id", async () => {
    const fetchMock = vi
      .fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>()
      .mockImplementationOnce(async (input, init) => {
        expect(String(input)).toBe("https://oauth2.googleapis.com/token");
        expect(init?.method).toBe("POST");
        expect(init?.headers).toMatchObject({
          "content-type": "application/x-www-form-urlencoded",
        });
        const body = new URLSearchParams(String(init?.body));
        expect(body.get("code")).toBe("oauth-code-1");
        expect(body.get("client_id")).toBe("youtube-client-id");
        expect(body.get("client_secret")).toBe("youtube-client-secret");
        expect(body.get("redirect_uri")).toBe(redirectUri);
        expect(body.get("grant_type")).toBe("authorization_code");

        return jsonResponse({
          access_token: "access-token-1",
          expires_in: 3600,
          refresh_token: "refresh-token-1",
          scope: YOUTUBE_REQUIRED_SCOPES.join(" "),
          token_type: "Bearer",
        });
      })
      .mockImplementationOnce(async (input, init) => {
        const url = new URL(String(input));
        expect(url.origin + url.pathname).toBe(
          "https://www.googleapis.com/youtube/v3/channels",
        );
        expect(url.searchParams.get("part")).toBe("id,snippet");
        expect(url.searchParams.get("mine")).toBe("true");
        expect(init?.headers).toMatchObject({
          authorization: "Bearer access-token-1",
        });

        return jsonResponse({
          items: [{ id: "channel-1", snippet: { title: "Primary Channel" } }],
        });
      })
      .mockImplementationOnce(async () =>
        jsonResponse({
          access_token: "access-token-2",
          expires_in: 1800,
          refresh_token: "refresh-token-2",
          scope: YOUTUBE_REQUIRED_SCOPES.join(" "),
          token_type: "Bearer",
        }),
      )
      .mockImplementationOnce(async (input, init) => {
        const url = new URL(String(input));
        expect(url.searchParams.get("part")).toBe("id,snippet");
        expect(url.searchParams.get("mine")).toBe("true");
        expect(init?.headers).toMatchObject({
          authorization: "Bearer access-token-2",
        });

        return jsonResponse({
          items: [{ id: "channel-1", snippet: { title: "Renamed Channel" } }],
        });
      });

    const firstService = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 11),
      fetch: fetchMock,
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });
    const firstState = new URL(firstService.start().authorizationUrl).searchParams.get(
      "state",
    );
    const first = await firstService.completeCallback({
      code: "oauth-code-1",
      state: String(firstState),
    });

    expect(first.channelId).toBe("channel-1");
    expect(first.channelTitle).toBe("Primary Channel");
    expect(first.scopes).toEqual(YOUTUBE_REQUIRED_SCOPES);
    expect(decryptSecret(first.encryptedRefreshToken!)).toBe("refresh-token-1");
    expect(first.accessTokenExpiresAt).toBe("2026-07-30T04:00:00.000Z");
    expect(first.lastValidatedAt).toBe(baseNow);
    expect(first).toMatchObject({
      defaultPrivacyStatus: "private",
      defaultScheduleMode: "immediate",
    });
    expect(database.connections.list()).toHaveLength(1);

    database.connections.upsertByChannel({
      ...first,
      defaultPrivacyStatus: "public",
      defaultScheduleMode: "future",
      updatedAt: "2026-07-30T03:30:00.000Z",
    } as YouTubeConnection);

    const laterService = createYouTubeOAuthService({
      db: database,
      now: () => new Date(later),
      randomBytes: (size) => Buffer.alloc(size, 12),
      fetch: fetchMock,
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });
    const secondState = new URL(laterService.start().authorizationUrl).searchParams.get(
      "state",
    );
    const second = await laterService.completeCallback({
      code: "oauth-code-2",
      state: String(secondState),
    });

    expect(second.id).toBe(first.id);
    expect(second.createdAt).toBe(baseNow);
    expect(second.updatedAt).toBe(later);
    expect(second.channelTitle).toBe("Renamed Channel");
    expect(decryptSecret(second.encryptedRefreshToken!)).toBe("refresh-token-2");
    expect(second).toMatchObject({
      defaultPrivacyStatus: "public",
      defaultScheduleMode: "future",
    });
    expect(database.connections.list()).toHaveLength(1);

    const sqlite = new DatabaseSync(databasePath);
    const row = sqlite
      .prepare(
        "SELECT encrypted_refresh_token FROM youtube_connections WHERE channel_id = ?",
      )
      .get("channel-1") as { encrypted_refresh_token: string };
    sqlite.close();
    expect(row.encrypted_refresh_token).not.toContain("refresh-token-2");
    expect(laterService.listConnections()).toEqual([
      expect.objectContaining({
        id: first.id,
        channelId: "channel-1",
        defaultPrivacyStatus: "public",
        defaultScheduleMode: "future",
      }),
    ]);
  });

  it("accepts a token exchange response that omits scope by using the requested required scopes", async () => {
    const fetchMock = vi
      .fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>()
      .mockImplementationOnce(async () =>
        jsonResponse({
          access_token: "access-token-no-scope",
          expires_in: 3600,
          refresh_token: "refresh-token-no-scope",
          token_type: "Bearer",
        }),
      )
      .mockImplementationOnce(async () =>
        jsonResponse({
          items: [{ id: "channel-no-scope", snippet: { title: "No Scope Channel" } }],
        }),
      );

    const service = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 16),
      fetch: fetchMock,
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });
    const state = new URL(service.start().authorizationUrl).searchParams.get("state");

    const connection = await service.completeCallback({
      code: "oauth-code-no-scope",
      state: String(state),
    });

    expect(connection.channelId).toBe("channel-no-scope");
    expect(connection.scopes).toEqual(YOUTUBE_REQUIRED_SCOPES);
    expect(decryptSecret(connection.encryptedRefreshToken!)).toBe(
      "refresh-token-no-scope",
    );
  });

  it("rejects a token exchange response that provides scope but omits a required scope", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        access_token: "access-token-bad-scope",
        expires_in: 3600,
        refresh_token: "refresh-token-bad-scope",
        scope: [
          "https://www.googleapis.com/auth/youtube.upload",
          "https://www.googleapis.com/auth/youtube.readonly",
        ].join(" "),
        token_type: "Bearer",
      }),
    );

    const service = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 17),
      fetch: fetchMock,
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });
    const state = new URL(service.start().authorizationUrl).searchParams.get("state");

    await expect(
      service.completeCallback({
        code: "oauth-code-bad-scope",
        state: String(state),
      }),
    ).rejects.toMatchObject({
      routeCode: "YOUTUBE_PROVIDER_ERROR",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("classifies nested youtube auth errors during callback as reauthorization required", async () => {
    const fetchMock = vi
      .fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>()
      .mockImplementationOnce(async () =>
        jsonResponse({
          access_token: "access-token-auth-error",
          expires_in: 3600,
          refresh_token: "refresh-token-auth-error",
          scope: YOUTUBE_REQUIRED_SCOPES.join(" "),
          token_type: "Bearer",
        }),
      )
      .mockImplementationOnce(async () =>
        jsonResponse(
          {
            error: {
              code: 401,
              errors: [{ reason: "authError" }],
              message: "Access Not Configured",
            },
          },
          { status: 401 },
        ),
      );

    const service = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 18),
      fetch: fetchMock,
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });
    const state = new URL(service.start().authorizationUrl).searchParams.get("state");

    await expect(
      service.completeCallback({
        code: "oauth-code-auth-error",
        state: String(state),
      }),
    ).rejects.toMatchObject({
      routeCode: "YOUTUBE_REAUTH_REQUIRED",
      category: "needs_reauth",
    });
  });

  it("classifies nested youtube quota errors during callback as quota failures", async () => {
    const fetchMock = vi
      .fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>()
      .mockImplementationOnce(async () =>
        jsonResponse({
          access_token: "access-token-quota",
          expires_in: 3600,
          refresh_token: "refresh-token-quota",
          scope: YOUTUBE_REQUIRED_SCOPES.join(" "),
          token_type: "Bearer",
        }),
      )
      .mockImplementationOnce(async () =>
        jsonResponse(
          {
            error: {
              code: 403,
              errors: [{ reason: "userRateLimitExceeded" }],
              message: "Quota Exceeded",
            },
          },
          { status: 403 },
        ),
      );

    const service = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 19),
      fetch: fetchMock,
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });
    const state = new URL(service.start().authorizationUrl).searchParams.get("state");

    await expect(
      service.completeCallback({
        code: "oauth-code-quota",
        state: String(state),
      }),
    ).rejects.toMatchObject({
      routeCode: "YOUTUBE_PROVIDER_QUOTA_EXCEEDED",
      category: "quota",
    });
  });

  it("does not classify authorization_code invalid_grant as a revoked refresh token", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          error: "invalid_grant",
          error_description: "Bad Request",
        },
        { status: 400 },
      ),
    );

    const service = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 20),
      fetch: fetchMock,
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });
    const state = new URL(service.start().authorizationUrl).searchParams.get("state");

    await expect(
      service.completeCallback({
        code: "oauth-code-invalid-grant",
        state: String(state),
      }),
    ).rejects.toMatchObject({
      routeCode: "YOUTUBE_PROVIDER_ERROR",
      category: "provider_error",
    });
  });

  it("refreshes access tokens from encrypted refresh credentials and restores active validation state", async () => {
    const connection = makeConnection();
    database.connections.insert(connection);

    const refreshService = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 13),
      fetch: vi.fn(async (input, init) => {
        expect(String(input)).toBe("https://oauth2.googleapis.com/token");
        expect(init?.method).toBe("POST");
        const body = new URLSearchParams(String(init?.body));
        expect(body.get("grant_type")).toBe("refresh_token");
        expect(body.get("refresh_token")).toBe("refresh-token-1");

        return jsonResponse({
          access_token: "temporary-access-token",
          expires_in: 1200,
          token_type: "Bearer",
        });
      }),
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });

    await expect(
      refreshService.getAccessToken("connection-1"),
    ).resolves.toMatchObject({
      accessToken: "temporary-access-token",
      expiresAt: "2026-07-30T03:20:00.000Z",
    });
    expect(database.connections.get("connection-1")).toMatchObject({
      id: "connection-1",
      status: "active",
      lastValidatedAt: baseNow,
      accessTokenExpiresAt: "2026-07-30T03:20:00.000Z",
      updatedAt: baseNow,
    });
    expect(refreshService.listConnections()).toEqual([
      expect.objectContaining({
        id: "connection-1",
        status: "active",
        lastValidatedAt: baseNow,
        defaultPrivacyStatus: "private",
        defaultScheduleMode: "immediate",
      }),
    ]);
  });

  it("marks a connection needs_reauth when refresh token invalid_grant indicates revocation", async () => {
    database.connections.insert(
      makeConnection({
        id: "connection-reauth",
        channelId: "channel-reauth",
        accessTokenExpiresAt: "2026-07-30T06:00:00.000Z",
        updatedAt: "2026-07-30T02:00:00.000Z",
      }),
    );

    const failingService = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 21),
      fetch: vi.fn(async () =>
        jsonResponse(
          {
            error: "invalid_grant",
            error_description: "refresh-token-1 youtube-client-secret oauth-code-1",
          },
          { status: 400 },
        ),
      ),
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });

    await expect(
      failingService.getAccessToken("connection-reauth"),
    ).rejects.toMatchObject({
      routeCode: "YOUTUBE_REAUTH_REQUIRED",
      category: "revoked",
    });
    await failingService
      .getAccessToken("connection-reauth")
      .catch((error: unknown) => {
        expect(String(error)).not.toContain("refresh-token-1");
        expect(String(error)).not.toContain("youtube-client-secret");
        expect(String(error)).not.toContain("oauth-code-1");
      });
    expect(database.connections.get("connection-reauth")).toMatchObject({
      id: "connection-reauth",
      status: "needs_reauth",
      accessTokenExpiresAt: null,
      updatedAt: baseNow,
    });
    expect(failingService.listConnections()).toEqual([
      expect.objectContaining({
        id: "connection-reauth",
        status: "needs_reauth",
        defaultPrivacyStatus: "private",
        defaultScheduleMode: "immediate",
      }),
    ]);
  });

  it("marks a connection error on refresh provider failures but keeps active on quota", async () => {
    database.connections.insert(
      makeConnection({
        id: "connection-provider-error",
        channelId: "channel-provider-error",
        updatedAt: "2026-07-30T01:00:00.000Z",
      }),
    );
    database.connections.insert(
      makeConnection({
        id: "connection-quota",
        channelId: "channel-quota",
        updatedAt: "2026-07-30T01:00:00.000Z",
      }),
    );

    const providerErrorService = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 22),
      fetch: vi.fn(async () =>
        jsonResponse(
          {
            error: {
              code: 500,
              errors: [{ reason: "backendError" }],
              message: "provider raw details should not leak",
            },
          },
          { status: 500 },
        ),
      ),
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });

    await expect(
      providerErrorService.getAccessToken("connection-provider-error"),
    ).rejects.toMatchObject({
      routeCode: "YOUTUBE_PROVIDER_ERROR",
      category: "provider_error",
    });
    expect(database.connections.get("connection-provider-error")).toMatchObject({
      id: "connection-provider-error",
      status: "error",
      updatedAt: baseNow,
    });

    const quotaService = createYouTubeOAuthService({
      db: database,
      now: () => new Date(baseNow),
      randomBytes: (size) => Buffer.alloc(size, 23),
      fetch: vi.fn(async () =>
        jsonResponse(
          {
            error: {
              code: 403,
              errors: [{ reason: "dailyLimitExceeded" }],
              message: "quota raw details should not leak",
            },
          },
          { status: 403 },
        ),
      ),
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });

    await expect(
      quotaService.getAccessToken("connection-quota"),
    ).rejects.toMatchObject({
      routeCode: "YOUTUBE_PROVIDER_QUOTA_EXCEEDED",
      category: "quota",
    });
    expect(database.connections.get("connection-quota")).toMatchObject({
      id: "connection-quota",
      status: "active",
      updatedAt: "2026-07-30T01:00:00.000Z",
    });
  });

  it("prefers remote revoke and still clears local credentials when revoke fails", async () => {
    database.connections.insert(
      makeConnection({
        id: "connection-revoke",
        channelId: "channel-revoke",
        channelTitle: "Revokable Channel",
      }),
    );

    const service = createYouTubeOAuthService({
      db: database,
      now: () => new Date(later),
      randomBytes: (size) => Buffer.alloc(size, 15),
      fetch: vi.fn(async (input, init) => {
        expect(String(input)).toBe("https://oauth2.googleapis.com/revoke");
        expect(init?.method).toBe("POST");
        const body = new URLSearchParams(String(init?.body));
        expect(body.get("token")).toBe("refresh-token-1");

        return jsonResponse(
          { error: "backendError", detail: "refresh-token-1" },
          { status: 503 },
        );
      }),
      clientId: "youtube-client-id",
      clientSecret: "youtube-client-secret",
      redirectUri,
    });

    const revoked = await service.revokeConnection("connection-revoke");
    expect(revoked.remoteRevoked).toBe(false);
    expect(revoked.connection.status).toBe("revoked");
    expect(revoked.connection.encryptedRefreshToken).toBeNull();

    const stored = database.connections.get("connection-revoke");
    expect(stored).toMatchObject({
      id: "connection-revoke",
      status: "revoked",
      encryptedRefreshToken: null,
      createdAt: baseNow,
      updatedAt: later,
    });

    const sqlite = new DatabaseSync(databasePath);
    const row = sqlite
      .prepare(
        "SELECT encrypted_refresh_token FROM youtube_connections WHERE id = ?",
      )
      .get("connection-revoke") as { encrypted_refresh_token: string };
    sqlite.close();
    expect(row.encrypted_refresh_token).toBe("");
  });
});
