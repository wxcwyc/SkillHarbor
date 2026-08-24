import { createHash, randomUUID } from "node:crypto";

import type {
  Publication,
  PublicationMetadataSnapshot,
  PublicationStrategySnapshot,
  PublishingJob,
} from "./types";

type Awaitable<T> = T | Promise<T>;

export type PublicationPrivacyStatus = Publication["privacyStatus"];

export interface PublicationSourceConnection {
  id: string;
  status: string;
  canPublish: boolean;
}

export interface PublicationSourceOutputPlan {
  id: string;
  campaignId: string;
  campaignVersion: number;
  revision: number;
  status: "active" | "deleted" | "stale";
  targetPlatform: string;
  angle: string;
  hypothesis: string;
  cta?: string;
  delivery: PublicationMetadataSnapshot & {
    aspectRatio: "16:9" | "9:16" | "1:1";
    generation?: {
      status: "pending" | "succeeded" | "failed" | "stale";
      promptVersion: string;
      validationErrors: Array<{ code: string; message: string }>;
    };
  };
  clips: Array<{
    id: string;
    role: string;
    title: string;
    startMs: number;
    endMs: number;
    enabled: boolean;
  }>;
  narration: Array<{ text: string }>;
  narrationStyle: Record<string, unknown>;
}

export interface PublicationSourceRenderArtifact {
  id: string;
  outputPlanId: string;
  outputPlanRevision: number;
  kind: string;
  mimeType: string;
  storagePathFingerprint: string;
  renderFingerprint: string;
  durationMs: number;
  width: number;
  height: number;
}

export interface PublicationSourceDirectAsset {
  id: string;
  mimeType: string;
  storagePathFingerprint: string;
  durationMs?: number;
}

export interface PublicationSourceContext {
  objective: string;
  strategy: string;
  targetAudience: string;
  contentType: string;
  entityId: string | null;
  entityName: string | null;
  narrationTone?: string;
}

export interface PublicationPersistence {
  getPublication(id: string): Awaitable<Publication | null>;
  listPublications(): Awaitable<Publication[]>;
  listJobs(publicationId: string): Awaitable<PublishingJob[]>;
  createPublicationWithJob(
    publication: Publication,
    job: PublishingJob,
  ): Awaitable<{
    publication: Publication;
    job: PublishingJob;
    created: boolean;
  }>;
  retryPublication(
    publicationId: string,
    job: PublishingJob,
    retriedAt: string,
  ): Awaitable<{ publication: Publication; job: PublishingJob } | null>;
  cancelPublication(
    publicationId: string,
    cancelledAt: string,
  ): Awaitable<{ publication: Publication; jobs: PublishingJob[] } | null>;
}

export interface CreatePublicationCommand {
  connectionId: string;
  outputPlanId: string;
  expectedRevision: number;
  renderArtifactId: string;
  privacyStatus: PublicationPrivacyStatus;
  scheduledAt?: string | null;
}

export interface CreateDirectPublicationCommand {
  connectionId: string;
  assetId: string;
  metadata: {
    title: string;
    description: string;
    tags: string[];
  };
  privacyStatus: PublicationPrivacyStatus;
  scheduledAt?: string | null;
}

export interface PublicPublicationStrategySnapshot {
  objective: string;
  strategy: string;
  targetAudience: string;
  contentType: string;
  entityId: string | null;
  entityName: string | null;
  segmentStructure: unknown;
  narration: string;
  cta?: string;
  titleAngle?: string;
  format: string;
  aspectRatio?: "16:9" | "9:16" | "1:1";
  enabledClipRoles?: string[];
  narrationStyle?: Record<string, unknown>;
  durationMs?: number;
}

