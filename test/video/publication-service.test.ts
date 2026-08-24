import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  PublicationServiceError,
  createPublicationService,
  type PublicationPersistence,
  type PublicationSourceConnection,
  type PublicationSourceContext,
  type PublicationSourceDirectAsset,
  type PublicationSourceOutputPlan,
  type PublicationSourceRenderArtifact,
} from "../../src/video/publishing/publication-service";
import {
  openPublishingDatabase,
  type PublishingDatabase,
} from "../../src/video/publishing/database";
import type {
  Publication,
  PublishingJob,
  YouTubeConnection,
} from "../../src/video/publishing/types";

const now = "2026-07-30T08:00:00.000Z";

function connection(
  overrides: Partial<PublicationSourceConnection> = {},
): PublicationSourceConnection {
  return {
    id: "connection-1",
    status: "active",
    canPublish: true,
    ...overrides,
  };
}

function outputPlan(
  overrides: Partial<PublicationSourceOutputPlan> = {},
): PublicationSourceOutputPlan {
  return {
    id: "output-plan-1",
    campaignId: "campaign-1",
    campaignVersion: 2,
    revision: 4,
    status: "active",
    targetPlatform: "youtube",
    angle: "开放世界探索",
    hypothesis: "环境与路线展示能吸引目标玩家",
    cta: "订阅频道，继续看建设与战斗系统。",
    delivery: {
      title: "值得关注的中世纪开放世界",
      description: "探索、建设与反抗势力发展都发生在同一片世界。",
      tags: ["颂钟长鸣", "开放世界"],
      coverText: "不只是砍树盖房",
      pinnedComment: "订阅频道，继续看建设与战斗系统。",
      aspectRatio: "9:16",
      generation: {
        status: "succeeded",
        promptVersion: "publication-v3",
        validationErrors: [],
      },
    },
    clips: [
      {
        id: "clip-1",
        role: "hook",
        title: "进入据点",
        startMs: 1_000,
        endMs: 8_000,
        enabled: true,
      },
      {
        id: "clip-2",
        role: "payoff",
        title: "瞭望台收束",
        startMs: 20_000,
        endMs: 31_000,
        enabled: true,
      },
      {
        id: "clip-disabled",
        role: "context",
        title: "未选片段",
        startMs: 40_000,
        endMs: 45_000,
        enabled: false,
      },
    ],
    narration: [
      {
        text: "如果你喜欢中世纪生存，这款游戏值得继续关注。",
      },
      {
        text: "订阅频道，后面继续看它的建设和战斗系统。",
      },
    ],
    narrationStyle: {
      language: "zh-CN",
      voice: "alloy",
      speed: 1.05,
      subtitlePreset: "clean",
    },
    ...overrides,
  };
}

function artifact(
  overrides: Partial<PublicationSourceRenderArtifact> = {},
): PublicationSourceRenderArtifact {
  return {
    id: "artifact-1",
    outputPlanId: "output-plan-1",
    outputPlanRevision: 4,
    kind: "video",
    mimeType: "video/mp4",
    storagePathFingerprint: "storage-path-fingerprint",
    renderFingerprint: "render-pipeline-fingerprint",
    durationMs: 18_000,
    width: 1080,
    height: 1920,
    ...overrides,
  };
}

function context(
  overrides: Partial<PublicationSourceContext> = {},
): PublicationSourceContext {
  return {
    objective: "growth",
    strategy: "突出游戏的生存、建设与势力发展价值，引导订阅追更。",
    targetAudience: "喜欢中世纪开放世界和生存建设的玩家",
    contentType: "game",
    entityId: "entity-bellwright",
    entityName: "颂钟长鸣",
    narrationTone: "自然、像朋友介绍",
    ...overrides,
  };
}

function directAsset(
  overrides: Partial<PublicationSourceDirectAsset> = {},
): PublicationSourceDirectAsset {
  return {
    id: "video_asset_direct_1",
    mimeType: "video/mp4",
    storagePathFingerprint: "direct-storage-path-fingerprint",
    durationMs: 42_000,
    ...overrides,
  };
}

