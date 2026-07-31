import { describe, expect, it, vi } from "vitest";

import {
  YouTubeUploadError,
  uploadToYouTube,
  type YouTubeUploadProgress,
} from "../../src/video/publishing/youtube-upload";

const KIB = 1024;
const MIB_256 = 256 * KIB;
const ALIGNED_CHUNK_SIZE = 2 * MIB_256;

type FetchResponder = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      "content-type": "application/json",
      ...init.headers,
    },
  });
}

function makeVideoBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = index % 251;
  }
  return bytes;
}

function trustedSessionUrl(id: string): string {
  return `https://www.googleapis.com/upload/youtube/v3/videos?upload_id=${id}`;
}

async function bodyBytes(body: BodyInit | null | undefined): Promise<Uint8Array> {
  if (body instanceof Uint8Array) {
    return body;
  }
  if (body instanceof ArrayBuffer) {
    return new Uint8Array(body);
  }
  if (body instanceof Blob) {
    return new Uint8Array(await body.arrayBuffer());
  }
  if (body === null || body === undefined) {
    return new Uint8Array();
  }
  throw new Error(`Unsupported body type in test: ${typeof body}`);
}

async function expectChunkBody(
  body: BodyInit | null | undefined,
  expected: Uint8Array,
  options: { full?: boolean } = {},
): Promise<void> {
  const actual = await bodyBytes(body);
  expect(actual.byteLength).toBe(expected.byteLength);
  if (options.full) {
    expect(actual).toEqual(expected);
    return;
  }

  expect(actual[0]).toBe(expected[0]);
  expect(actual[Math.floor(actual.byteLength / 2)]).toBe(
    expected[Math.floor(expected.byteLength / 2)],
  );
  expect(actual[actual.byteLength - 1]).toBe(expected[expected.byteLength - 1]);
}

function errorSurface(error: unknown): string {
  if (error instanceof Error) {
    return `${error.message} ${JSON.stringify(error)}`;
  }
  return String(error);
}

function expectNoSecrets(error: unknown, secrets: string[]): void {
  const surface = errorSurface(error);
  for (const secret of secrets) {
    expect(surface).not.toContain(secret);
  }
}

function createFileFake(filePath: string, bytes: Uint8Array) {
  const readCalls: Array<{ path: string; start: number; endExclusive: number }> = [];

  return {
    statFile: vi.fn(async (path: string) => {
      expect(path).toBe(filePath);
      return { size: bytes.byteLength };
    }),
    readCalls,
    readFileChunk: vi.fn(
      async (path: string, start: number, endExclusive: number): Promise<Uint8Array> => {
        readCalls.push({ path, start, endExclusive });
        expect(path).toBe(filePath);
        expect(start).toBeGreaterThanOrEqual(0);
        expect(endExclusive).toBeGreaterThan(start);
        expect(endExclusive).toBeLessThanOrEqual(bytes.byteLength);
        return bytes.slice(start, endExclusive);
      },
    ),
  };
}

function createFetchFake(responders: FetchResponder[]) {
  const calls: Array<{
    url: string;
    method: string;
    headers: Headers;
    body: BodyInit | null | undefined;
  }> = [];

  const fetchMock = vi.fn<FetchResponder>(async (input, init) => {
    const method = init?.method ?? "GET";
    calls.push({
      url: String(input),
      method,
      headers: new Headers(init?.headers),
      body: init?.body,
    });
    const responder = responders[calls.length - 1];
    if (!responder) {
      throw new Error(`Unexpected fetch call #${calls.length} ${method} ${String(input)}`);
    }
    return responder(input, init);
  });

  return { fetchMock, calls };
}

function baseInput(overrides: Partial<Parameters<typeof uploadToYouTube>[0]> = {}) {
  return {
    filePath: "/private/media/source-video.mp4",
    mimeType: "video/mp4",
    chunkSizeBytes: ALIGNED_CHUNK_SIZE,
    providerVideoId: null,
    resumableSessionUrl: null,
    metadata: {
      title: "测试标题",
      description: "测试描述",
      tags: ["策略", "YouTube"],
      categoryId: "22",
      privacyStatus: "private" as const,
      publishAt: "2026-08-01T00:00:00.000Z",
    },
    ...overrides,
  };
}

function baseDependencies(
  bytes: Uint8Array,
  responders: FetchResponder[],
  filePath = "/private/media/source-video.mp4",
) {
  const file = createFileFake(filePath, bytes);
  const fetchState = createFetchFake(responders);
  const progress: YouTubeUploadProgress[] = [];
  const events: string[] = [];

  return {
    fetchMock: fetchState.fetchMock,
    fetchCalls: fetchState.calls,
    statFile: file.statFile,
    readFileChunk: file.readFileChunk,
    readCalls: file.readCalls,
    progress,
    events,
    persistSessionUrl: vi.fn(async (sessionUrl: string) => {
      events.push(`persist:${sessionUrl}`);
    }),
    persistProviderVideoId: vi.fn(async (providerVideoId: string) => {
      events.push(`persistVideoId:${providerVideoId}`);
    }),
    getAccessToken: vi.fn<
      (input?: { forceRefresh?: boolean }) => Promise<string>
    >(async ({ forceRefresh }: { forceRefresh?: boolean } = {}) => {
      return forceRefresh ? "refreshed-access-token" : "access-token";
    }),
    onProgress: (value: YouTubeUploadProgress) => {
      progress.push(value);
      events.push(`progress:${value.acknowledgedBytes}`);
    },
  };
}