export interface PublicPublication {
  id: string;
  outputPlanId: string;
  outputPlanRevision: number;
  renderArtifactId: string;
  connectionId: string;
  platform: "youtube";
  metadataSnapshot: PublicationMetadataSnapshot;
  strategySnapshot: PublicPublicationStrategySnapshot;
  privacyStatus: PublicationPrivacyStatus;
  scheduledAt: string | null;
  publishedAt: string | null;
  providerVideoId: string | null;
  providerUrl: string | null;
  status: Publication["status"];
  createdAt: string;
  updatedAt: string;
}

export interface PublicPublishingJob {
  id: string;
  publicationId: string;
  kind: string;
  status: PublishingJob["status"];
  stage: string;
  progress: number;
  attempt: number;
  nextAttemptAt: string | null;
  lastErrorCode: string | null;
  retryable: boolean;
  createdAt: string;
  updatedAt: string;
}

export class PublicationServiceError extends Error {
  readonly name = "PublicationServiceError";

  constructor(
    readonly code: string,
    readonly status: number,
    readonly publicMessage: string,
  ) {
    super(publicMessage);
  }
}

interface PublicationServiceDependencies {
  persistence: PublicationPersistence;
  loadConnection(
    id: string,
  ): Awaitable<PublicationSourceConnection | null>;
  loadOutputPlan(id: string): Awaitable<PublicationSourceOutputPlan | null>;
  loadRenderArtifact(
    id: string,
  ): Awaitable<PublicationSourceRenderArtifact | null>;
  loadSourceContext(
    outputPlan: PublicationSourceOutputPlan,
  ): Awaitable<PublicationSourceContext | null>;
  loadDirectAsset?(
    id: string,
  ): Awaitable<PublicationSourceDirectAsset | null>;
  now?: () => Date;
  generateId?: (prefix: "publication" | "publishing-job") => string;
}

function fail(code: string, status: number, message: string): never {
  throw new PublicationServiceError(code, status, message);
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function stable(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stable).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function clean(value: string): string {
  return value.trim();
}

function unique(values: string[]): string[] {
  return [...new Set(values.map(clean).filter(Boolean))];
}

function formatForAspectRatio(
  aspectRatio: PublicationSourceOutputPlan["delivery"]["aspectRatio"],
): string {
  if (aspectRatio === "9:16") return "short-vertical";
  if (aspectRatio === "1:1") return "square";
  return "landscape";
}

function normalizeScheduledAt(
  value: string | null | undefined,
  now: Date,
): string | null {
  if (value === null || value === undefined || !value.trim()) {
    return null;
  }
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) {
    return fail(
      "SCHEDULED_TIME_INVALID",
      422,
      "Scheduled publication time is invalid",
    );
  }
  if (parsed.getTime() <= now.getTime()) {
    return fail(
      "SCHEDULED_TIME_IN_PAST",
      422,
      "Scheduled publication time must be in the future",
    );
  }
  return parsed.toISOString();
}

function assertScheduledPrivacy(
  scheduledAt: string | null,
  privacyStatus: PublicationPrivacyStatus,
) {
  if (scheduledAt && privacyStatus !== "private") {
    fail(
      "SCHEDULED_PUBLICATION_MUST_BE_PRIVATE",
      422,
      "Scheduled publication must be private",
    );
  }
}

function assertPrivacy(
  value: unknown,
): asserts value is PublicationPrivacyStatus {
  if (!["private", "unlisted", "public"].includes(String(value))) {
    fail(
      "PRIVACY_STATUS_UNSUPPORTED",
      422,
      "Publication privacy status is unsupported",
    );
  }
}

function metadataSnapshot(
  plan: PublicationSourceOutputPlan,
): PublicationMetadataSnapshot {
  return {
    title: clean(plan.delivery.title),
    description: clean(plan.delivery.description),
    tags: unique(plan.delivery.tags),
    coverText: clean(plan.delivery.coverText),
    pinnedComment: clean(plan.delivery.pinnedComment),
  };
}