function createMemoryPersistence(): PublicationPersistence & {
  publications: Publication[];
  jobs: PublishingJob[];
} {
  const publications: Publication[] = [];
  const jobs: PublishingJob[] = [];
  return {
    publications,
    jobs,
    getPublication(id) {
      return structuredClone(
        publications.find((publication) => publication.id === id) ?? null,
      );
    },
    listPublications() {
      return structuredClone(publications);
    },
    listJobs(publicationId) {
      return structuredClone(
        jobs.filter((job) => job.publicationId === publicationId),
      );
    },
    createPublicationWithJob(publication, job) {
      const existing = publications.find(
        (value) => value.idempotencyKey === publication.idempotencyKey,
      );
      if (existing) {
        return {
          publication: structuredClone(existing),
          job: structuredClone(
            jobs.find((value) => value.publicationId === existing.id)!,
          ),
          created: false,
        };
      }
      publications.push(structuredClone(publication));
      jobs.push(structuredClone(job));
      return {
        publication: structuredClone(publication),
        job: structuredClone(job),
        created: true,
      };
    },
    retryPublication(publicationId, job, retriedAt) {
      const publication = publications.find((value) => value.id === publicationId);
      const latest = [...jobs]
        .reverse()
        .find((value) => value.publicationId === publicationId);
      if (
        !publication ||
        publication.status !== "failed" ||
        !latest ||
        latest.status !== "failed" ||
        !latest.retryable
      ) {
        return null;
      }
      publication.status = "queued";
      publication.updatedAt = retriedAt;
      jobs.push(structuredClone(job));
      return {
        publication: structuredClone(publication),
        job: structuredClone(job),
      };
    },
    cancelPublication(publicationId, cancelledAt) {
      const publication = publications.find((value) => value.id === publicationId);
      const latest = [...jobs]
        .reverse()
        .find((value) => value.publicationId === publicationId);
      if (
        !publication ||
        publication.status === "published" ||
        latest?.status === "completed"
      ) {
        return null;
      }
      publication.status = "cancelled";
      publication.updatedAt = cancelledAt;
      if (latest) {
        latest.status = "cancelled";
        latest.stage = "cancelled";
        latest.nextAttemptAt = null;
        latest.leaseOwner = null;
        latest.leaseExpiresAt = null;
        latest.resumableSessionUrl = null;
        latest.retryable = false;
        latest.updatedAt = cancelledAt;
      }
      return {
        publication: structuredClone(publication),
        jobs: structuredClone(
          jobs.filter((value) => value.publicationId === publicationId),
        ),
      };
    },
  };
}

function setup(
  overrides: {
    connection?: PublicationSourceConnection | null;
    outputPlan?: PublicationSourceOutputPlan | null;
    artifact?: PublicationSourceRenderArtifact | null;
    context?: PublicationSourceContext | null;
    directAsset?: PublicationSourceDirectAsset | null;
  } = {},
) {
  const persistence = createMemoryPersistence();
  let id = 0;
  const service = createPublicationService({
    persistence,
    loadConnection: () =>
      Object.prototype.hasOwnProperty.call(overrides, "connection")
        ? overrides.connection ?? null
        : connection(),
    loadOutputPlan: () =>
      Object.prototype.hasOwnProperty.call(overrides, "outputPlan")
        ? overrides.outputPlan ?? null
        : outputPlan(),
    loadRenderArtifact: () =>
      Object.prototype.hasOwnProperty.call(overrides, "artifact")
        ? overrides.artifact ?? null
        : artifact(),
    loadSourceContext: () =>
      Object.prototype.hasOwnProperty.call(overrides, "context")
        ? overrides.context ?? null
        : context(),
    loadDirectAsset: () =>
      Object.prototype.hasOwnProperty.call(overrides, "directAsset")
        ? overrides.directAsset ?? null
        : directAsset(),
    now: () => new Date(now),
    generateId: (prefix) => `${prefix}-${++id}`,
  });
  return { service, persistence };
}

