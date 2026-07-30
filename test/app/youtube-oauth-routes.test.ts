import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { encryptSecret } from "../../src/video/publishing/crypto";
import type { YouTubeConnection } from "../../src/video/publishing/types";

const baseNow = "2026-07-30T03:00:00.000Z";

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
    scopes: [
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube.readonly",
      "https://www.googleapis.com/auth/yt-analytics.readonly",
    ],
    encryptedRefreshToken: encryptSecret("refresh-token-1"),
    accessTokenExpiresAt: null,
    status: "active",
    lastValidatedAt: baseNow,
    createdAt: baseNow,
    updatedAt: baseNow,
    ...overrides,
  };
}

describe("youtube oauth routes", () => {
  let directory: string;
  let databasePath: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "youtube-oauth-routes-"));
    databasePath = join(directory, "publishing.sqlite");
    process.env.VIDEOOPS_PUBLISHING_DB_PATH = databasePath;
    process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    process.env.YOUTUBE_CLIENT_ID = "youtube-client-id";
    process.env.YOUTUBE_CLIENT_SECRET = "youtube-client-secret";
    process.env.YOUTUBE_REDIRECT_URI = "http://localhost/api/youtube/oauth/callback";
    vi.resetModules();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    try {
      const shared = await import("../../src/video/publishing/shared-database");
      shared.resetSharedPublishingDatabaseForTests();
    } catch {}
    delete process.env.VIDEOOPS_PUBLISHING_DB_PATH;
    delete process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;
    delete process.env.YOUTUBE_CLIENT_ID;
    delete process.env.YOUTUBE_CLIENT_SECRET;
    delete process.env.YOUTUBE_REDIRECT_URI;
    rmSync(directory, { recursive: true, force: true });
  });

  test("oauth start route runs on nodejs and only returns an authorization url", async () => {
    const route = await import("../../app/api/youtube/oauth/start/route");

    const response = await route.POST(
      new Request("http://localhost/api/youtube/oauth/start", {
        method: "POST",
      }),
    );

    expect(route.runtime).toBe("nodejs");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      authorizationUrl: expect.any(String),
    });
  });

  test("connections route returns only safe connection dto fields", async () => {
    const shared = await import("../../src/video/publishing/shared-database");
    shared.getSharedPublishingDatabase().connections.insert(makeConnection());

    const route = await import("../../app/api/youtube/connections/route");
    const response = await route.GET(
      new Request("http://localhost/api/youtube/connections"),
    );
    const payload = (await response.json()) as {
      connections: Array<Record<string, unknown>>;
    };

    expect(route.runtime).toBe("nodejs");
    expect(response.status).toBe(200);
    expect(payload.connections).toHaveLength(1);
    expect(payload.connections[0]).toMatchObject({
      id: "connection-1",
      channelId: "channel-1",
      channelTitle: "Example Channel",
      status: "active",
    });
    expect(payload.connections[0]).not.toHaveProperty("encryptedRefreshToken");
    expect(payload.connections[0]).not.toHaveProperty("accessToken");
    expect(payload.connections[0]).not.toHaveProperty("clientSecret");
    expect(payload.connections[0]).not.toHaveProperty("code");
    expect(payload.connections[0]).not.toHaveProperty("state");
    expect(payload.connections[0]).not.toHaveProperty("resumableSessionUrl");
  });

  test("oauth callback redirects on success and stores the connected channel", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>()
        .mockImplementationOnce(async () =>
          jsonResponse({
            access_token: "access-token-1",
            expires_in: 3600,
            refresh_token: "refresh-token-1",
            scope: [
              "https://www.googleapis.com/auth/youtube.upload",
              "https://www.googleapis.com/auth/youtube.readonly",
              "https://www.googleapis.com/auth/yt-analytics.readonly",
            ].join(" "),
            token_type: "Bearer",
          }),
        )
        .mockImplementationOnce(async () =>
          jsonResponse({
            items: [{ id: "channel-1", snippet: { title: "Connected Channel" } }],
          }),
        ),
    );

    const startRoute = await import("../../app/api/youtube/oauth/start/route");
    const startResponse = await startRoute.POST(
      new Request("http://localhost/api/youtube/oauth/start", { method: "POST" }),
    );
    const { authorizationUrl } = (await startResponse.json()) as {
      authorizationUrl: string;
    };
    const state = new URL(authorizationUrl).searchParams.get("state");
    const callbackRoute = await import("../../app/api/youtube/oauth/callback/route");

    const response = await callbackRoute.GET(
      new Request(
        `http://localhost/api/youtube/oauth/callback?code=oauth-code-1&state=${encodeURIComponent(
          String(state),
        )}`,
      ),
    );

    expect(callbackRoute.runtime).toBe("nodejs");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/clip?youtube=connected");

    const shared = await import("../../src/video/publishing/shared-database");
    expect(shared.getSharedPublishingDatabase().connections.list()).toHaveLength(1);
  });

  test("oauth callback returns a stable expired-state error without exchanging the code", async () => {
    vi.stubGlobal("fetch", vi.fn());

    const shared = await import("../../src/video/publishing/shared-database");
    shared.getSharedPublishingDatabase().oauthStates.create({
      state: "expired-state",
      createdAt: "2026-07-30T03:00:00.000Z",
      expiresAt: "2026-07-30T03:15:00.000Z",
    });

    const route = await import("../../app/api/youtube/oauth/callback/route");
    const response = await route.GET(
      new Request(
        "http://localhost/api/youtube/oauth/callback?code=oauth-code-1&state=expired-state",
      ),
    );

    expect(route.runtime).toBe("nodejs");
    expect(response.status).toBe(410);
    await expect(response.json()).resolves.toEqual({
      code: "YOUTUBE_OAUTH_STATE_EXPIRED",
      error: "YouTube OAuth state expired",
      category: "provider_error",
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("oauth start route returns a stable configuration error when client credentials are missing", async () => {
    delete process.env.YOUTUBE_CLIENT_SECRET;
    const route = await import("../../app/api/youtube/oauth/start/route");

    const response = await route.POST(
      new Request("http://localhost/api/youtube/oauth/start", { method: "POST" }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      code: "YOUTUBE_OAUTH_NOT_CONFIGURED",
      error: "YouTube OAuth is not configured",
      category: "provider_error",
    });
  });

  test("connection delete clears local credentials even if revoke fails", async () => {
    const shared = await import("../../src/video/publishing/shared-database");
    shared.getSharedPublishingDatabase().connections.insert(makeConnection());

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          { error: "backendError", detail: "refresh-token-1 youtube-client-secret" },
          { status: 503 },
        ),
      ),
    );

    const route = await import(
      "../../app/api/youtube/connections/[connectionId]/route"
    );
    const response = await route.DELETE(
      new Request("http://localhost/api/youtube/connections/connection-1", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ connectionId: "connection-1" }) },
    );
    const payload = (await response.json()) as {
      connection: Record<string, unknown>;
    };

    expect(route.runtime).toBe("nodejs");
    expect(response.status).toBe(200);
    expect(payload.connection.status).toBe("revoked");
    expect(payload.connection).not.toHaveProperty("encryptedRefreshToken");
    expect(
      shared.getSharedPublishingDatabase().connections.get("connection-1"),
    ).toMatchObject({
      id: "connection-1",
      status: "revoked",
      encryptedRefreshToken: null,
    });
  });
});