describe("uploadToYouTube", () => {
  it("returns completed immediately when providerVideoId already exists", async () => {
    const fetchMock = vi.fn();
    const statFile = vi.fn();
    const readFileChunk = vi.fn();

    const result = await uploadToYouTube(baseInput({ providerVideoId: "video-existing" }), {
      fetch: fetchMock,
      getAccessToken: vi.fn(),
      statFile,
      readFileChunk,
      persistSessionUrl: vi.fn(),
      persistProviderVideoId: vi.fn(),
      onProgress: vi.fn(),
    });

    expect(result).toEqual({
      outcome: "already_completed",
      providerVideoId: "video-existing",
      processingStatus: "unknown",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(statFile).not.toHaveBeenCalled();
    expect(readFileChunk).not.toHaveBeenCalled();
  });

  it("starts a resumable session, persists it before uploading bytes, retries 401 with refresh, handles partial 308 acknowledgements, and returns the final video id", async () => {
    const bytes = makeVideoBytes(700_000);
    const sessionUrl = trustedSessionUrl("abc123");
    const deps = baseDependencies(bytes, [
      async (input, init) => {
        const url = new URL(String(input));
        expect(url.origin + url.pathname).toBe(
          "https://www.googleapis.com/upload/youtube/v3/videos",
        );
        expect(url.searchParams.get("uploadType")).toBe("resumable");
        expect(url.searchParams.get("part")).toBe("snippet,status");
        expect(init?.method).toBe("POST");
        expect(new Headers(init?.headers).get("authorization")).toBe(
          "Bearer access-token",
        );
        expect(new Headers(init?.headers).get("x-upload-content-length")).toBe(
          String(bytes.byteLength),
        );
        expect(new Headers(init?.headers).get("x-upload-content-type")).toBe("video/mp4");
        expect(new Headers(init?.headers).get("content-type")).toBe("application/json; charset=utf-8");
        expect(JSON.parse(String(init?.body))).toEqual({
          snippet: {
            title: "测试标题",
            description: "测试描述",
            tags: ["策略", "YouTube"],
            categoryId: "22",
          },
          status: {
            privacyStatus: "private",
            publishAt: "2026-08-01T00:00:00.000Z",
          },
        });
        return new Response(null, {
          status: 200,
          headers: { location: sessionUrl },
        });
      },
      async (_input, init) => {
        const headers = new Headers(init?.headers);
        expect(init?.method).toBe("PUT");
        expect(headers.get("authorization")).toBe("Bearer access-token");
        expect(headers.get("content-type")).toBe("video/mp4");
        expect(headers.get("content-length")).toBe(String(ALIGNED_CHUNK_SIZE));
        expect(headers.get("content-range")).toBe(
          `bytes 0-${ALIGNED_CHUNK_SIZE - 1}/${bytes.byteLength}`,
        );
        await expectChunkBody(init?.body, bytes.slice(0, ALIGNED_CHUNK_SIZE), { full: true });
        return new Response(null, {
          status: 308,
          headers: { range: `bytes=0-${ALIGNED_CHUNK_SIZE - 1}` },
        });
      },
      async () => new Response(null, { status: 401 }),
      async (_input, init) => {
        const headers = new Headers(init?.headers);
        expect(headers.get("authorization")).toBe("Bearer refreshed-access-token");
        expect(headers.get("content-length")).toBe(String(bytes.byteLength - ALIGNED_CHUNK_SIZE));
        expect(headers.get("content-range")).toBe(
          `bytes ${ALIGNED_CHUNK_SIZE}-${bytes.byteLength - 1}/${bytes.byteLength}`,
        );
        await expectChunkBody(init?.body, bytes.slice(ALIGNED_CHUNK_SIZE));
        return new Response(null, {
          status: 308,
          headers: { range: "bytes=0-599999" },
        });
      },
      async (_input, init) => {
        const headers = new Headers(init?.headers);
        expect(headers.get("authorization")).toBe("Bearer refreshed-access-token");
        expect(headers.get("content-length")).toBe(String(bytes.byteLength - 600_000));
        expect(headers.get("content-range")).toBe(`bytes 600000-${bytes.byteLength - 1}/${bytes.byteLength}`);
        await expectChunkBody(init?.body, bytes.slice(600_000));
        return jsonResponse({ id: "video-123" }, { status: 200 });
      },
      async (input, init) => {
        deps.events.push("processingLookup");
        const url = new URL(String(input));
        expect(url.origin + url.pathname).toBe(
          "https://www.googleapis.com/youtube/v3/videos",
        );
        expect(url.searchParams.get("part")).toBe("status,processingDetails");
        expect(url.searchParams.get("id")).toBe("video-123");
        expect(init?.method).toBe("GET");
        expect(new Headers(init?.headers).get("authorization")).toBe(
          "Bearer refreshed-access-token",
        );
        return jsonResponse({
          items: [
            {
              id: "video-123",
              processingDetails: { processingStatus: "succeeded" },
            },
          ],
        });
      },
    ]);

    const result = await uploadToYouTube(baseInput(), {
      fetch: deps.fetchMock,
        getAccessToken: deps.getAccessToken,
        statFile: deps.statFile,
        readFileChunk: deps.readFileChunk,
        persistSessionUrl: deps.persistSessionUrl,
        persistProviderVideoId: deps.persistProviderVideoId,
        onProgress: deps.onProgress,
    });

    expect(result).toEqual({
      outcome: "uploaded",
      providerVideoId: "video-123",
      processingStatus: "completed",
    });
    expect(deps.persistSessionUrl).toHaveBeenCalledWith(sessionUrl);
    expect(deps.events.indexOf(`persist:${sessionUrl}`)).toBeLessThan(
      deps.events.indexOf(`progress:${ALIGNED_CHUNK_SIZE}`),
    );
    expect(deps.events.indexOf("persistVideoId:video-123")).toBeLessThan(
      deps.events.lastIndexOf(`progress:${bytes.byteLength}`),
    );
    expect(deps.events.indexOf("persistVideoId:video-123")).toBeLessThan(
      deps.events.indexOf("processingLookup"),
    );
    expect(deps.progress.map((entry) => entry.acknowledgedBytes)).toEqual([
      ALIGNED_CHUNK_SIZE,
      600_000,
      bytes.byteLength,
    ]);
    expect(deps.progress.every((entry) => entry.totalBytes === bytes.byteLength)).toBe(true);
    expect(deps.readCalls).toEqual([
      {
        path: "/private/media/source-video.mp4",
        start: 0,
        endExclusive: ALIGNED_CHUNK_SIZE,
      },
      {
        path: "/private/media/source-video.mp4",
        start: ALIGNED_CHUNK_SIZE,
        endExclusive: bytes.byteLength,
      },
      {
        path: "/private/media/source-video.mp4",
        start: 600_000,
        endExclusive: bytes.byteLength,
      },
    ]);
    expect(deps.readCalls.every((call) => call.endExclusive - call.start <= ALIGNED_CHUNK_SIZE)).toBe(
      true,
    );
    expect(deps.getAccessToken.mock.calls).toEqual([
      [],
      [{ forceRefresh: true }],
    ]);
  });

  it("resumes an existing session by querying committed offset instead of creating a new session", async () => {
    const bytes = makeVideoBytes(800_000);
    const sessionUrl = trustedSessionUrl("resume");
    const deps = baseDependencies(bytes, [
      async (_input, init) => {
        const headers = new Headers(init?.headers);
        expect(init?.method).toBe("PUT");
        expect(headers.get("content-length")).toBe("0");
        expect(headers.get("content-range")).toBe(`bytes */${bytes.byteLength}`);
        return new Response(null, {
          status: 308,
          headers: { range: "bytes=0-524287" },
        });
      },
      async (_input, init) => {
        const headers = new Headers(init?.headers);
        expect(headers.get("content-range")).toBe(`bytes 524288-${bytes.byteLength - 1}/${bytes.byteLength}`);
        await expectChunkBody(init?.body, bytes.slice(524_288));
        return jsonResponse({ id: "video-resumed" }, { status: 200 });
      },
      async () =>
        jsonResponse({
          items: [{ id: "video-resumed", processingDetails: { processingStatus: "processing" } }],
        }),
    ]);

    const result = await uploadToYouTube(
      baseInput({
        resumableSessionUrl: sessionUrl,
        metadata: {
          title: "恢复上传",
          description: "恢复描述",
          tags: ["恢复"],
          categoryId: "22",
          privacyStatus: "private",
          publishAt: "2026-08-01T00:00:00.000Z",
        },
      }),
      {
        fetch: deps.fetchMock,
        getAccessToken: deps.getAccessToken,
        statFile: deps.statFile,
        readFileChunk: deps.readFileChunk,
        persistSessionUrl: deps.persistSessionUrl,
        persistProviderVideoId: deps.persistProviderVideoId,
        onProgress: deps.onProgress,
      },
    );

    expect(result).toEqual({
      outcome: "uploaded",
      providerVideoId: "video-resumed",
      processingStatus: "processing",
    });
    expect(deps.fetchCalls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `PUT ${sessionUrl}`,
      `PUT ${sessionUrl}`,
      "GET https://www.googleapis.com/youtube/v3/videos?part=status%2CprocessingDetails&id=video-resumed",
    ]);
    expect(deps.persistSessionUrl).not.toHaveBeenCalled();
    expect(deps.progress.map((entry) => entry.acknowledgedBytes)).toEqual([
      524_288,
      bytes.byteLength,
    ]);
  });

  it("returns the provider id from a completed persisted session probe without reading or uploading file chunks", async () => {
    const bytes = makeVideoBytes(800_000);
    const sessionUrl = trustedSessionUrl("already-complete");
    const deps = baseDependencies(bytes, [
      async (_input, init) => {
        const headers = new Headers(init?.headers);
        expect(init?.method).toBe("PUT");
        expect(headers.get("content-length")).toBe("0");
        expect(headers.get("content-range")).toBe(`bytes */${bytes.byteLength}`);
        return jsonResponse({ id: "video-probed" }, { status: 200 });
      },
      async (input, init) => {
        deps.events.push("processingLookup");
        const url = new URL(String(input));
        expect(url.origin + url.pathname).toBe(
          "https://www.googleapis.com/youtube/v3/videos",
        );
        expect(url.searchParams.get("id")).toBe("video-probed");
        expect(init?.method).toBe("GET");
        return jsonResponse({
          items: [{ id: "video-probed", processingDetails: { processingStatus: "succeeded" } }],
        });
      },
    ]);

    const result = await uploadToYouTube(baseInput({ resumableSessionUrl: sessionUrl }), {
      fetch: deps.fetchMock,
      getAccessToken: deps.getAccessToken,
      statFile: deps.statFile,
      readFileChunk: deps.readFileChunk,
      persistSessionUrl: deps.persistSessionUrl,
      persistProviderVideoId: deps.persistProviderVideoId,
      onProgress: deps.onProgress,
    });

    expect(result).toEqual({
      outcome: "uploaded",
      providerVideoId: "video-probed",
      processingStatus: "completed",
    });
    expect(deps.fetchCalls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `PUT ${sessionUrl}`,
      "GET https://www.googleapis.com/youtube/v3/videos?part=status%2CprocessingDetails&id=video-probed",
    ]);
    expect(deps.persistSessionUrl).not.toHaveBeenCalled();
    expect(deps.events.indexOf("persistVideoId:video-probed")).toBeLessThan(
      deps.events.indexOf(`progress:${bytes.byteLength}`),
    );
    expect(deps.events.indexOf("persistVideoId:video-probed")).toBeLessThan(
      deps.events.indexOf("processingLookup"),
    );
    expect(deps.readFileChunk).not.toHaveBeenCalled();
    expect(deps.progress.map((entry) => entry.acknowledgedBytes)).toEqual([
      bytes.byteLength,
    ]);
  });

  it.each([
    {
      name: "http scheme",
      url: "http://www.googleapis.com/upload/youtube/v3/videos?upload_id=evil",
    },
    {
      name: "wrong host",
      url: "https://evil.example/upload/youtube/v3/videos?upload_id=evil",
    },
    {
      name: "credentials",
      url: "https://user:pass@www.googleapis.com/upload/youtube/v3/videos?upload_id=evil",
    },
    {
      name: "wrong path",
      url: "https://www.googleapis.com/upload/youtube/v3/playlistItems?upload_id=evil",
    },
  ])("rejects untrusted persisted session url before stat/token/network: $name", async ({ url }) => {
    const fetchMock = vi.fn();
    const getAccessToken = vi.fn();
    const statFile = vi.fn();
    const readFileChunk = vi.fn();
    const persistSessionUrl = vi.fn();
    const persistProviderVideoId = vi.fn();

    const failure = await uploadToYouTube(baseInput({ resumableSessionUrl: url }), {
      fetch: fetchMock,
      getAccessToken,
      statFile,
      readFileChunk,
      persistSessionUrl,
      persistProviderVideoId,
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(YouTubeUploadError);
    expect(failure).toMatchObject({
      code: "YOUTUBE_UPLOAD_INVALID_SESSION_URL",
      category: "provider_error",
      retryable: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getAccessToken).not.toHaveBeenCalled();
    expect(statFile).not.toHaveBeenCalled();
    expect(readFileChunk).not.toHaveBeenCalled();
    expect(persistSessionUrl).not.toHaveBeenCalled();
    expectNoSecrets(failure, [url]);
  });

  it.each([
    "http://www.googleapis.com/upload/youtube/v3/videos?upload_id=evil",
    "https://evil.example/upload/youtube/v3/videos?upload_id=evil",
    "https://user:pass@www.googleapis.com/upload/youtube/v3/videos?upload_id=evil",
    "https://www.googleapis.com/upload/youtube/v3/channels?upload_id=evil",
  ])("rejects untrusted provider Location before persisting or reading bytes: %s", async (location) => {
    const bytes = makeVideoBytes(400_000);
    const deps = baseDependencies(bytes, [
      async () =>
        new Response(null, {
          status: 200,
          headers: { location },
        }),
    ]);

    const failure = await uploadToYouTube(baseInput(), {
      fetch: deps.fetchMock,
      getAccessToken: deps.getAccessToken,
      statFile: deps.statFile,
      readFileChunk: deps.readFileChunk,
      persistSessionUrl: deps.persistSessionUrl,
      persistProviderVideoId: deps.persistProviderVideoId,
      onProgress: deps.onProgress,
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(YouTubeUploadError);
    expect(failure).toMatchObject({
      code: "YOUTUBE_UPLOAD_INVALID_SESSION_URL",
      category: "provider_error",
      retryable: false,
    });
    expect(deps.persistSessionUrl).not.toHaveBeenCalled();
    expect(deps.readFileChunk).not.toHaveBeenCalled();
    expectNoSecrets(failure, [location]);
  });

  it("fails with a retryable provider error when a 308 acknowledgement does not advance progress", async () => {
    const bytes = makeVideoBytes(800_000);
    const sessionUrl = trustedSessionUrl("no-progress");
    const deps = baseDependencies(bytes, [
      async () =>
        new Response(null, {
          status: 308,
          headers: { range: "bytes=0-524287" },
        }),
      async () =>
        new Response(null, {
          status: 308,
          headers: { range: "bytes=0-524287" },
        }),
    ]);

    const failure = await uploadToYouTube(baseInput({ resumableSessionUrl: sessionUrl }), {
      fetch: deps.fetchMock,
      getAccessToken: deps.getAccessToken,
      statFile: deps.statFile,
      readFileChunk: deps.readFileChunk,
      persistSessionUrl: deps.persistSessionUrl,
      persistProviderVideoId: deps.persistProviderVideoId,
      onProgress: deps.onProgress,
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(YouTubeUploadError);
    expect(failure).toMatchObject({
      code: "YOUTUBE_UPLOAD_NO_PROGRESS",
      category: "provider_error",
      retryable: true,
    });
    expect(deps.fetchMock).toHaveBeenCalledTimes(2);
    expect(deps.progress.map((entry) => entry.acknowledgedBytes)).toEqual([524_288]);
  });

  it("returns unknown processing status after persisting provider id when processing lookup fails", async () => {
    const bytes = makeVideoBytes(400_000);
    const sessionUrl = trustedSessionUrl("processing-unknown");
    const deps = baseDependencies(bytes, [
      async () =>
        new Response(null, {
          status: 200,
          headers: { location: sessionUrl },
        }),
      async () => jsonResponse({ id: "video-unknown" }, { status: 200 }),
      async () => jsonResponse({ items: [] }, { status: 200 }),
    ]);

    const result = await uploadToYouTube(baseInput(), {
      fetch: deps.fetchMock,
      getAccessToken: deps.getAccessToken,
      statFile: deps.statFile,
      readFileChunk: deps.readFileChunk,
      persistSessionUrl: deps.persistSessionUrl,
      persistProviderVideoId: deps.persistProviderVideoId,
      onProgress: deps.onProgress,
    });

    expect(result).toEqual({
      outcome: "uploaded",
      providerVideoId: "video-unknown",
      processingStatus: "unknown",
    });
    expect(deps.persistProviderVideoId).toHaveBeenCalledWith("video-unknown");
    expect(deps.fetchMock).toHaveBeenCalledTimes(3);
  });

  it("fails with a sanitized retryable boundary error when persisting provider id fails", async () => {
    const bytes = makeVideoBytes(400_000);
    const sessionUrl = trustedSessionUrl("persist-video-id-fail");
    const deps = baseDependencies(bytes, [
      async () =>
        new Response(null, {
          status: 200,
          headers: { location: sessionUrl },
        }),
      async () => jsonResponse({ id: "video-persist-fail" }, { status: 200 }),
    ]);
    deps.persistProviderVideoId.mockRejectedValueOnce(
      new Error(`persist failed secret-access-token ${sessionUrl} /private/media/source-video.mp4`),
    );

    const failure = await uploadToYouTube(baseInput(), {
      fetch: deps.fetchMock,
      getAccessToken: deps.getAccessToken,
      statFile: deps.statFile,
      readFileChunk: deps.readFileChunk,
      persistSessionUrl: deps.persistSessionUrl,
      persistProviderVideoId: deps.persistProviderVideoId,
      onProgress: deps.onProgress,
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(YouTubeUploadError);
    expect(failure).toMatchObject({
      code: "YOUTUBE_UPLOAD_BOUNDARY_ERROR",
      category: "provider_error",
      retryable: true,
    });
    expect(deps.progress).toHaveLength(0);
    expect(deps.fetchMock).toHaveBeenCalledTimes(2);
    expectNoSecrets(failure, [
      "secret-access-token",
      sessionUrl,
      "/private/media/source-video.mp4",
    ]);
  });

  it("shields onProgress exceptions so they do not change the upload result", async () => {
    const bytes = makeVideoBytes(400_000);
    const sessionUrl = trustedSessionUrl("progress-throws");
    const deps = baseDependencies(bytes, [
      async () =>
        new Response(null, {
          status: 200,
          headers: { location: sessionUrl },
        }),
      async () => jsonResponse({ id: "video-progress" }, { status: 200 }),
      async () =>
        jsonResponse({
          items: [{ id: "video-progress", processingDetails: { processingStatus: "succeeded" } }],
        }),
    ]);

    const result = await uploadToYouTube(baseInput(), {
      fetch: deps.fetchMock,
      getAccessToken: deps.getAccessToken,
      statFile: deps.statFile,
      readFileChunk: deps.readFileChunk,
      persistSessionUrl: deps.persistSessionUrl,
      persistProviderVideoId: deps.persistProviderVideoId,
      onProgress: () => {
        throw new Error("progress secret should not escape");
      },
    });

    expect(result).toEqual({
      outcome: "uploaded",
      providerVideoId: "video-progress",
      processingStatus: "completed",
    });
  });

  it("passes the optional signal to stat, read, and every YouTube fetch request", async () => {
    const bytes = makeVideoBytes(400_000);
    const sessionUrl = trustedSessionUrl("signal-threading");
    const controller = new AbortController();
    const deps = baseDependencies(bytes, [
      async (_input, init) => {
        expect(init?.signal).toBe(controller.signal);
        return new Response(null, {
          status: 200,
          headers: { location: sessionUrl },
        });
      },
      async (_input, init) => {
        expect(init?.signal).toBe(controller.signal);
        return jsonResponse({ id: "video-signal" }, { status: 200 });
      },
      async (_input, init) => {
        expect(init?.signal).toBe(controller.signal);
        return jsonResponse({
          items: [{ id: "video-signal", processingDetails: { processingStatus: "succeeded" } }],
        });
      },
    ]);
    deps.statFile.mockImplementationOnce(
      async (path: string, signal?: AbortSignal) => {
        expect(path).toBe("/private/media/source-video.mp4");
        expect(signal).toBe(controller.signal);
        return { size: bytes.byteLength };
      },
    );
    deps.readFileChunk.mockImplementationOnce(
      async (
        path: string,
        start: number,
        endExclusive: number,
        signal?: AbortSignal,
      ) => {
        expect(path).toBe("/private/media/source-video.mp4");
        expect(start).toBe(0);
        expect(endExclusive).toBe(bytes.byteLength);
        expect(signal).toBe(controller.signal);
        return bytes.slice(start, endExclusive);
      },
    );

    const result = await uploadToYouTube(
      { ...baseInput(), signal: controller.signal },
      {
        fetch: deps.fetchMock,
        getAccessToken: deps.getAccessToken,
        statFile: deps.statFile,
        readFileChunk: deps.readFileChunk,
        persistSessionUrl: deps.persistSessionUrl,
        persistProviderVideoId: deps.persistProviderVideoId,
        onProgress: deps.onProgress,
      },
    );

    expect(result.processingStatus).toBe("completed");
    expect(deps.fetchMock).toHaveBeenCalledTimes(3);
  });

  it("stops after stat cancellation before any YouTube request starts", async () => {
    const bytes = makeVideoBytes(300_000);
    const controller = new AbortController();
    const deps = baseDependencies(bytes, []);
    deps.statFile.mockImplementationOnce(async () => {
      controller.abort();
      return { size: bytes.byteLength };
    });

    await expect(
      uploadToYouTube(
        { ...baseInput(), signal: controller.signal },
        {
          fetch: deps.fetchMock,
          getAccessToken: deps.getAccessToken,
          statFile: deps.statFile,
          readFileChunk: deps.readFileChunk,
          persistSessionUrl: deps.persistSessionUrl,
          persistProviderVideoId: deps.persistProviderVideoId,
          onProgress: deps.onProgress,
        },
      ),
    ).rejects.toBeDefined();

    expect(deps.fetchMock).not.toHaveBeenCalled();
    expect(deps.getAccessToken).not.toHaveBeenCalled();
    expect(deps.readFileChunk).not.toHaveBeenCalled();
  });

  it("stops after read cancellation before sending the upload chunk request", async () => {
    const bytes = makeVideoBytes(400_000);
    const sessionUrl = trustedSessionUrl("abort-before-put");
    const controller = new AbortController();
    const deps = baseDependencies(bytes, [
      async () => {
        return new Response(null, {
          status: 200,
          headers: { location: sessionUrl },
        });
      },
    ]);
    deps.readFileChunk.mockImplementationOnce(
      async (_path: string, start: number, endExclusive: number) => {
        controller.abort();
        return bytes.slice(start, endExclusive);
      },
    );

    await expect(
      uploadToYouTube(
        { ...baseInput(), signal: controller.signal },
        {
          fetch: deps.fetchMock,
          getAccessToken: deps.getAccessToken,
          statFile: deps.statFile,
          readFileChunk: deps.readFileChunk,
          persistSessionUrl: deps.persistSessionUrl,
          persistProviderVideoId: deps.persistProviderVideoId,
          onProgress: deps.onProgress,
        },
      ),
    ).rejects.toBeDefined();

    expect(deps.fetchCalls.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet%2Cstatus",
    ]);
  });

  it("stops before processing status lookup when cancelled after persisting the provider video id", async () => {
    const bytes = makeVideoBytes(400_000);
    const sessionUrl = trustedSessionUrl("abort-before-status");
    const controller = new AbortController();
    const deps = baseDependencies(bytes, [
      async () => {
        return new Response(null, {
          status: 200,
          headers: { location: sessionUrl },
        });
      },
      async () => {
        return jsonResponse({ id: "video-no-status" }, { status: 200 });
      },
    ]);
    deps.persistProviderVideoId.mockImplementationOnce(async () => {
      controller.abort();
    });

    await expect(
      uploadToYouTube(
        { ...baseInput(), signal: controller.signal },
        {
          fetch: deps.fetchMock,
          getAccessToken: deps.getAccessToken,
          statFile: deps.statFile,
          readFileChunk: deps.readFileChunk,
          persistSessionUrl: deps.persistSessionUrl,
          persistProviderVideoId: deps.persistProviderVideoId,
          onProgress: deps.onProgress,
        },
      ),
    ).rejects.toBeDefined();

    expect(deps.fetchCalls.map((call) => `${call.method} ${call.url}`)).toEqual([
      "POST https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet%2Cstatus",
      `PUT ${sessionUrl}`,
    ]);
  });

  it("treats a 308 status query without Range as offset zero", async () => {
    const bytes = makeVideoBytes(300_000);
    const sessionUrl = trustedSessionUrl("restart-from-zero");
    const deps = baseDependencies(bytes, [
      async (_input, init) => {
        expect(new Headers(init?.headers).get("content-range")).toBe(`bytes */${bytes.byteLength}`);
        return new Response(null, { status: 308 });
      },
      async (_input, init) => {
        expect(new Headers(init?.headers).get("content-range")).toBe(`bytes 0-${bytes.byteLength - 1}/${bytes.byteLength}`);
        await expectChunkBody(init?.body, bytes, { full: true });
        return jsonResponse({ id: "video-zero" }, { status: 200 });
      },
      async () =>
        jsonResponse({
          items: [{ id: "video-zero", processingDetails: { processingStatus: "succeeded" } }],
        }),
    ]);

    const result = await uploadToYouTube(baseInput({ resumableSessionUrl: sessionUrl }), {
      fetch: deps.fetchMock,
      getAccessToken: deps.getAccessToken,
      statFile: deps.statFile,
      readFileChunk: deps.readFileChunk,
      persistSessionUrl: deps.persistSessionUrl,
      persistProviderVideoId: deps.persistProviderVideoId,
      onProgress: deps.onProgress,
    });

    expect(result.processingStatus).toBe("completed");
    expect(deps.progress.map((entry) => entry.acknowledgedBytes)).toEqual([
      0,
      bytes.byteLength,
    ]);
  });

  it.each([
    { range: "items=0-10", expectedCode: "YOUTUBE_RANGE_INVALID_FORMAT" },
    { range: "bytes=5-4", expectedCode: "YOUTUBE_RANGE_INVALID_FORMAT" },
    { range: "bytes=0-900000", expectedCode: "YOUTUBE_RANGE_OUT_OF_RANGE" },
  ])(
    "rejects invalid provider Range headers: $range",
    async ({ range, expectedCode }) => {
      const bytes = makeVideoBytes(400_000);
      const deps = baseDependencies(bytes, [
        async () =>
          new Response(null, {
            status: 308,
            headers: { range },
          }),
      ]);

      await expect(
        uploadToYouTube(baseInput({ resumableSessionUrl: trustedSessionUrl("bad-range") }), {
          fetch: deps.fetchMock,
          getAccessToken: deps.getAccessToken,
          statFile: deps.statFile,
          readFileChunk: deps.readFileChunk,
          persistSessionUrl: deps.persistSessionUrl,
          persistProviderVideoId: deps.persistProviderVideoId,
          onProgress: deps.onProgress,
        }),
      ).rejects.toMatchObject({
        code: expectedCode,
        category: "provider_error",
      });
    },
  );

  it("keeps token-provider network failures retryable", async () => {
    const bytes = makeVideoBytes(300_000);

    const failure = await uploadToYouTube(baseInput(), {
      fetch: vi.fn(),
      getAccessToken: vi.fn(async () => {
        throw new TypeError("token endpoint network failure");
      }),
      statFile: vi.fn(async () => ({ size: bytes.byteLength })),
      readFileChunk: vi.fn(async () => bytes),
      persistSessionUrl: vi.fn(),
      persistProviderVideoId: vi.fn(),
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(YouTubeUploadError);
    expect(failure).toMatchObject({
      code: "YOUTUBE_UPLOAD_NETWORK_ERROR",
      category: "retryable_network",
      retryable: true,
    });
  });

  it("rejects invalid local metadata, invalid chunk sizes, and empty files before any network call", async () => {
    const bytes = makeVideoBytes(10);
    const fetchMock = vi.fn();
    const getAccessToken = vi.fn();
    const persistSessionUrl = vi.fn();
    const readFileChunk = vi.fn();

    await expect(
      uploadToYouTube(
        baseInput({
          chunkSizeBytes: 300_000,
        }),
        {
          fetch: fetchMock,
          getAccessToken,
          statFile: vi.fn(async () => ({ size: bytes.byteLength })),
          readFileChunk,
          persistSessionUrl,
          persistProviderVideoId: vi.fn(),
        },
      ),
    ).rejects.toMatchObject({
      code: "YOUTUBE_UPLOAD_INVALID_CHUNK_SIZE",
      category: "invalid_metadata",
    });

    await expect(
      uploadToYouTube(
        baseInput({
          metadata: {
            title: "bad publishAt",
            description: "bad publishAt",
            tags: [],
            categoryId: "22",
            privacyStatus: "public",
            publishAt: "2026-08-01T00:00:00.000Z",
          },
        }),
        {
          fetch: fetchMock,
          getAccessToken,
          statFile: vi.fn(async () => ({ size: bytes.byteLength })),
          readFileChunk,
          persistSessionUrl,
          persistProviderVideoId: vi.fn(),
        },
      ),
    ).rejects.toMatchObject({
      code: "YOUTUBE_UPLOAD_INVALID_METADATA",
      category: "invalid_metadata",
    });

    await expect(
      uploadToYouTube(baseInput(), {
        fetch: fetchMock,
        getAccessToken,
        statFile: vi.fn(async () => ({ size: 0 })),
        readFileChunk,
        persistSessionUrl,
        persistProviderVideoId: vi.fn(),
      }),
    ).rejects.toMatchObject({
      code: "YOUTUBE_UPLOAD_EMPTY_FILE",
      category: "invalid_metadata",
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getAccessToken).not.toHaveBeenCalled();
    expect(readFileChunk).not.toHaveBeenCalled();
  });

  it("classifies nested Google quota and invalid metadata errors without leaking secrets", async () => {
    const bytes = makeVideoBytes(400_000);
    const sessionUrl = trustedSessionUrl("private-session");
    const accessToken = "secret-access-token";
    const deps = baseDependencies(bytes, [
      async () =>
        jsonResponse(
          {
            error: {
              code: 403,
              message: "quota message with raw body",
              errors: [{ reason: "quotaExceeded", message: "quota" }],
            },
          },
          { status: 403 },
        ),
    ], "/local/private/video.mp4");
    deps.getAccessToken.mockImplementation(async () => accessToken);

    const quotaFailure = await uploadToYouTube(
      baseInput({ filePath: "/local/private/video.mp4" }),
      {
        fetch: deps.fetchMock,
        getAccessToken: deps.getAccessToken,
        statFile: deps.statFile,
        readFileChunk: deps.readFileChunk,
        persistSessionUrl: deps.persistSessionUrl,
        persistProviderVideoId: deps.persistProviderVideoId,
      },
    ).catch((error: unknown) => error);

    expect(quotaFailure).toBeInstanceOf(YouTubeUploadError);
    const quotaError = quotaFailure as YouTubeUploadError;

    expect(quotaError).toMatchObject({
      code: "YOUTUBE_UPLOAD_QUOTA_EXCEEDED",
      category: "quota",
      retryable: true,
    });
    expect(`${quotaError.message} ${JSON.stringify(quotaError)}`).not.toContain(accessToken);
    expect(`${quotaError.message} ${JSON.stringify(quotaError)}`).not.toContain(sessionUrl);
    expect(`${quotaError.message} ${JSON.stringify(quotaError)}`).not.toContain("/local/private/video.mp4");
    expect(`${quotaError.message} ${JSON.stringify(quotaError)}`).not.toContain("quota message with raw body");

    const invalidMetadataDeps = baseDependencies(bytes, [
      async () =>
        jsonResponse(
          {
            error: {
              code: 400,
              errors: [{ reason: "invalidPublishAt" }],
            },
          },
          { status: 400 },
        ),
    ]);

    await expect(
      uploadToYouTube(baseInput(), {
        fetch: invalidMetadataDeps.fetchMock,
        getAccessToken: invalidMetadataDeps.getAccessToken,
        statFile: invalidMetadataDeps.statFile,
        readFileChunk: invalidMetadataDeps.readFileChunk,
        persistSessionUrl: invalidMetadataDeps.persistSessionUrl,
        persistProviderVideoId: invalidMetadataDeps.persistProviderVideoId,
      }),
    ).rejects.toMatchObject({
      code: "YOUTUBE_UPLOAD_INVALID_METADATA",
      category: "invalid_metadata",
      retryable: false,
    });
  });

  it("classifies generic provider failures without leaking secrets", async () => {
    const bytes = makeVideoBytes(400_000);
    const accessToken = "secret-access-token";
    const deps = baseDependencies(bytes, [
      async () =>
        jsonResponse(
          {
            error: {
              code: 500,
              message: "backend exploded with secret raw body",
              errors: [{ reason: "backendError" }],
            },
          },
          { status: 500 },
        ),
    ], "/local/private/provider-error.mp4");
    deps.getAccessToken.mockImplementation(async () => accessToken);

    const providerFailure = await uploadToYouTube(
      baseInput({ filePath: "/local/private/provider-error.mp4" }),
      {
        fetch: deps.fetchMock,
        getAccessToken: deps.getAccessToken,
        statFile: deps.statFile,
        readFileChunk: deps.readFileChunk,
        persistSessionUrl: deps.persistSessionUrl,
        persistProviderVideoId: deps.persistProviderVideoId,
      },
    ).catch((error: unknown) => error);

    expect(providerFailure).toBeInstanceOf(YouTubeUploadError);
    const providerError = providerFailure as YouTubeUploadError;

    expect(providerError).toMatchObject({
      code: "YOUTUBE_UPLOAD_PROVIDER_ERROR",
      category: "provider_error",
      retryable: true,
    });
    expect(`${providerError.message} ${JSON.stringify(providerError)}`).not.toContain(accessToken);
    expect(`${providerError.message} ${JSON.stringify(providerError)}`).not.toContain(
      "/local/private/provider-error.mp4",
    );
    expect(`${providerError.message} ${JSON.stringify(providerError)}`).not.toContain(
      "backend exploded with secret raw body",
    );
  });

  it("keeps generic forbidden provider failures out of the reauthorization bucket", async () => {
    const bytes = makeVideoBytes(300_000);
    const deps = baseDependencies(bytes, [
      async () =>
        jsonResponse(
          {
            error: {
              code: 403,
              errors: [{ reason: "forbidden" }],
            },
          },
          { status: 403 },
        ),
    ]);

    await expect(
      uploadToYouTube(baseInput(), {
        fetch: deps.fetchMock,
        getAccessToken: deps.getAccessToken,
        statFile: deps.statFile,
        readFileChunk: deps.readFileChunk,
        persistSessionUrl: deps.persistSessionUrl,
        persistProviderVideoId: deps.persistProviderVideoId,
      }),
    ).rejects.toMatchObject({
      code: "YOUTUBE_UPLOAD_PROVIDER_ERROR",
      category: "provider_error",
    });
  });

  it("sanitizes stat, read, and session persistence callback exceptions into retryable boundary errors", async () => {
    const bytes = makeVideoBytes(300_000);
    const sessionLeak = trustedSessionUrl("persist-session-leak");
    const secrets = [
      "secret-access-token",
      "/private/media/source-video.mp4",
      sessionLeak,
    ];

    const statFailure = await uploadToYouTube(baseInput(), {
      fetch: vi.fn(),
      getAccessToken: vi.fn(),
      statFile: vi.fn(async () => {
        throw new DOMException(
          `stat failed ${secrets[0]} ${secrets[1]} ${secrets[2]}`,
          "AbortError",
        );
      }),
      readFileChunk: vi.fn(),
      persistSessionUrl: vi.fn(),
      persistProviderVideoId: vi.fn(),
    }).catch((error: unknown) => error);

    expect(statFailure).toBeInstanceOf(YouTubeUploadError);
    expect(statFailure).toMatchObject({
      code: "YOUTUBE_UPLOAD_BOUNDARY_ERROR",
      category: "provider_error",
      retryable: true,
    });
    expectNoSecrets(statFailure, secrets);

    const readDeps = baseDependencies(bytes, [
      async () =>
        new Response(null, {
          status: 200,
          headers: { location: trustedSessionUrl("read-fail") },
        }),
    ]);
    readDeps.readFileChunk.mockRejectedValueOnce(
      new Error(`read failed ${secrets[0]} ${secrets[1]} ${secrets[2]}`),
    );

    const readFailure = await uploadToYouTube(baseInput(), {
      fetch: readDeps.fetchMock,
      getAccessToken: readDeps.getAccessToken,
      statFile: readDeps.statFile,
      readFileChunk: readDeps.readFileChunk,
      persistSessionUrl: readDeps.persistSessionUrl,
      persistProviderVideoId: readDeps.persistProviderVideoId,
    }).catch((error: unknown) => error);

    expect(readFailure).toBeInstanceOf(YouTubeUploadError);
    expect(readFailure).toMatchObject({
      code: "YOUTUBE_UPLOAD_BOUNDARY_ERROR",
      category: "provider_error",
      retryable: true,
    });
    expectNoSecrets(readFailure, secrets);

    const persistDeps = baseDependencies(bytes, [
      async () =>
        new Response(null, {
          status: 200,
          headers: { location: sessionLeak },
        }),
    ]);
    persistDeps.persistSessionUrl.mockRejectedValueOnce(
      new Error(`persist failed ${secrets[0]} ${secrets[1]} ${secrets[2]}`),
    );

    const persistFailure = await uploadToYouTube(baseInput(), {
      fetch: persistDeps.fetchMock,
      getAccessToken: persistDeps.getAccessToken,
      statFile: persistDeps.statFile,
      readFileChunk: persistDeps.readFileChunk,
      persistSessionUrl: persistDeps.persistSessionUrl,
      persistProviderVideoId: persistDeps.persistProviderVideoId,
    }).catch((error: unknown) => error);

    expect(persistFailure).toBeInstanceOf(YouTubeUploadError);
    expect(persistFailure).toMatchObject({
      code: "YOUTUBE_UPLOAD_BOUNDARY_ERROR",
      category: "provider_error",
      retryable: true,
    });
    expectNoSecrets(persistFailure, secrets);
  });

  it("classifies any fetch rejection type as retryable_network and token callback exceptions as sanitized reauthorization", async () => {
    const bytes = makeVideoBytes(300_000);

    const fetchFailure = await uploadToYouTube(baseInput(), {
      fetch: vi.fn(async () => {
        throw "secret-access-token /private/media/source-video.mp4";
      }),
      getAccessToken: vi.fn(async () => "secret-access-token"),
      statFile: vi.fn(async () => ({ size: bytes.byteLength })),
      readFileChunk: vi.fn(async () => bytes),
      persistSessionUrl: vi.fn(),
      persistProviderVideoId: vi.fn(),
    }).catch((error: unknown) => error);

    expect(fetchFailure).toBeInstanceOf(YouTubeUploadError);
    expect(fetchFailure).toMatchObject({
      code: "YOUTUBE_UPLOAD_NETWORK_ERROR",
      category: "retryable_network",
      retryable: true,
    });
    expectNoSecrets(fetchFailure, [
      "secret-access-token",
      "/private/media/source-video.mp4",
    ]);

    const tokenFailure = await uploadToYouTube(baseInput(), {
      fetch: vi.fn(),
      getAccessToken: vi.fn(async () => {
        throw new Error("token failure secret-access-token /private/media/source-video.mp4");
      }),
      statFile: vi.fn(async () => ({ size: bytes.byteLength })),
      readFileChunk: vi.fn(async () => bytes),
      persistSessionUrl: vi.fn(),
      persistProviderVideoId: vi.fn(),
    }).catch((error: unknown) => error);

    expect(tokenFailure).toBeInstanceOf(YouTubeUploadError);
    expect(tokenFailure).toMatchObject({
      code: "YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED",
      category: "reauthorization",
      retryable: false,
    });
    expectNoSecrets(tokenFailure, [
      "secret-access-token",
      "/private/media/source-video.mp4",
    ]);

    const refreshFailureDeps = baseDependencies(bytes, [
      async () =>
        new Response(null, {
          status: 200,
          headers: { location: trustedSessionUrl("refresh-fail") },
        }),
      async () => new Response(null, { status: 401 }),
    ]);
    refreshFailureDeps.getAccessToken.mockImplementationOnce(async () => "access-token");
    refreshFailureDeps.getAccessToken.mockImplementationOnce(async () => {
      throw new DOMException("refresh failed secret-access-token", "AbortError");
    });

    const refreshFailure = await uploadToYouTube(baseInput(), {
      fetch: refreshFailureDeps.fetchMock,
      getAccessToken: refreshFailureDeps.getAccessToken,
      statFile: refreshFailureDeps.statFile,
      readFileChunk: refreshFailureDeps.readFileChunk,
      persistSessionUrl: refreshFailureDeps.persistSessionUrl,
      persistProviderVideoId: refreshFailureDeps.persistProviderVideoId,
    }).catch((error: unknown) => error);

    expect(refreshFailure).toBeInstanceOf(YouTubeUploadError);
    expect(refreshFailure).toMatchObject({
      code: "YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED",
      category: "reauthorization",
    });
    expectNoSecrets(refreshFailure, ["secret-access-token"]);
  });

  it.each([
    {
      category: "quota",
      status: 429,
      routeCode: "YOUTUBE_PROVIDER_QUOTA_EXCEEDED",
      expectedCode: "YOUTUBE_UPLOAD_QUOTA_EXCEEDED",
      expectedCategory: "quota",
    },
    {
      category: "provider_error",
      status: 503,
      routeCode: "YOUTUBE_PROVIDER_ERROR",
      expectedCode: "YOUTUBE_UPLOAD_PROVIDER_ERROR",
      expectedCategory: "provider_error",
    },
  ])(
    "preserves retryable token-provider failures: $category",
    async ({ category, status, routeCode, expectedCode, expectedCategory }) => {
      const bytes = makeVideoBytes(300_000);
      const tokenError = Object.assign(new Error("sanitized token provider failure"), {
        category,
        status,
        routeCode,
      });

      const failure = await uploadToYouTube(baseInput(), {
        fetch: vi.fn(),
        getAccessToken: vi.fn(async () => {
          throw tokenError;
        }),
        statFile: vi.fn(async () => ({ size: bytes.byteLength })),
        readFileChunk: vi.fn(async () => bytes),
        persistSessionUrl: vi.fn(),
        persistProviderVideoId: vi.fn(),
      }).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(YouTubeUploadError);
      expect(failure).toMatchObject({
        code: expectedCode,
        category: expectedCategory,
        retryable: true,
      });
    },
  );

  it("classifies bounded reauthorization failures and failed provider processing", async () => {
    const bytes = makeVideoBytes(300_000);

    const reauthDeps = baseDependencies(bytes, [
      async () =>
        new Response(null, {
          status: 200,
          headers: { location: trustedSessionUrl("retry-401") },
        }),
      async () => new Response(null, { status: 401 }),
      async () => new Response(null, { status: 401 }),
    ]);

    await expect(
      uploadToYouTube(baseInput(), {
        fetch: reauthDeps.fetchMock,
        getAccessToken: reauthDeps.getAccessToken,
        statFile: reauthDeps.statFile,
        readFileChunk: reauthDeps.readFileChunk,
        persistSessionUrl: reauthDeps.persistSessionUrl,
        persistProviderVideoId: reauthDeps.persistProviderVideoId,
      }),
    ).rejects.toMatchObject({
      code: "YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED",
      category: "reauthorization",
      retryable: false,
    });
    expect(reauthDeps.getAccessToken.mock.calls).toEqual([
      [],
      [{ forceRefresh: true }],
    ]);

    const processingDeps = baseDependencies(bytes, [
      async () =>
        new Response(null, {
          status: 200,
          headers: { location: trustedSessionUrl("processing") },
        }),
      async () => jsonResponse({ id: "video-failed" }, { status: 200 }),
      async () =>
        jsonResponse({
          items: [
            {
              id: "video-failed",
              processingDetails: {
                processingStatus: "failed",
                processingFailureReason: "transcodeFailed",
              },
            },
          ],
        }),
    ]);

    await expect(
      uploadToYouTube(baseInput(), {
        fetch: processingDeps.fetchMock,
        getAccessToken: processingDeps.getAccessToken,
        statFile: processingDeps.statFile,
        readFileChunk: processingDeps.readFileChunk,
        persistSessionUrl: processingDeps.persistSessionUrl,
        persistProviderVideoId: processingDeps.persistProviderVideoId,
      }),
    ).rejects.toMatchObject({
      code: "YOUTUBE_UPLOAD_PROVIDER_PROCESSING_FAILED",
      category: "provider_processing",
      retryable: false,
    });
  });
});
