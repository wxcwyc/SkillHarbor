import { NextResponse } from "next/server";

import { getStoredVideoAnalysisBundle } from "../../../../../../src/video/analysis-store";
import { resolveContentProfile } from "../../../../../../src/video/content-profiles";
import {
  buildEntityCandidatesFromAnalysis,
  isEligibleSupportingEntitySource,
  isReliableEntityLabel,
} from "../../../../../../src/video/entities/resolver";
import { confirmAnalysisEntity, getVideoAnalysisConfirmation } from "../../../../../../src/video/entities/store";
import type { EntityProfileType } from "../../../../../../src/video/entities/types";
import { getVideoAsset } from "../../../../../../src/video/asset-store";
import type { StoredVideoAnalysisBundle, VideoClassification, VideoContentType, VideoObjective } from "../../../../../../src/video/types";
import { isSafePublicHttpsUrl } from "../../../../../../src/video/research/registry";
import { markVideoPortraitsStaleForAssociation } from "../../../../../../src/video/portrait/staleness";
import { recordVideoAuditEventSafe } from "../../../../../../src/video/audit/store";
import { listEvidenceRecords } from "../../../../../../src/video/evidence/store";
import type { EvidenceRecord } from "../../../../../../src/video/evidence/types";

export const runtime = "nodejs";

function isContentType(value: unknown): value is VideoContentType {
  return value === "game" ||
    value === "short_drama" ||
    value === "knowledge" ||
    value === "seeding" ||
    value === "local_life" ||
    value === "tutorial" ||
    value === "product_review" ||
    value === "interview" ||
    value === "vlog" ||
    value === "unknown";
}

function isObjective(value: unknown): value is VideoObjective {
  return value === "growth" ||
    value === "conversion" ||
    value === "seeding" ||
    value === "education" ||
    value === "entertainment" ||
    value === "brand";
}

function isEntityType(value: unknown): value is EntityProfileType {
  return value === "game" ||
    value === "product" ||
    value === "person" ||
    value === "place" ||
    value === "series" ||
    value === "topic" ||
    value === "brand";
}

function stringArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function parseClassification(value: unknown, fallback: VideoClassification): VideoClassification | null {
  if (!value || typeof value !== "object") {
    return fallback;
  }

  const record = value as Record<string, unknown>;
  if (!isContentType(record.contentType)) {
    return null;
  }

  const objective = isObjective(record.objective) ? record.objective : fallback.objective;
  const reasons = stringArray(record.reasons);

  return {
    contentType: record.contentType,
    confidence: fallback.confidence,
    objective,
    reasons: reasons.length > 0 ? reasons : fallback.reasons,
    selectedProfileId: resolveContentProfile(record.contentType)?.id ?? fallback.selectedProfileId,
  };
}

function parseRequestEntity(
  value: unknown,
  fallbackEntityType: EntityProfileType,
) {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const label = typeof record.label === "string" ? record.label.trim() : "";
  const candidateId = typeof record.candidateId === "string" ? record.candidateId.trim() : undefined;
  const entityType = isEntityType(record.entityType) ? record.entityType : fallbackEntityType;
  return {
    candidateId,
    label,
    entityType,
    aliases: stringArray(record.aliases),
    officialSourceUrls: stringArray(record.officialSourceUrls),
  };
}

function resolveAnalysis(analysisId: string) {
  const bundle = getStoredVideoAnalysisBundle(decodeURIComponent(analysisId).trim());
  if (!bundle) return null;
  const asset = getVideoAsset(bundle.assetId);
  const analysisJobId = typeof bundle.technicalMetadata.analysisJobId === "string"
    ? bundle.technicalMetadata.analysisJobId
    : undefined;
  const supportingEvidence = listEvidenceRecords().filter((record) =>
    record.isActive &&
    record.adoptionState !== "rejected" &&
    (!record.assetId || record.assetId === bundle.assetId) &&
    (!record.analysisBundleId || record.analysisBundleId === bundle.id) &&
    (!record.jobId || record.jobId === analysisJobId) &&
    (record.assetId === bundle.assetId || record.analysisBundleId === bundle.id)
  );
  const entitySupportingSources = supportingEvidence
    .map((record: EvidenceRecord) => ({
      entityName: record.entityName,
      sourceTitle: record.sourceTitle,
      sourceUrl: record.sourceUrl,
    }))
    .filter(isEligibleSupportingEntitySource);
  const candidates = buildEntityCandidatesFromAnalysis({
    analysisId: bundle.id,
    classification: bundle.classification,
    title: bundle.metadata.title,
    platformMetadata: asset?.platformMetadata,
    transcriptText: bundle.transcriptText,
    ocrText: bundle.ocrText,
    visualSummary: bundle.visualSummary,
    supportingSources: entitySupportingSources,
  });
  return { bundle, candidates, entitySupportingSources };
}