function strategySnapshot(
  plan: PublicationSourceOutputPlan,
  artifact: PublicationSourceRenderArtifact,
  context: PublicationSourceContext,
): PublicationStrategySnapshot {
  const enabledClips = plan.clips.filter((clip) => clip.enabled);
  const language = String(plan.narrationStyle.language ?? "");
  const narrationSeparator = language === "en-US" ? " " : "";
  return {
    objective: clean(context.objective),
    strategy: clean(context.strategy),
    targetAudience: clean(context.targetAudience),
    contentType: clean(context.contentType),
    entityId: context.entityId,
    entityName: context.entityName ? clean(context.entityName) : null,
    segmentStructure: enabledClips.map((clip) => ({
      id: clip.id,
      role: clean(clip.role),
      title: clean(clip.title),
      startMs: clip.startMs,
      endMs: clip.endMs,
    })),
    narration: plan.narration
      .map((item) => clean(item.text))
      .filter(Boolean)
      .join(narrationSeparator),
    ...(plan.cta?.trim() ? { cta: clean(plan.cta) } : {}),
    ...(plan.angle.trim() ? { titleAngle: clean(plan.angle) } : {}),
    format: formatForAspectRatio(plan.delivery.aspectRatio),
    aspectRatio: plan.delivery.aspectRatio,
    enabledClipRoles: unique(enabledClips.map((clip) => clip.role)),
    narrationStyle: {
      ...structuredClone(plan.narrationStyle),
      ...(context.narrationTone?.trim()
        ? { tone: context.narrationTone.trim() }
        : {}),
    },
    durationMs: artifact.durationMs,
    renderFingerprint: artifact.renderFingerprint,
  };
}

function idempotencyKey(input: {
  connectionId: string;
  outputPlanId: string;
  outputPlanRevision: number;
  renderArtifactId: string;
  metadata: PublicationMetadataSnapshot;
  privacyStatus: PublicationPrivacyStatus;
  scheduledAt: string | null;
}): string {
  return hash(stable(input));
}

