import type { CreateVideoPortraitInput, VideoPortrait } from "./types";

export function assertValidVideoPortrait(input: CreateVideoPortraitInput | VideoPortrait) {
  if (!input.jobId.trim() || input.sourceAssetIds.length === 0 || input.analysisBundleIds.length === 0) {
    throw new Error("Video portrait requires job, source asset, and analysis provenance");
  }
  if (input.entityProfileIds.length === 0) {
    throw new Error("Video portrait requires confirmed entity profiles");
  }
  if (input.guidance && Object.values(input.guidance).some((items) => !Array.isArray(items) || items.some((item) => typeof item !== "string"))) {
    throw new Error("Video portrait guidance must contain string lists");
  }
  if (input.operationalAssessment && Object.values(input.operationalAssessment)
    .some((items) => !Array.isArray(items) || items.some((item) => typeof item !== "string"))) {
    throw new Error("Video portrait operational assessment must contain string lists");
  }
  const sourceAssets = new Set(input.sourceAssetIds);
  const analysisBundles = new Set(input.analysisBundleIds);
  const evidenceIds = new Set(input.evidenceIds);
  const unitIds = new Set<string>();
  for (const unit of input.timelineUnits) {
    if (!sourceAssets.has(unit.sourceAssetId)) {
      throw new Error("Timeline unit source asset is outside portrait sources");
    }
    if (!analysisBundles.has(unit.analysisBundleId)) {
      throw new Error("Timeline unit analysis bundle is outside portrait analyses");
    }
    if (unit.semanticSegmentIds.length === 0) {
      throw new Error("Timeline unit requires semantic segment provenance");
    }
    if (unit.startMs < 0 || unit.endMs <= unit.startMs) {
      throw new Error("Timeline unit has invalid time bounds");
    }
    if (unitIds.has(unit.id)) {
      throw new Error("Timeline unit IDs must be unique");
    }
    if (unit.evidenceIds.some((id) => !evidenceIds.has(id))) {
      throw new Error("Timeline unit references evidence outside the portrait");
    }
    if ([unit.contentTags, unit.eventTags, unit.emotionTags, unit.operationalTags, unit.notGoodFor]
      .some((items) => items !== undefined && (!Array.isArray(items) || items.some((item) => typeof item !== "string")))) {
      throw new Error("Timeline unit intelligence must contain string lists");
    }
    unitIds.add(unit.id);
  }
  if (input.selection) {
    if (input.selection.recommendedUnitIds.some((id) => !unitIds.has(id))) {
      throw new Error("Portrait selection references an unknown timeline unit");
    }
    if (Object.keys(input.selection.reasons).some((id) => !unitIds.has(id)) ||
      Object.keys(input.selection.representativeScores).some((id) => !unitIds.has(id))) {
      throw new Error("Portrait selection metadata references an unknown timeline unit");
    }
    for (const group of input.selection.groups) {
      if (group.unitIds.length < 2 || group.unitIds.some((id) => !unitIds.has(id)) || !group.unitIds.includes(group.recommendedUnitId)) {
        throw new Error("Portrait selection group is invalid");
      }
    }
  }
  for (const opportunity of input.clipOpportunities) {
    if (opportunity.timelineUnitIds.some((id) => !unitIds.has(id))) {
      throw new Error("Clip opportunity references an unknown timeline unit");
    }
    if (opportunity.evidenceIds.some((id) => !evidenceIds.has(id))) {
      throw new Error("Clip opportunity references evidence outside the portrait");
    }
  }
  for (const value of input.valueMap) {
    if (value.evidenceIds.some((id) => !evidenceIds.has(id))) {
      throw new Error("Portrait value references evidence outside the portrait");
    }
  }
  for (const boundary of input.riskBoundaries) {
    if (boundary.evidenceIds.some((id) => !evidenceIds.has(id))) {
      throw new Error("Risk boundary references evidence outside the portrait");
    }
  }
  for (const score of [
    input.contentIdentity.confidence,
    input.quality.score,
    input.quality.completeness,
    input.quality.timedEvidenceCoverage,
    ...input.valueMap.map((item) => item.score),
    ...input.clipOpportunities.map((item) => item.score),
    ...input.timelineUnits.flatMap((unit) => Object.values(unit.useScores ?? {})),
    ...Object.values(input.selection?.representativeScores ?? {}),
  ]) {
    if (!Number.isFinite(score) || score < 0 || score > 1) {
      throw new Error("Video portrait scores must be between 0 and 1");
    }
  }
}
