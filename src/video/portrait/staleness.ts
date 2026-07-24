import { getStoredVideoAnalysisBundle } from "../analysis-store";
import { getEntityProfile, getVideoAnalysisConfirmation } from "../entities/store";
import { getEvidenceRecord } from "../evidence/store";
import { getVideoPortrait, listVideoPortraits, markVideoPortraitStale } from "./store";
import type { VideoPortrait } from "./types";
import { getVideoOpsJob } from "../job-store";

export function getVideoPortraitStaleReason(portrait: VideoPortrait) {
  const job = getVideoOpsJob(portrait.jobId);
  if (!job) return "analysis_changed";
  const latestAnalysisByAsset = new Map<string, NonNullable<ReturnType<typeof getStoredVideoAnalysisBundle>>>();
  for (const id of job.analysisBundleIds) {
    const analysis = getStoredVideoAnalysisBundle(id);
    if (!analysis) continue;
    const current = latestAnalysisByAsset.get(analysis.assetId);
    if (
      !current ||
      analysis.version > current.version ||
      (analysis.version === current.version && analysis.createdAt > current.createdAt)
    ) {
      latestAnalysisByAsset.set(analysis.assetId, analysis);
    }
  }
  if ([...latestAnalysisByAsset.values()].some((analysis) => !portrait.analysisBundleIds.includes(analysis.id))) {
    return "analysis_changed";
  }
  for (const dependency of portrait.dependencySnapshot.analyses) {
    const current = getStoredVideoAnalysisBundle(dependency.id);
    if (!current || current.version !== dependency.version) return "analysis_changed";
  }
  for (const dependency of portrait.dependencySnapshot.evidence) {
    const current = getEvidenceRecord(dependency.id);
    if (!current || current.updatedAt !== dependency.updatedAt || current.isActive !== dependency.isActive || current.adoptionState !== dependency.adoptionState) {
      return "evidence_changed";
    }
  }
  for (const dependency of portrait.dependencySnapshot.entities) {
    const current = getEntityProfile(dependency.id);
    if (!current || current.updatedAt !== dependency.updatedAt) return "entity_changed";
  }
  for (const dependency of portrait.dependencySnapshot.confirmations) {
    const current = getVideoAnalysisConfirmation(dependency.analysisId);
    if (!current || current.updatedAt !== dependency.updatedAt) return "confirmation_changed";
  }
  return null;
}

export function refreshVideoPortraitStaleness(id: string) {
  const portrait = getVideoPortrait(id);
  if (!portrait || portrait.status === "stale") return portrait;
  const reason = getVideoPortraitStaleReason(portrait);
  return reason ? markVideoPortraitStale(id, reason) : portrait;
}

export function markVideoPortraitsStaleForJob(jobId: string, reason: string) {
  return listVideoPortraits({ jobId })
    .filter((portrait) => portrait.status !== "stale")
    .map((portrait) => markVideoPortraitStale(portrait.id, reason))
    .filter(Boolean);
}

export function markVideoPortraitsStaleForAssociation(
  association: { jobId?: string; assetId?: string; analysisBundleId?: string },
  reason: string,
) {
  return listVideoPortraits()
    .filter((portrait) =>
      (association.jobId && portrait.jobId === association.jobId) ||
      (association.assetId && portrait.sourceAssetIds.includes(association.assetId)) ||
      (association.analysisBundleId && portrait.analysisBundleIds.includes(association.analysisBundleId))
    )
    .filter((portrait) => portrait.status !== "stale")
    .map((portrait) => markVideoPortraitStale(portrait.id, reason))
    .filter(Boolean);
}