function newUploadJob(
  id: string,
  publicationId: string,
  timestamp: string,
  attempt: number,
  nextAttemptAt = timestamp,
): PublishingJob {
  return {
    id,
    publicationId,
    kind: "youtube_upload",
    status: "queued",
    stage: "waiting",
    progress: 0,
    attempt,
    nextAttemptAt,
    leaseOwner: null,
    leaseExpiresAt: null,
    resumableSessionUrl: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    retryable: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function sanitizePublication(
  publication: Publication,
): PublicPublication {
  const strategy = publication.strategySnapshot;
  return {
    id: publication.id,
    outputPlanId: publication.outputPlanId,
    outputPlanRevision: publication.outputPlanRevision,
    renderArtifactId: publication.renderArtifactId,
    connectionId: publication.connectionId,
    platform: publication.platform,
    metadataSnapshot: {
      title: publication.metadataSnapshot.title,
      description: publication.metadataSnapshot.description,
      tags: structuredClone(publication.metadataSnapshot.tags),
      coverText: publication.metadataSnapshot.coverText,
      pinnedComment: publication.metadataSnapshot.pinnedComment,
    },
    strategySnapshot: {
      objective: strategy.objective,
      strategy: strategy.strategy,
      targetAudience: strategy.targetAudience,
      contentType: strategy.contentType,
      entityId: strategy.entityId,
      entityName: strategy.entityName,
      segmentStructure: structuredClone(strategy.segmentStructure),
      narration: strategy.narration,
      ...(strategy.cta ? { cta: strategy.cta } : {}),
      ...(strategy.titleAngle ? { titleAngle: strategy.titleAngle } : {}),
      format: strategy.format,
      ...(strategy.aspectRatio
        ? { aspectRatio: strategy.aspectRatio }
        : {}),
      ...(strategy.enabledClipRoles
        ? { enabledClipRoles: structuredClone(strategy.enabledClipRoles) }
        : {}),
      ...(strategy.narrationStyle
        ? { narrationStyle: structuredClone(strategy.narrationStyle) }
        : {}),
      ...(strategy.durationMs !== undefined
        ? { durationMs: strategy.durationMs }
        : {}),
    },
    privacyStatus: publication.privacyStatus,
    scheduledAt: publication.scheduledAt,
    publishedAt: publication.publishedAt,
    providerVideoId: publication.providerVideoId,
    providerUrl: publication.providerUrl,
    status: publication.status,
    createdAt: publication.createdAt,
    updatedAt: publication.updatedAt,
  };
}

export function sanitizePublishingJob(
  job: PublishingJob,
): PublicPublishingJob {
  return {
    id: job.id,
    publicationId: job.publicationId,
    kind: job.kind,
    status: job.status,
    stage: job.stage,
    progress: job.progress,
    attempt: job.attempt,
    nextAttemptAt: job.nextAttemptAt,
    lastErrorCode: job.lastErrorCode,
    retryable: job.retryable === true,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

export function toPublicationErrorResponse(error: unknown): {
  status: number;
  body: { code: string; error: string };
} {
  if (
    error instanceof PublicationServiceError ||
    (error &&
      typeof error === "object" &&
      (error as { name?: unknown }).name === "PublicationServiceError")
  ) {
    const serviceError = error as PublicationServiceError;
    return {
      status: serviceError.status,
      body: {
        code: serviceError.code,
        error: serviceError.publicMessage,
      },
    };
  }
  return {
    status: 500,
    body: {
      code: "PUBLICATION_COMMAND_FAILED",
      error: "Publication command failed",
    },
  };
}

export function createPublicationService(
  dependencies: PublicationServiceDependencies,
) {
  const now = dependencies.now ?? (() => new Date());
  const generateId =
    dependencies.generateId ??
    ((prefix: "publication" | "publishing-job") =>
      `${prefix}_${randomUUID()}`);

  return {
    async createDirect(command: CreateDirectPublicationCommand) {
      assertPrivacy(command.privacyStatus);
      const timestampDate = now();
      const timestamp = timestampDate.toISOString();
      const scheduledAt = normalizeScheduledAt(
        command.scheduledAt,
        timestampDate,
      );
      assertScheduledPrivacy(scheduledAt, command.privacyStatus);

      const connection = await dependencies.loadConnection(
        command.connectionId,
      );
      if (!connection) {
        fail("CONNECTION_NOT_FOUND", 404, "YouTube connection not found");
      }
      if (connection.status !== "active" || !connection.canPublish) {
        fail(
          "CONNECTION_INACTIVE",
          409,
          "YouTube connection is not active",
        );
      }

      const asset = await dependencies.loadDirectAsset?.(command.assetId);
      if (!asset) {
        fail("DIRECT_ASSET_NOT_FOUND", 404, "Uploaded video asset not found");
      }
      if (
        asset.mimeType !== "video/mp4" ||
        !asset.storagePathFingerprint.trim()
      ) {
        fail("DIRECT_ASSET_NOT_MP4", 422, "Uploaded video must be an MP4 file");
      }

      const title = clean(command.metadata.title);
      if (!title) {
        fail("PUBLICATION_TITLE_REQUIRED", 422, "Publication title is required");
      }
      if (title.length > 100) {
        fail("PUBLICATION_TITLE_TOO_LONG", 422, "Publication title is too long");
      }
      const description = clean(command.metadata.description);
      if (description.length > 5_000) {
        fail(
          "PUBLICATION_DESCRIPTION_TOO_LONG",
          422,
          "Publication description is too long",
        );
      }
      const tags = unique(command.metadata.tags);
      if (tags.join(",").length > 500) {
        fail("PUBLICATION_TAGS_TOO_LONG", 422, "Publication tags are too long");
      }
      const metadata: PublicationMetadataSnapshot = {
        title,
        description,
        tags,
        coverText: "",
        pinnedComment: "",
      };
      const strategy: PublicationStrategySnapshot = {
        objective: "direct_publish",
        strategy: "direct_upload",
        targetAudience: "",
        contentType: "uploaded_video",
        entityId: null,
        entityName: null,
        segmentStructure: [],
        narration: "",
        format: "uploaded-video",
        ...(asset.durationMs !== undefined
          ? { durationMs: asset.durationMs }
          : {}),
      };
      const outputPlanId = `direct:${asset.id}`;
      const outputPlanRevision = 1;
      const key = idempotencyKey({
        connectionId: connection.id,
        outputPlanId,
        outputPlanRevision,
        renderArtifactId: asset.id,
        metadata,
        privacyStatus: command.privacyStatus,
        scheduledAt,
      });
      const publicationId = generateId("publication");
      const publication: Publication = {
        id: publicationId,
        outputPlanId,
        outputPlanRevision,
        renderArtifactId: asset.id,
        renderArtifactFingerprint: asset.storagePathFingerprint,
        connectionId: connection.id,
        platform: "youtube",
        metadataSnapshot: metadata,
        strategySnapshot: strategy,
        privacyStatus: command.privacyStatus,
        scheduledAt,
        publishedAt: null,
        providerVideoId: null,
        providerUrl: null,
        status: "queued",
        idempotencyKey: key,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const job = newUploadJob(
        generateId("publishing-job"),
        publicationId,
        timestamp,
        0,
        scheduledAt ?? timestamp,
      );
      return dependencies.persistence.createPublicationWithJob(
        publication,
        job,
      );
    },

    async create(command: CreatePublicationCommand) {
      assertPrivacy(command.privacyStatus);
      const timestampDate = now();
      const timestamp = timestampDate.toISOString();
      const scheduledAt = normalizeScheduledAt(
        command.scheduledAt,
        timestampDate,
      );
      assertScheduledPrivacy(scheduledAt, command.privacyStatus);

      const connection = await dependencies.loadConnection(
        command.connectionId,
      );
      if (!connection) {
        fail("CONNECTION_NOT_FOUND", 404, "YouTube connection not found");
      }
      if (
        connection.status !== "active" ||
        !connection.canPublish
      ) {
        fail(
          "CONNECTION_INACTIVE",
          409,
          "YouTube connection is not active",
        );
      }

      const plan = await dependencies.loadOutputPlan(command.outputPlanId);
      if (!plan) {
        fail("OUTPUT_PLAN_NOT_FOUND", 404, "Output plan not found");
      }
      if (
        plan.id !== command.outputPlanId ||
        plan.revision !== command.expectedRevision
      ) {
        fail(
          "OUTPUT_PLAN_REVISION_CONFLICT",
          409,
          "Output plan revision changed",
        );
      }
      if (plan.targetPlatform !== "youtube") {
        fail(
          "OUTPUT_PLAN_PLATFORM_UNSUPPORTED",
          409,
          "Output plan does not target YouTube",
        );
      }
      if (plan.status !== "active") {
        fail(
          "OUTPUT_PLAN_NOT_ACTIVE",
          409,
          "Output plan is not active",
        );
      }
      if (
        plan.delivery.generation?.status !== "succeeded" ||
        plan.delivery.generation.validationErrors.length > 0
      ) {
        fail(
          "PUBLICATION_PACKAGE_NOT_CURRENT",
          409,
          "Publication package is not current",
        );
      }

      const artifact = await dependencies.loadRenderArtifact(
        command.renderArtifactId,
      );
      if (!artifact) {
        fail(
          "RENDER_ARTIFACT_NOT_FOUND",
          404,
          "Render artifact not found",
        );
      }
      if (
        artifact.outputPlanId !== plan.id ||
        artifact.outputPlanRevision !== plan.revision
      ) {
        fail(
          "RENDER_ARTIFACT_MISMATCH",
          409,
          "Render artifact does not match the output plan revision",
        );
      }
      if (artifact.kind !== "video" || artifact.mimeType !== "video/mp4") {
        fail(
          "RENDER_ARTIFACT_NOT_VIDEO",
          422,
          "Render artifact is not a publishable video",
        );
      }
      if (
        !artifact.storagePathFingerprint.trim() ||
        !artifact.renderFingerprint.trim()
      ) {
        fail(
          "RENDER_ARTIFACT_NOT_FOUND",
          404,
          "Render artifact not found",
        );
      }

      const sourceContext = await dependencies.loadSourceContext(plan);
      if (!sourceContext) {
        fail(
          "PUBLICATION_CONTEXT_NOT_FOUND",
          409,
          "Publication source context is unavailable",
        );
      }

      const metadata = metadataSnapshot(plan);
      const strategy = strategySnapshot(plan, artifact, sourceContext);
      const publicationId = generateId("publication");
      const key = idempotencyKey({
        connectionId: connection.id,
        outputPlanId: plan.id,
        outputPlanRevision: plan.revision,
        renderArtifactId: artifact.id,
        metadata,
        privacyStatus: command.privacyStatus,
        scheduledAt,
      });
      const publication: Publication = {
        id: publicationId,
        outputPlanId: plan.id,
        outputPlanRevision: plan.revision,
        renderArtifactId: artifact.id,
        renderArtifactFingerprint: artifact.storagePathFingerprint,
        connectionId: connection.id,
        platform: "youtube",
        metadataSnapshot: metadata,
        strategySnapshot: strategy,
        privacyStatus: command.privacyStatus,
        scheduledAt,
        publishedAt: null,
        providerVideoId: null,
        providerUrl: null,
        status: "queued",
        idempotencyKey: key,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      const job = newUploadJob(
        generateId("publishing-job"),
        publicationId,
        timestamp,
        0,
        scheduledAt ?? timestamp,
      );
      return dependencies.persistence.createPublicationWithJob(
        publication,
        job,
      );
    },

    async get(publicationId: string) {
      const publication =
        await dependencies.persistence.getPublication(publicationId);
      if (!publication) return null;
      return {
        publication,
        jobs: await dependencies.persistence.listJobs(publicationId),
      };
    },

    async list() {
      const publications =
        await dependencies.persistence.listPublications();
      return Promise.all(
        publications.map(async (publication) => ({
          publication,
          jobs: await dependencies.persistence.listJobs(publication.id),
        })),
      );
    },

    async retry(publicationId: string) {
      const publication =
        await dependencies.persistence.getPublication(publicationId);
      if (!publication) {
        fail("PUBLICATION_NOT_FOUND", 404, "Publication not found");
      }
      const existingJobs =
        await dependencies.persistence.listJobs(publicationId);
      const latest = [...existingJobs].sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) ||
          right.id.localeCompare(left.id),
      )[0];
      if (
        publication.status !== "failed" ||
        !latest ||
        latest.status !== "failed" ||
        latest.retryable !== true
      ) {
        fail(
          "PUBLICATION_NOT_RETRYABLE",
          409,
          "Publication cannot be retried",
        );
      }
      const timestamp = now().toISOString();
      const retryJob = newUploadJob(
        generateId("publishing-job"),
        publicationId,
        timestamp,
        latest.attempt + 1,
      );
      const result = await dependencies.persistence.retryPublication(
        publicationId,
        retryJob,
        timestamp,
      );
      if (!result) {
        fail(
          "PUBLICATION_NOT_RETRYABLE",
          409,
          "Publication cannot be retried",
        );
      }
      return result;
    },

    async cancel(publicationId: string) {
      const publication =
        await dependencies.persistence.getPublication(publicationId);
      if (!publication) {
        fail("PUBLICATION_NOT_FOUND", 404, "Publication not found");
      }
      const result = await dependencies.persistence.cancelPublication(
        publicationId,
        now().toISOString(),
      );
      if (!result) {
        fail(
          "PUBLICATION_NOT_CANCELLABLE",
          409,
          "Publication cannot be cancelled",
        );
      }
      return result;
    },
  };
}

export type PublicationService = ReturnType<typeof createPublicationService>;
