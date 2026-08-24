import { describe, expect, it } from "vitest";

import { resolvePublicationMedia } from "../../src/video/publishing/publication-media";
import type { Publication } from "../../src/video/publishing/types";

function publication(overrides: Partial<Publication> = {}): Publication {
  return {
    id: "publication-1",
    outputPlanId: "output-plan-1",
    outputPlanRevision: 1,
    renderArtifactId: "artifact-1",
    connectionId: "connection-1",
    platform: "youtube",
    metadataSnapshot: {
      title: "Title",
      description: "",
      tags: [],
      coverText: "",
      pinnedComment: "",
    },
    strategySnapshot: {
      objective: "growth",
      strategy: "strategy",
      targetAudience: "audience",
      contentType: "game",
      entityId: null,
      entityName: null,
      segmentStructure: [],
      narration: "",
      format: "landscape",
    },
    privacyStatus: "private",
    scheduledAt: null,
    publishedAt: null,
    providerVideoId: null,
    providerUrl: null,
    status: "queued",
    idempotencyKey: "key",
    createdAt: "2026-08-04T03:00:00.000Z",
    updatedAt: "2026-08-04T03:00:00.000Z",
    ...overrides,
  };
}

describe("publication media resolution", () => {
  it("resolves an editor render artifact", () => {
    expect(resolvePublicationMedia(publication(), {
      getRenderArtifact: () => ({
        id: "artifact-1",
        kind: "video",
        mimeType: "video/mp4",
        storagePath: "/media/render.mp4",
      }),
      getVideoAsset: () => null,
      pathExists: () => true,
    })).toEqual({
      filePath: "/media/render.mp4",
      mimeType: "video/mp4",
    });
  });

  it("resolves a ready direct uploaded asset", () => {
    expect(resolvePublicationMedia(publication({
      outputPlanId: "direct:video_asset_1",
      renderArtifactId: "video_asset_1",
    }), {
      getRenderArtifact: () => null,
      getVideoAsset: () => ({
        id: "video_asset_1",
        ingestStatus: "ready",
        mediaStatus: "ready",
        storagePath: "/media/upload.mp4",
        platformMetadata: { mimeType: "video/mp4" },
      }),
      pathExists: () => true,
    })).toEqual({
      filePath: "/media/upload.mp4",
      mimeType: "video/mp4",
    });
  });

  it("rejects unavailable or non-MP4 direct assets", () => {
    const direct = publication({
      outputPlanId: "direct:video_asset_1",
      renderArtifactId: "video_asset_1",
    });
    expect(() => resolvePublicationMedia(direct, {
      getRenderArtifact: () => null,
      getVideoAsset: () => ({
        id: "video_asset_1",
        ingestStatus: "failed",
        mediaStatus: "failed",
        storagePath: "/media/upload.mp4",
        platformMetadata: { mimeType: "video/mp4" },
      }),
      pathExists: () => true,
    })).toThrowError(expect.objectContaining({ code: "PUBLISHING_ARTIFACT_MISSING" }));

    expect(() => resolvePublicationMedia(direct, {
      getRenderArtifact: () => null,
      getVideoAsset: () => ({
        id: "video_asset_1",
        ingestStatus: "ready",
        mediaStatus: "ready",
        storagePath: "/media/upload.webm",
        platformMetadata: { mimeType: "video/webm" },
      }),
      pathExists: () => true,
    })).toThrowError(expect.objectContaining({ code: "PUBLISHING_ARTIFACT_MISSING" }));
  });
});
