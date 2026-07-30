import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  Publication,
  PublishingJob,
} from "../../src/video/publishing/types";
import { publicationSourceRenderArtifact } from "../../src/video/publishing/publication-route-service";
import type {
  RenderArtifact,
  RenderJob,
} from "../../src/video/render/types";

const now = "2026-07-30T08:00:00.000Z";

function publication(
  overrides: Partial<Publication> = {},
): Publication {
  return {
    id: "publication-1",
    outputPlanId: "output-plan-1",
    outputPlanRevision: 4,
    renderArtifactId: "artifact-1",
    renderArtifactFingerprint: "path-fingerprint",
    connectionId: "connection-1",
    platform: "youtube",
    metadataSnapshot: {
      title: "Title",
      description: "Description",
      tags: ["tag"],
      coverText: "Cover",
      pinnedComment: "Comment",
    },
    strategySnapshot: {
      objective: "growth",
      strategy: "Strategy",
      targetAudience: "Audience",
      contentType: "game",
      entityId: null,
      entityName: "Bellwright",
      segmentStructure: [],
      narration: "Narration",
      format: "short-vertical",
      aspectRatio: "9:16",
      enabledClipRoles: ["hook"],
      narrationStyle: { language: "en-US", voice: "alloy", speed: 1 },
      durationMs: 20_000,
      renderFingerprint: "render-pipeline-fingerprint",
    },
    privacyStatus: "private",
    scheduledAt: null,
    publishedAt: null,
    providerVideoId: null,
    providerUrl: null,
    status: "queued",
    idempotencyKey: "secret-internal-idempotency-key",
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function job(overrides: Partial<PublishingJob> = {}): PublishingJob {
  return {
    id: "publishing-job-1",
    publicationId: "publication-1",
    kind: "youtube_upload",
    status: "queued",
    stage: "waiting",
    progress: 0,
    attempt: 0,
    nextAttemptAt: now,
    leaseOwner: "worker-secret",
    leaseExpiresAt: now,
    resumableSessionUrl: "https://upload.example/private-session",
    lastErrorCode: null,
    lastErrorMessage: "private provider detail",
    retryable: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function importRoutes(service: Record<string, unknown>) {
  vi.resetModules();
  vi.doMock("../../src/video/publishing/publication-route-service", () => ({
    getPublicationRouteService: () => service,
  }));
  return {
    collection: await import("../../app/api/video/publications/route"),
    item: await import(
      "../../app/api/video/publications/[publicationId]/route"
    ),
    retry: await import(
      "../../app/api/video/publications/[publicationId]/retry/route"
    ),
    cancel: await import(
      "../../app/api/video/publications/[publicationId]/cancel/route"
    ),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("../../src/video/publishing/publication-route-service");
});

describe("publication routes", () => {
  const renderArtifact: RenderArtifact = {
    id: "artifact-1",
    kind: "video",
    renderId: "render-1",
    outputPlanId: "output-plan-1",
    outputPlanRevision: 4,
    storagePath: "/private/render.mp4",
    mimeType: "video/mp4",
    sizeBytes: 1024,
    durationMs: 20_000,
    width: 1080,
    height: 1920,
    createdAt: now,
  };
  const completedRenderJob: RenderJob = {
    id: "render-1",
    outputPlanId: "output-plan-1",
    outputPlanRevision: 4,
    jobId: "videoops-job-1",
    fingerprint: "render-pipeline-fingerprint",
    aspectRatio: "9:16",
    subtitleMode: "burn_in",
    status: "completed",
    stage: "completed",
    progress: 1,
    retryable: false,
    artifactId: "artifact-1",
    artifactIds: ["artifact-1"],
    createdAt: now,
    updatedAt: now,
  };

  it("rejects an artifact when its authoritative render job is missing", () => {
    expect(
      publicationSourceRenderArtifact(renderArtifact, null, true),
    ).toBeNull();
  });

  it.each([
    ["running", "ffmpeg"],
    ["failed", "failed"],
    ["cancelled", "cancelled"],
  ] as const)(
    "rejects a %s render job",
    (status, stage) => {
      expect(
        publicationSourceRenderArtifact(
          renderArtifact,
          { ...completedRenderJob, status, stage },
          true,
        ),
      ).toBeNull();
    },
  );

  it("rejects a completed render job that does not attach the artifact", () => {
    expect(
      publicationSourceRenderArtifact(
        renderArtifact,
        {
          ...completedRenderJob,
          artifactId: "another-artifact",
          artifactIds: ["another-artifact"],
        },
        true,
      ),
    ).toBeNull();
  });

  it.each([
    { outputPlanId: "another-plan" },
    { outputPlanRevision: 3 },
  ])("rejects a render job with mismatched plan provenance", (overrides) => {
    expect(
      publicationSourceRenderArtifact(
        renderArtifact,
        { ...completedRenderJob, ...overrides },
        true,
      ),
    ).toBeNull();
  });

  it("accepts a completed authoritative render job attachment", () => {
    expect(
      publicationSourceRenderArtifact(
        renderArtifact,
        completedRenderJob,
        true,
      ),
    ).toMatchObject({
      id: "artifact-1",
      renderFingerprint: "render-pipeline-fingerprint",
    });
  });

  it("creates and lists sanitized publication state", async () => {
    const storedPublication = publication({
      metadataSnapshot: {
        ...publication().metadataSnapshot,
        internalProviderDraft: "private-metadata",
      } as Publication["metadataSnapshot"],
    });
    const created = {
      publication: storedPublication,
      job: job(),
      created: true,
    };
    const create = vi.fn(async () => created);
    const list = vi.fn(async () => [
      { publication: storedPublication, jobs: [job()] },
    ]);
    const routes = await importRoutes({ create, list });

    const createResponse = await routes.collection.POST(
      new Request("http://localhost/api/video/publications", {
        method: "POST",
        body: JSON.stringify({
          connectionId: "connection-1",
          outputPlanId: "output-plan-1",
          expectedRevision: 4,
          renderArtifactId: "artifact-1",
          privacyStatus: "private",
        }),
      }),
    );
    const createBody = await createResponse.json();
    const createPayload = JSON.stringify(createBody);

    expect(routes.collection.runtime).toBe("nodejs");
    expect(createResponse.status).toBe(201);
    expect(create).toHaveBeenCalledWith({
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "private",
      scheduledAt: null,
    });
    expect(createPayload).not.toContain("idempotencyKey");
    expect(createPayload).not.toContain("resumableSessionUrl");
    expect(createPayload).not.toContain("leaseOwner");
    expect(createPayload).not.toContain("private provider detail");
    expect(createPayload).not.toContain("path-fingerprint");
    expect(createPayload).not.toContain("render-pipeline-fingerprint");
    expect(createPayload).not.toContain("private-metadata");
    expect(Object.keys(createBody.publication).sort()).toEqual(
      [
        "connectionId",
        "createdAt",
        "id",
        "metadataSnapshot",
        "outputPlanId",
        "outputPlanRevision",
        "platform",
        "privacyStatus",
        "providerUrl",
        "providerVideoId",
        "publishedAt",
        "renderArtifactId",
        "scheduledAt",
        "status",
        "strategySnapshot",
        "updatedAt",
      ].sort(),
    );
    expect(createBody.publication.strategySnapshot).not.toHaveProperty(
      "renderFingerprint",
    );

    const listResponse = await routes.collection.GET(
      new Request("http://localhost/api/video/publications"),
    );
    const listPayload = JSON.stringify(await listResponse.json());
    expect(listResponse.status).toBe(200);
    expect(listPayload).not.toContain("idempotencyKey");
    expect(listPayload).not.toContain("private-session");
    expect(listPayload).not.toContain("path-fingerprint");
    expect(listPayload).not.toContain("render-pipeline-fingerprint");
    expect(listPayload).not.toContain("private-metadata");
  });

  it("returns an existing idempotent publication with 200", async () => {
    const routes = await importRoutes({
      create: async () => ({
        publication: publication(),
        job: job(),
        created: false,
      }),
    });

    const response = await routes.collection.POST(
      new Request("http://localhost/api/video/publications", {
        method: "POST",
        body: JSON.stringify({
          connectionId: "connection-1",
          outputPlanId: "output-plan-1",
          expectedRevision: 4,
          renderArtifactId: "artifact-1",
          privacyStatus: "private",
        }),
      }),
    );

    expect(response.status).toBe(200);
  });

  it("returns stable validation errors for malformed commands", async () => {
    const routes = await importRoutes({ create: vi.fn() });
    const response = await routes.collection.POST(
      new Request("http://localhost/api/video/publications", {
        method: "POST",
        body: JSON.stringify({
          connectionId: "connection-1",
          expectedRevision: "4",
        }),
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      code: "INVALID_PUBLICATION_COMMAND",
      error: "Invalid publication command",
    });
  });

  it("gets one publication and returns 404 when absent", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce({
        publication: publication(),
        jobs: [job()],
      })
      .mockResolvedValueOnce(null);
    const routes = await importRoutes({ get });
    const context = {
      params: Promise.resolve({ publicationId: "publication-1" }),
    };

    const found = await routes.item.GET(
      new Request("http://localhost/api/video/publications/publication-1"),
      context,
    );
    expect(found.status).toBe(200);
    expect(JSON.stringify(await found.json())).not.toContain("private-session");

    const missing = await routes.item.GET(
      new Request("http://localhost/api/video/publications/missing"),
      { params: Promise.resolve({ publicationId: "missing" }) },
    );
    expect(missing.status).toBe(404);
  });

  it("retries and cancels through dedicated command routes", async () => {
    const retry = vi.fn(async () => ({
      publication: publication(),
      job: job({ id: "publishing-job-2", attempt: 1 }),
    }));
    const cancel = vi.fn(async () => ({
      publication: publication({ status: "cancelled" }),
      jobs: [
        job({
          status: "cancelled",
          nextAttemptAt: null,
          leaseOwner: null,
          leaseExpiresAt: null,
          resumableSessionUrl: null,
        }),
      ],
    }));
    const routes = await importRoutes({ retry, cancel });
    const context = {
      params: Promise.resolve({ publicationId: "publication-1" }),
    };

    const retryResponse = await routes.retry.POST(
      new Request(
        "http://localhost/api/video/publications/publication-1/retry",
        { method: "POST" },
      ),
      context,
    );
    expect(retryResponse.status).toBe(202);
    expect(retry).toHaveBeenCalledWith("publication-1");

    const cancelResponse = await routes.cancel.POST(
      new Request(
        "http://localhost/api/video/publications/publication-1/cancel",
        { method: "POST" },
      ),
      context,
    );
    expect(cancelResponse.status).toBe(200);
    expect(cancel).toHaveBeenCalledWith("publication-1");
    expect((await cancelResponse.json()).jobs[0].nextAttemptAt).toBeNull();
  });

  it("maps portable service errors without exposing internal details", async () => {
    const error = Object.assign(new Error("private internal path /secret/a.mp4"), {
      name: "PublicationServiceError",
      code: "PUBLICATION_NOT_RETRYABLE",
      status: 409,
      publicMessage: "Publication cannot be retried",
    });
    const routes = await importRoutes({
      retry: async () => {
        throw error;
      },
    });

    const response = await routes.retry.POST(
      new Request(
        "http://localhost/api/video/publications/publication-1/retry",
        { method: "POST" },
      ),
      { params: Promise.resolve({ publicationId: "publication-1" }) },
    );
    const payload = JSON.stringify(await response.json());

    expect(response.status).toBe(409);
    expect(payload).toContain("Publication cannot be retried");
    expect(payload).not.toContain("/secret/a.mp4");
  });
});