function analysisInformation(bundle: StoredVideoAnalysisBundle, entityReferenceSources: number) {
  const semanticSummary = bundle.semanticSegments
    .map((segment) => segment.summary?.trim())
    .filter((value): value is string => Boolean(value))
    .slice(0, 3)
    .join("；");
  const contextSnapshot = bundle.technicalMetadata.analysisContextSnapshot;
  const needsReview = bundle.technicalMetadata.semanticUnderstandingNeedsReview === true;
  const degradedReason = typeof bundle.technicalMetadata.semanticUnderstandingDegradedReason === "string"
    ? bundle.technicalMetadata.semanticUnderstandingDegradedReason
    : undefined;
  const visualSignalCount = bundle.signals.filter((signal) =>
    signal.kind === "frameOcr" || signal.evidence?.source === "visual_model"
  ).length;
  const completeEvents = (bundle.localEventObservations ?? []).filter((event) =>
    event.subject.trim() && event.action.trim() && event.result.trim()
  );
  const representativeEventIds = new Set(completeEvents
    .filter((event) => event.confidence >= 0.7)
    .map((event) => event.id));
  const validatedVisualEvents = completeEvents.length;
  const representativeEvents = bundle.globalUnderstanding
    ? bundle.globalUnderstanding.keyEventIds.filter((id) => representativeEventIds.has(id)).slice(0, 5).length
    : Math.min(5, representativeEventIds.size);
  const meaningfulTranscriptSegments = bundle.transcriptSegments.filter((segment) =>
    segment.text.replace(/[.\s…，。！？!?、:：;；'"“”‘’()[\]{}_-]+/g, "").length >= 2
  ).length;

  return {
    summary: bundle.globalUnderstanding?.theme.trim() || semanticSummary || bundle.visualSummary?.trim() || bundle.transcriptText?.trim().slice(0, 500) || bundle.metadata.title || "暂无可确认的视频摘要",
    transcriptSegments: bundle.transcriptSegments.length,
    meaningfulTranscriptSegments,
    transcriptQuality: bundle.transcriptQuality?.label,
    visualCandidates: bundle.eventCandidates?.length ?? visualSignalCount,
    validatedVisualEvents,
    keyEvents: representativeEvents,
    visualObservations: validatedVisualEvents || visualSignalCount,
    supportingContext: Array.isArray(contextSnapshot) ? contextSnapshot.length : 0,
    entityReferenceSources,
    llmModel: bundle.providerVersions.semantic_understanding,
    needsReview,
    degradedReason,
  };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ analysisId: string }> },
) {
  const { analysisId } = await context.params;
  const resolved = resolveAnalysis(analysisId);
  if (!resolved) {
    return NextResponse.json({ error: "Video analysis not found" }, { status: 404 });
  }
  const storedConfirmation = getVideoAnalysisConfirmation(resolved.bundle.id);
  const confirmationNeedsReview = Boolean(
    storedConfirmation && !isReliableEntityLabel(storedConfirmation.entity.label)
  );
  return NextResponse.json({
    analysisId: resolved.bundle.id,
    classification: resolved.bundle.classification,
    candidates: resolved.candidates,
    information: analysisInformation(resolved.bundle, resolved.entitySupportingSources.length),
    confirmation: confirmationNeedsReview ? null : storedConfirmation,
    confirmationNeedsReview,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ analysisId: string }> },
) {
  const { analysisId } = await context.params;
  const resolved = resolveAnalysis(analysisId);

  if (!resolved) {
    return NextResponse.json({ error: "Video analysis not found" }, { status: 404 });
  }
  const { bundle, candidates } = resolved;
  const fallbackEntityType = candidates[0]?.entityType ?? "topic";

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid confirmation payload" }, { status: 400 });
  }

  const classification = parseClassification(body.classification, bundle.classification);
  if (!classification) {
    return NextResponse.json({ error: "Invalid classification correction" }, { status: 400 });
  }

  const requestEntity = parseRequestEntity(body.entity, fallbackEntityType);
  if (!requestEntity) {
    return NextResponse.json({ error: "Entity confirmation is required" }, { status: 400 });
  }
  if (requestEntity.officialSourceUrls.some((url) => !isSafePublicHttpsUrl(url))) {
    return NextResponse.json({ error: "Invalid official source URL" }, { status: 400 });
  }

  const matchedCandidate = requestEntity.candidateId
    ? candidates.find((candidate) => candidate.candidateId === requestEntity.candidateId)
    : undefined;

  if (requestEntity.candidateId && !matchedCandidate) {
    return NextResponse.json({ error: "Entity candidate does not match stored analysis" }, { status: 422 });
  }

  const label = matchedCandidate?.label ?? requestEntity.label;
  const entityType = matchedCandidate?.entityType ?? requestEntity.entityType;

  if (!label || !isEntityType(entityType)) {
    return NextResponse.json({ error: "Confirmed entity label and type are required" }, { status: 400 });
  }

  const confirmedBy = typeof body.confirmedBy === "string" && body.confirmedBy.trim()
    ? body.confirmedBy.trim()
    : undefined;

  const confirmed = confirmAnalysisEntity({
    analysisId: bundle.id,
    assetId: bundle.assetId,
    classification,
    entity: {
      candidateId: matchedCandidate?.candidateId,
      label,
      entityType,
      aliases: [...(matchedCandidate?.mentions ?? []), ...requestEntity.aliases],
      officialSourceUrls: requestEntity.officialSourceUrls,
      confidence: matchedCandidate?.confidence ?? 0.95,
    },
    confirmedBy,
  });
  markVideoPortraitsStaleForAssociation({ assetId: bundle.assetId, analysisBundleId: bundle.id }, "confirmation_changed");
  recordVideoAuditEventSafe({ action: "analysis.confirmation_changed", status: "user_action", assetId: bundle.assetId, analysisId: bundle.id, metadata: { contentType: classification.contentType, entityType, entityLabel: label } });

  return NextResponse.json({
    analysisId: bundle.id,
    candidates,
    entityProfile: confirmed.entityProfile,
    confirmation: confirmed.confirmation,
  });
}