describe("direct publication service creation", () => {
  it("creates a regular queued publication from an uploaded video asset", async () => {
    const { service } = setup();

    const result = await service.createDirect({
      connectionId: "connection-1",
      assetId: "video_asset_direct_1",
      metadata: {
        title: "  Finished video  ",
        description: "  Ready to publish  ",
        tags: [" launch ", "launch", " demo "],
      },
      privacyStatus: "unlisted",
    });

    expect(result.created).toBe(true);
    expect(result.publication).toMatchObject({
      outputPlanId: "direct:video_asset_direct_1",
      outputPlanRevision: 1,
      renderArtifactId: "video_asset_direct_1",
      renderArtifactFingerprint: "direct-storage-path-fingerprint",
      platform: "youtube",
      privacyStatus: "unlisted",
      status: "queued",
      metadataSnapshot: {
        title: "Finished video",
        description: "Ready to publish",
        tags: ["launch", "demo"],
        coverText: "",
        pinnedComment: "",
      },
      strategySnapshot: {
        objective: "direct_publish",
        strategy: "direct_upload",
        contentType: "uploaded_video",
        format: "uploaded-video",
        durationMs: 42_000,
      },
    });
    expect(result.job).toMatchObject({
      publicationId: result.publication.id,
      kind: "youtube_upload",
      status: "queued",
      stage: "waiting",
      nextAttemptAt: now,
    });
  });

  it("validates the uploaded asset and required title", async () => {
    await expectCode(
      setup({ directAsset: null }).service.createDirect({
        connectionId: "connection-1",
        assetId: "missing",
        metadata: { title: "Title", description: "", tags: [] },
        privacyStatus: "private",
      }),
      "DIRECT_ASSET_NOT_FOUND",
    );
    await expectCode(
      setup({ directAsset: directAsset({ mimeType: "video/webm" }) }).service.createDirect({
        connectionId: "connection-1",
        assetId: "video_asset_direct_1",
        metadata: { title: "Title", description: "", tags: [] },
        privacyStatus: "private",
      }),
      "DIRECT_ASSET_NOT_MP4",
    );
    await expectCode(
      setup().service.createDirect({
        connectionId: "connection-1",
        assetId: "video_asset_direct_1",
        metadata: { title: "   ", description: "", tags: [] },
        privacyStatus: "private",
      }),
      "PUBLICATION_TITLE_REQUIRED",
    );
    await expectCode(
      setup().service.createDirect({
        connectionId: "connection-1",
        assetId: "video_asset_direct_1",
        metadata: { title: "x".repeat(101), description: "", tags: [] },
        privacyStatus: "private",
      }),
      "PUBLICATION_TITLE_TOO_LONG",
    );
    await expectCode(
      setup().service.createDirect({
        connectionId: "connection-1",
        assetId: "video_asset_direct_1",
        metadata: { title: "Title", description: "x".repeat(5001), tags: [] },
        privacyStatus: "private",
      }),
      "PUBLICATION_DESCRIPTION_TOO_LONG",
    );
    await expectCode(
      setup().service.createDirect({
        connectionId: "connection-1",
        assetId: "video_asset_direct_1",
        metadata: { title: "Title", description: "", tags: ["x".repeat(501)] },
        privacyStatus: "private",
      }),
      "PUBLICATION_TAGS_TOO_LONG",
    );
  });

  it("uses existing scheduling validation and idempotency", async () => {
    const { service } = setup();
    const command = {
      connectionId: "connection-1",
      assetId: "video_asset_direct_1",
      metadata: { title: "Title", description: "", tags: [] },
      privacyStatus: "private" as const,
      scheduledAt: "2026-07-30T09:00:00.000Z",
    };

    const first = await service.createDirect(command);
    const duplicate = await service.createDirect(command);

    expect(first.created).toBe(true);
    expect(duplicate.created).toBe(false);
    expect(duplicate.publication.id).toBe(first.publication.id);
    expect(first.job.nextAttemptAt).toBe(command.scheduledAt);

    await expectCode(
      service.createDirect({
        ...command,
        privacyStatus: "public",
      }),
      "SCHEDULED_PUBLICATION_MUST_BE_PRIVATE",
    );
  });
});

