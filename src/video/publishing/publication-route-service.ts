import { createHash } from "node:crypto";
import { existsSync } from "node:fs";

import { getCreativeBrief } from "../brief/store";
import { getCampaignPlan } from "../campaign/store";
import { getVideoAsset } from "../asset-store";
import { getOutputPlan } from "../output-plan/store";
import { getVideoPortrait } from "../portrait/store";
import { getRenderArtifact, getRenderJob } from "../render/store";
import type { RenderArtifact, RenderJob } from "../render/types";
import { getSharedPublishingDatabase } from "./shared-database";
import {
  createPublicationService,
  type PublicationPersistence,
  type PublicationSourceRenderArtifact,
  type PublicationSourceOutputPlan,
} from "./publication-service";

function sourceOutputPlan(
  outputPlanId: string,
): PublicationSourceOutputPlan | null {
  const plan = getOutputPlan(outputPlanId);
  if (!plan) return null;
  const voice = plan.timeline.audio.voice;
  return {
    id: plan.id,
    campaignId: plan.campaignId,
    campaignVersion: plan.campaignVersion,
    revision: plan.revision,
    status: plan.status,
    targetPlatform: plan.targetPlatform,
    angle: plan.angle,
    hypothesis: plan.hypothesis,
    cta: plan.cta,
    delivery: {
      title: plan.delivery.title,
      description: plan.delivery.description,
      tags: plan.delivery.tags,
      coverText: plan.delivery.coverText ?? "",
      pinnedComment: plan.delivery.pinnedComment ?? "",
      aspectRatio: plan.delivery.aspectRatio,
      generation: plan.delivery.generation
        ? structuredClone(plan.delivery.generation)
        : undefined,
    },
    clips: plan.timeline.clips.map((clip) => ({
      id: clip.id,
      role: clip.role,
      title: clip.title,
      startMs: clip.startMs,
      endMs: clip.endMs,
      enabled: clip.enabled,
    })),
    narration: plan.timeline.narration.map((item) => ({ text: item.text })),
    narrationStyle: {
      language: plan.activeLanguage,
      voice: voice?.voice ?? "",
      speed: voice?.speed ?? 1,
      subtitlePreset: plan.timeline.subtitleStyle?.preset ?? "clean",
      subtitlePosition: plan.timeline.subtitleStyle?.position ?? "bottom",
      subtitleEffect: plan.timeline.subtitleStyle?.effect ?? "outline",
    },
  };
}

function publishingPersistence(): PublicationPersistence {
  const database = getSharedPublishingDatabase();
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

export function publicationSourceRenderArtifact(
  artifact: RenderArtifact,
  renderJob: RenderJob | null,
  mediaExists: boolean,
): PublicationSourceRenderArtifact | null {
  const artifactAttached =
    renderJob?.artifactId === artifact.id ||
    renderJob?.artifactIds?.includes(artifact.id) === true;
  if (
    !mediaExists ||
    !renderJob?.fingerprint.trim() ||
    renderJob.id !== artifact.renderId ||
    renderJob.status !== "completed" ||
    renderJob.stage !== "completed" ||
    renderJob.outputPlanId !== artifact.outputPlanId ||
    renderJob.outputPlanRevision !== artifact.outputPlanRevision ||
    !artifactAttached
  ) {
    return null;
  }
  return {
    id: artifact.id,
    outputPlanId: artifact.outputPlanId,
    outputPlanRevision: artifact.outputPlanRevision,
    kind: artifact.kind,
    mimeType: artifact.mimeType,
    storagePathFingerprint: createHash("sha256")
      .update(artifact.storagePath)
      .digest("hex"),
    renderFingerprint: renderJob.fingerprint,
    durationMs: artifact.durationMs,
    width: artifact.width,
    height: artifact.height,
  };
}

export function getPublicationRouteService() {
  const database = getSharedPublishingDatabase();
  return createPublicationService({
    persistence: publishingPersistence(),
    loadConnection: (id) => {
      const connection = database.connections.get(id);
      return connection
        ? {
            id: connection.id,
            status: connection.status,
            canPublish: Boolean(connection.encryptedRefreshToken),
          }
        : null;
    },
    loadOutputPlan: sourceOutputPlan,
    loadRenderArtifact: (id) => {
      const artifact = getRenderArtifact(id);
      if (!artifact) return null;
      return publicationSourceRenderArtifact(
        artifact,
        getRenderJob(artifact.renderId),
        existsSync(artifact.storagePath),
      );
    },
    loadSourceContext: (plan) => {
      const campaign = getCampaignPlan(plan.campaignId);
      if (
        !campaign ||
        campaign.version !== plan.campaignVersion ||
        campaign.status === "stale"
      ) {
        return null;
      }
      const brief = getCreativeBrief(campaign.creativeBriefId);
      const portrait = getVideoPortrait(campaign.videoPortraitId);
      if (
        !brief ||
        !portrait ||
        brief.version !== campaign.creativeBriefVersion ||
        portrait.version !== campaign.videoPortraitVersion ||
        brief.status === "stale" ||
        portrait.status === "stale"
      ) {
        return null;
      }
      return {
        objective: brief.objective,
        strategy:
          brief.operationStrategy?.trim() ||
          plan.hypothesis.trim() ||
          plan.angle.trim(),
        targetAudience: brief.audience,
        contentType: portrait.contentIdentity.contentType,
        entityId: portrait.entityProfileIds[0] ?? null,
        entityName: portrait.contentIdentity.entityName || null,
        narrationTone: brief.tone,
      };
    },
    loadDirectAsset: (id) => {
      const asset = getVideoAsset(id);
      const mimeType = asset?.platformMetadata?.mimeType;
      if (
        !asset ||
        asset.ingestStatus !== "ready" ||
        asset.mediaStatus !== "ready" ||
        !asset.storagePath ||
        !existsSync(asset.storagePath) ||
        typeof mimeType !== "string"
      ) {
        return null;
      }
      return {
        id: asset.id,
        mimeType,
        storagePathFingerprint: createHash("sha256")
          .update(asset.storagePath)
          .digest("hex"),
        ...(asset.durationMs !== undefined
          ? { durationMs: asset.durationMs }
          : {}),
      };
    },
  });
}
