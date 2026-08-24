import { afterEach, describe, expect, it, vi } from "vitest";

import type { Publication, PublishingJob } from "../../src/video/publishing/types";

const now = "2026-08-04T03:00:00.000Z";

function publication(): Publication {
  return {
    id: "publication-direct-1",
    outputPlanId: "direct:video_asset_1",
    outputPlanRevision: 1,
    renderArtifactId: "video_asset_1",
    renderArtifactFingerprint: "fingerprint",
    connectionId: "connection-1",
    platform: "youtube",
    metadataSnapshot: {
      title: "Finished video",
      description: "Description",
      tags: ["demo"],
      coverText: "",
      pinnedComment: "",
    },
    strategySnapshot: {
      objective: "direct_publish",
      strategy: "direct_upload",
      targetAudience: "",
      contentType: "uploaded_video",
      entityId: null,
      entityName: null,
      segmentStructure: [],
      narration: "",
      format: "uploaded-video",
    },
    privacyStatus: "private",
    scheduledAt: null,
    publishedAt: null,
    providerVideoId: null,
    providerUrl: null,
    status: "queued",
    idempotencyKey: "private-key",
    createdAt: now,
    updatedAt: now,
  };
}

function job(): PublishingJob {
  return {
    id: "publishing-job-1",
    publicationId: "publication-direct-1",
    kind: "youtube_upload",
    status: "queued",
    stage: "waiting",
    progress: 0,
    attempt: 0,
    nextAttemptAt: now,
    leaseOwner: null,
    leaseExpiresAt: null,
    resumableSessionUrl: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    retryable: false,
    createdAt: now,
    updatedAt: now,
  };
}

async function importRoute(createDirect: (...args: unknown[]) => unknown) {
  vi.resetModules();
  vi.doMock("../../src/video/publishing/publication-route-service", () => ({
    getPublicationRouteService: () => ({ createDirect }),
  }));
  return import("../../app/api/video/publications/direct/route");
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("../../src/video/publishing/publication-route-service");
});

describe("direct publication route", () => {
  it("forwards a normalized direct publication command", async () => {
    const createDirect = vi.fn(async () => ({
      publication: publication(),
      job: job(),
      created: true,
    }));
    const route = await importRoute(createDirect);

    const response = await route.POST(new Request(
      "http://localhost/api/video/publications/direct",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          connectionId: " connection-1 ",
          assetId: " video_asset_1 ",
          metadata: {
            title: "Finished video",
            description: "Description",
            tags: ["demo"],
          },
          privacyStatus: "private",
          scheduledAt: null,
        }),
      },
    ));

    expect(response.status).toBe(201);
    expect(createDirect).toHaveBeenCalledWith({
      connectionId: "connection-1",
      assetId: "video_asset_1",
      metadata: {
        title: "Finished video",
        description: "Description",
        tags: ["demo"],
      },
      privacyStatus: "private",
      scheduledAt: null,
    });
    const payload = await response.json();
    expect(payload.publication.id).toBe("publication-direct-1");
    expect(JSON.stringify(payload)).not.toContain("private-key");
  });

  it.each([
    {},
    {
      connectionId: "connection-1",
      assetId: "video_asset_1",
      metadata: { title: "Title", description: "", tags: "tag" },
      privacyStatus: "private",
    },
    {
      connectionId: "connection-1",
      assetId: "video_asset_1",
      metadata: { title: "Title", description: "", tags: [] },
      privacyStatus: "scheduled",
    },
  ])("rejects malformed command %#", async (body) => {
    const createDirect = vi.fn();
    const route = await importRoute(createDirect);
    const response = await route.POST(new Request(
      "http://localhost/api/video/publications/direct",
      { method: "POST", body: JSON.stringify(body) },
    ));

    expect(response.status).toBe(400);
    expect(createDirect).not.toHaveBeenCalled();
  });
});