function sqlitePersistence(
  database: PublishingDatabase,
): PublicationPersistence {
  return {
    getPublication: (id) => database.publications.get(id),
    listPublications: () => database.publications.list(),
    listJobs: (publicationId) =>
      database.jobs.listByPublication(publicationId),
    createPublicationWithJob: (publication, job) =>
      database.publications.createWithJob(publication, job),
    retryPublication: (publicationId, job, retriedAt) =>
      database.publications.retry(publicationId, job, retriedAt),
    cancelPublication: (publicationId, cancelledAt) =>
      database.publications.cancel(publicationId, cancelledAt),
  };
}

async function expectCode(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  await expect(promise).rejects.toMatchObject({
    name: "PublicationServiceError",
    code,
  });
}

describe("publication service creation", () => {
  it("rejects a missing connection", async () => {
    await expectCode(
      setup({ connection: null }).service.create({
        connectionId: "missing",
        outputPlanId: "output-plan-1",
        expectedRevision: 4,
        renderArtifactId: "artifact-1",
        privacyStatus: "private",
      }),
      "CONNECTION_NOT_FOUND",
    );
  });

  it("rejects an inactive connection", async () => {
    await expectCode(
      setup({ connection: connection({ status: "needs_reauth" }) }).service.create({
        connectionId: "connection-1",
        outputPlanId: "output-plan-1",
        expectedRevision: 4,
        renderArtifactId: "artifact-1",
        privacyStatus: "private",
      }),
      "CONNECTION_INACTIVE",
    );
  });

  it("rejects missing output plans and revision conflicts", async () => {
    await expectCode(
      setup({ outputPlan: null }).service.create({
        connectionId: "connection-1",
        outputPlanId: "missing",
        expectedRevision: 4,
        renderArtifactId: "artifact-1",
        privacyStatus: "private",
      }),
      "OUTPUT_PLAN_NOT_FOUND",
    );
    await expectCode(
      setup().service.create({
        connectionId: "connection-1",
        outputPlanId: "output-plan-1",
        expectedRevision: 3,
        renderArtifactId: "artifact-1",
        privacyStatus: "private",
      }),
      "OUTPUT_PLAN_REVISION_CONFLICT",
    );
  });

  it("rejects an output plan targeting another platform", async () => {
    await expect(
      setup({
        outputPlan: outputPlan({ targetPlatform: "douyin" }),
      }).service.create({
        connectionId: "connection-1",
        outputPlanId: "output-plan-1",
        expectedRevision: 4,
        renderArtifactId: "artifact-1",
        privacyStatus: "private",
      }),
    ).rejects.toMatchObject({
      name: "PublicationServiceError",
      code: "OUTPUT_PLAN_PLATFORM_UNSUPPORTED",
      status: 409,
      publicMessage: "Output plan does not target YouTube",
    });
  });

  it("rejects missing, mismatched, and non-video render artifacts", async () => {
    const input = {
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "private" as const,
    };
    await expectCode(
      setup({ artifact: null }).service.create(input),
      "RENDER_ARTIFACT_NOT_FOUND",
    );
    await expectCode(
      setup({
        artifact: artifact({ outputPlanId: "another-output-plan" }),
      }).service.create(input),
      "RENDER_ARTIFACT_MISMATCH",
    );
    await expectCode(
      setup({
        artifact: artifact({ outputPlanRevision: 3 }),
      }).service.create(input),
      "RENDER_ARTIFACT_MISMATCH",
    );
    await expectCode(
      setup({
        artifact: artifact({
          kind: "subtitle",
          mimeType: "application/x-subrip",
        }),
      }).service.create(input),
      "RENDER_ARTIFACT_NOT_VIDEO",
    );
  });

  it.each(["failed", "stale", "pending"] as const)(
    "rejects a %s publication package",
    async (status) => {
      await expectCode(
        setup({
          outputPlan: outputPlan({
            delivery: {
              ...outputPlan().delivery,
              generation: {
                status,
                promptVersion: "publication-v3",
                validationErrors: [],
              },
            },
          }),
        }).service.create({
          connectionId: "connection-1",
          outputPlanId: "output-plan-1",
          expectedRevision: 4,
          renderArtifactId: "artifact-1",
          privacyStatus: "private",
        }),
        "PUBLICATION_PACKAGE_NOT_CURRENT",
      );
    },
  );

  it("rejects unsupported privacy and scheduled times in the past", async () => {
    await expectCode(
      setup().service.create({
        connectionId: "connection-1",
        outputPlanId: "output-plan-1",
        expectedRevision: 4,
        renderArtifactId: "artifact-1",
        privacyStatus: "friends" as never,
      }),
      "PRIVACY_STATUS_UNSUPPORTED",
    );
    await expectCode(
      setup().service.create({
        connectionId: "connection-1",
        outputPlanId: "output-plan-1",
        expectedRevision: 4,
        renderArtifactId: "artifact-1",
        privacyStatus: "private",
        scheduledAt: "2026-07-30T07:59:59.000Z",
      }),
      "SCHEDULED_TIME_IN_PAST",
    );
  });

  it("queues an immediate publication at its creation timestamp", async () => {
    const result = await setup().service.create({
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "private",
    });

    expect(result.job.nextAttemptAt).toBe(now);
  });

  it("queues a scheduled publication at its normalized scheduled time", async () => {
    const result = await setup().service.create({
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "private",
      scheduledAt: "2026-07-31T10:00:00.000+02:00",
    });

    expect(result.publication.scheduledAt).toBe(
      "2026-07-31T08:00:00.000Z",
    );
    expect(result.job.nextAttemptAt).toBe("2026-07-31T08:00:00.000Z");
  });

  it.each(["unlisted", "public"] as const)(
    "rejects a scheduled %s publication before persistence",
    async (privacyStatus) => {
      const { service, persistence } = setup();

      await expect(
        service.create({
          connectionId: "connection-1",
          outputPlanId: "output-plan-1",
          expectedRevision: 4,
          renderArtifactId: "artifact-1",
          privacyStatus,
          scheduledAt: "2026-07-31T08:00:00.000Z",
        }),
      ).rejects.toMatchObject({
        name: "PublicationServiceError",
        code: "SCHEDULED_PUBLICATION_MUST_BE_PRIVATE",
        status: 422,
      });

      expect(persistence.publications).toHaveLength(0);
      expect(persistence.jobs).toHaveLength(0);
    },
  );

  it("freezes all publication inputs without storing the raw artifact path", async () => {
    const { service } = setup();
    const result = await service.create({
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "unlisted",
    });

    expect(result.created).toBe(true);
    expect(result.publication).toMatchObject({
      outputPlanId: "output-plan-1",
      outputPlanRevision: 4,
      renderArtifactId: "artifact-1",
      renderArtifactFingerprint: "storage-path-fingerprint",
      connectionId: "connection-1",
      privacyStatus: "unlisted",
      scheduledAt: null,
      metadataSnapshot: {
        title: "值得关注的中世纪开放世界",
        description: "探索、建设与反抗势力发展都发生在同一片世界。",
        tags: ["颂钟长鸣", "开放世界"],
        coverText: "不只是砍树盖房",
        pinnedComment: "订阅频道，继续看建设与战斗系统。",
      },
      strategySnapshot: {
        objective: "growth",
        strategy: "突出游戏的生存、建设与势力发展价值，引导订阅追更。",
        targetAudience: "喜欢中世纪开放世界和生存建设的玩家",
        contentType: "game",
        entityId: "entity-bellwright",
        entityName: "颂钟长鸣",
        cta: "订阅频道，继续看建设与战斗系统。",
        titleAngle: "开放世界探索",
        format: "short-vertical",
        aspectRatio: "9:16",
        enabledClipRoles: ["hook", "payoff"],
        narration:
          "如果你喜欢中世纪生存，这款游戏值得继续关注。订阅频道，后面继续看它的建设和战斗系统。",
        narrationStyle: {
          language: "zh-CN",
          voice: "alloy",
          speed: 1.05,
          tone: "自然、像朋友介绍",
          subtitlePreset: "clean",
        },
        durationMs: 18_000,
        renderFingerprint: "render-pipeline-fingerprint",
      },
      status: "queued",
    });
    expect(JSON.stringify(result.publication)).not.toContain("storagePath");
    expect(result.job).toMatchObject({
      publicationId: result.publication.id,
      kind: "youtube_upload",
      status: "queued",
      retryable: false,
    });
  });

  it("returns one publication and one queued job for identical commands", async () => {
    const { service, persistence } = setup();
    const command = {
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "private" as const,
      scheduledAt: null,
    };

    const first = await service.create(command);
    const second = await service.create(command);

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.publication.id).toBe(first.publication.id);
    expect(second.job.id).toBe(first.job.id);
    expect(persistence.publications).toHaveLength(1);
    expect(persistence.jobs).toHaveLength(1);
  });
});

