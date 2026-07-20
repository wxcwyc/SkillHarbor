import type { CreateVideoPortraitInput, VideoPortrait } from "./types";

export function assertValidVideoPortrait(input: CreateVideoPortraitInput | VideoPortrait) {
  if (!input.jobId.trim() || input.sourceAssetIds.length === 0 || input.analysisBundleIds.length === 0) {
    throw new Error("Video portrait requires job, source asset, and analysis provenance");
  }
  if (input.entityProfileIds.length === 0) {
    throw new Error("Video portrait requires confirmed entity profiles");
  }
  const sourceAssets = new Set(input.sourceAssetIds);
  const analysisBundles = new Set(input.analysisBundleIds);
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
    unitIds.add(unit.id);
  }
  for (const opportunity of input.clipOpportunities) {
    if (opportunity.timelineUnitIds.some((id) => !unitIds.has(id))) {
      throw new Error("Clip opportunity references an unknown timeline unit");
    }
  }
  for (const score of [
    input.contentIdentity.confidence,
    input.quality.score,
    input.quality.completeness,
    input.quality.timedEvidenceCoverage,
    ...input.valueMap.map((item) => item.score),
    ...input.clipOpportunities.map((item) => item.score),
  ]) {
    if (!Number.isFinite(score) || score < 0 || score > 1) {
      throw new Error("Video portrait scores must be between 0 and 1");
    }
  }
}