describe("publication lifecycle", () => {
  it("retries only a retryable failed upload job", async () => {
    const { service, persistence } = setup();
    const created = await service.create({
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "private",
    });
    persistence.publications[0].status = "failed";
    persistence.jobs[0].status = "failed";
    persistence.jobs[0].retryable = true;

    const retried = await service.retry(created.publication.id);

    expect(retried.publication.status).toBe("queued");
    expect(retried.job).toMatchObject({
      status: "queued",
      attempt: 1,
      retryable: false,
    });
    expect(persistence.jobs).toHaveLength(2);
  });

  it("rejects retry for non-retryable and non-failed jobs", async () => {
    const { service, persistence } = setup();
    const created = await service.create({
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "private",
    });
    persistence.publications[0].status = "failed";
    persistence.jobs[0].status = "failed";

    await expectCode(
      service.retry(created.publication.id),
      "PUBLICATION_NOT_RETRYABLE",
    );
  });

  it("cancels queued work but never changes published or completed work", async () => {
    const queued = setup();
    const created = await queued.service.create({
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "private",
    });
    queued.persistence.jobs[0] = {
      ...queued.persistence.jobs[0],
      nextAttemptAt: "2026-07-30T08:05:00.000Z",
      leaseOwner: "worker-1",
      leaseExpiresAt: "2026-07-30T08:10:00.000Z",
      resumableSessionUrl: "https://upload.example/session",
    };
    const cancelled = await queued.service.cancel(created.publication.id);
    expect(cancelled.publication.status).toBe("cancelled");
    expect(cancelled.jobs[0]).toMatchObject({
      status: "cancelled",
      stage: "cancelled",
      nextAttemptAt: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      resumableSessionUrl: null,
      retryable: false,
    });

    const published = setup();
    const completed = await published.service.create({
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "private",
    });
    published.persistence.publications[0].status = "published";
    published.persistence.jobs[0].status = "completed";
    await expectCode(
      published.service.cancel(completed.publication.id),
      "PUBLICATION_NOT_CANCELLABLE",
    );
    expect(published.persistence.publications[0].status).toBe("published");
  });

  it("reads frozen publications without reloading mutable source state", async () => {
    let sourceLoads = 0;
    const persistence = createMemoryPersistence();
    const service = createPublicationService({
      persistence,
      loadConnection: () => connection(),
      loadOutputPlan: () => {
        sourceLoads += 1;
        return outputPlan();
      },
      loadRenderArtifact: () => artifact(),
      loadSourceContext: () => context(),
      now: () => new Date(now),
      generateId: (prefix) => `${prefix}-1`,
    });
    const created = await service.create({
      connectionId: "connection-1",
      outputPlanId: "output-plan-1",
      expectedRevision: 4,
      renderArtifactId: "artifact-1",
      privacyStatus: "private",
    });

    const stored = await service.get(created.publication.id);

    expect(stored?.publication.metadataSnapshot.title).toBe(
      "值得关注的中世纪开放世界",
    );
    expect(sourceLoads).toBe(1);
  });
});

describe("publication SQLite command boundary", () => {
  it("cancels work only before provider upload begins", async () => {
    const directory = mkdtempSync(join(tmpdir(), "publication-cancel-"));
    const database = openPublishingDatabase({
      path: join(directory, "publishing.sqlite"),
    });
    try {
      database.connections.insert({
        id: "connection-1",
        channelId: "channel-1",
        channelTitle: "Channel",
        scopes: ["youtube.upload"],
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
        status: "active",
        lastValidatedAt: now,
        createdAt: now,
        updatedAt: now,
      });
      const generated = await setup().service.create({
        connectionId: "connection-1",
        outputPlanId: "output-plan-1",
        expectedRevision: 4,
        renderArtifactId: "artifact-1",
        privacyStatus: "private",
      });
      database.publications.insert(generated.publication);
      database.jobs.insert({
        ...generated.job,
        nextAttemptAt: "2026-07-30T08:05:00.000Z",
      });

      const cancelled = database.publications.cancel(
        generated.publication.id,
        "2026-07-30T08:01:00.000Z",
      );

      expect(cancelled?.jobs[0]).toMatchObject({
        status: "cancelled",
        stage: "cancelled",
        nextAttemptAt: null,
        leaseOwner: null,
        leaseExpiresAt: null,
        resumableSessionUrl: null,
      });
      expect(
        database.jobs.get(generated.job.id),
      ).toMatchObject(cancelled!.jobs[0]);
    } finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.each([
    {
      name: "a running upload",
      publication: {},
      job: {
        status: "running" as const,
        stage: "waiting",
        leaseOwner: "worker-1",
        leaseExpiresAt: "2026-07-30T08:10:00.000Z",
      },
    },
    {
      name: "a persisted resumable session",
      publication: { status: "uploading" as const },
      job: {
        status: "retry_wait" as const,
        stage: "uploading",
        resumableSessionUrl:
          "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session-1",
      },
    },
    {
      name: "a provider video id",
      publication: {
        status: "processing" as const,
        providerVideoId: "provider-video-1",
      },
      job: {
        status: "retry_wait" as const,
        stage: "processing",
      },
    },
  ])("rejects cancellation after provider upload begins: $name", async ({ publication: publicationOverrides, job: jobOverrides }) => {
    const directory = mkdtempSync(join(tmpdir(), "publication-cancel-started-"));
    const database = openPublishingDatabase({
      path: join(directory, "publishing.sqlite"),
    });
    try {
      const generated = await setup().service.create({
        connectionId: "connection-1",
        outputPlanId: "output-plan-1",
        expectedRevision: 4,
        renderArtifactId: "artifact-1",
        privacyStatus: "private",
      });
      database.connections.insert({
        id: "connection-1",
        channelId: "channel-1",
        channelTitle: "Channel",
        scopes: ["youtube.upload"],
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
        status: "active",
        lastValidatedAt: now,
        createdAt: now,
        updatedAt: now,
      });
      database.publications.insert({
        ...generated.publication,
        ...publicationOverrides,
      });
      database.jobs.insert({
        ...generated.job,
        ...jobOverrides,
      });

      expect(
        database.publications.cancel(
          "publication-1",
          "2026-07-30T08:01:00.000Z",
        ),
      ).toBeNull();
      expect(database.publications.get("publication-1")?.status).not.toBe(
        "cancelled",
      );
    } finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("creates one publication and one upload job under concurrent idempotent calls", async () => {
    const directory = mkdtempSync(join(tmpdir(), "publication-contention-"));
    const path = join(directory, "publishing.sqlite");
    const firstDatabase = openPublishingDatabase({ path });
    const secondDatabase = openPublishingDatabase({ path });
    try {
      const databaseConnection: YouTubeConnection = {
        id: "connection-1",
        channelId: "channel-1",
        channelTitle: "Channel",
        scopes: ["youtube.upload"],
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
        status: "active",
        lastValidatedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      firstDatabase.connections.insert(databaseConnection);
      let waiting = 0;
      let release!: () => void;
      const contentionGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const service = (
        database: PublishingDatabase,
        suffix: string,
      ) => {
        const persistence = sqlitePersistence(database);
        return createPublicationService({
          persistence: {
            ...persistence,
            async createPublicationWithJob(publication, job) {
              waiting += 1;
              if (waiting === 2) release();
              await contentionGate;
              return persistence.createPublicationWithJob(
                publication,
                job,
              );
            },
          },
          loadConnection: () => connection(),
          loadOutputPlan: () => outputPlan(),
          loadRenderArtifact: () => artifact(),
          loadSourceContext: () => context(),
          now: () => new Date(now),
          generateId: (prefix) => `${prefix}-${suffix}`,
        });
      };
      const command = {
        connectionId: "connection-1",
        outputPlanId: "output-plan-1",
        expectedRevision: 4,
        renderArtifactId: "artifact-1",
        privacyStatus: "private" as const,
      };

      const [first, second] = await Promise.all([
        service(firstDatabase, "first").create(command),
        service(secondDatabase, "second").create(command),
      ]);

      expect([first.created, second.created].sort()).toEqual([false, true]);
      expect(first.publication.id).toBe(second.publication.id);
      expect(first.job.id).toBe(second.job.id);
      const stored = firstDatabase.publications.list();
      expect(stored).toHaveLength(1);
      expect(
        firstDatabase.jobs.listByPublication(stored[0].id),
      ).toHaveLength(1);
    } finally {
      firstDatabase.close();
      secondDatabase.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("creates publication and upload job atomically and replays by idempotency key", () => {
    const directory = mkdtempSync(join(tmpdir(), "publication-command-"));
    const database = openPublishingDatabase({
      path: join(directory, "publishing.sqlite"),
    });
    try {
      const databaseConnection: YouTubeConnection = {
        id: "connection-1",
        channelId: "channel-1",
        channelTitle: "Channel",
        scopes: ["youtube.upload"],
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
        status: "active",
        lastValidatedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      database.connections.insert(databaseConnection);
      const storedPublication: Publication = {
        id: "publication-sqlite-1",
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
          strategy: "strategy",
          targetAudience: "audience",
          contentType: "game",
          entityId: null,
          entityName: "Bellwright",
          segmentStructure: [],
          narration: "narration",
          format: "short-vertical",
        },
        privacyStatus: "private",
        scheduledAt: null,
        publishedAt: null,
        providerVideoId: null,
        providerUrl: null,
        status: "queued",
        idempotencyKey: "same-command",
        createdAt: now,
        updatedAt: now,
      };
      const storedJob: PublishingJob = {
        id: "job-sqlite-1",
        publicationId: storedPublication.id,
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

      const first = database.publications.createWithJob(
        storedPublication,
        storedJob,
      );
      const replay = database.publications.createWithJob(
        { ...storedPublication, id: "publication-sqlite-race" },
        {
          ...storedJob,
          id: "job-sqlite-race",
          publicationId: "publication-sqlite-race",
        },
      );

      expect(first.created).toBe(true);
      expect(replay.created).toBe(false);
      expect(replay.publication.id).toBe(storedPublication.id);
      expect(replay.job.id).toBe(storedJob.id);
      expect(database.publications.list()).toHaveLength(1);
      expect(
        database.jobs.listByPublication(storedPublication.id),
      ).toHaveLength(1);

      expect(() =>
        database.publications.createWithJob(
          {
            ...storedPublication,
            id: "publication-rollback",
            idempotencyKey: "different-command",
          },
          {
            ...storedJob,
            publicationId: "publication-rollback",
          },
        ),
      ).toThrow();
      expect(database.publications.get("publication-rollback")).toBeNull();
    } finally {
      database.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
