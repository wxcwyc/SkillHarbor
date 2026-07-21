import { getVideoAsset } from "../asset-store";
import { getVideoOpsJob } from "../job-store";
import { getVideoPortrait } from "../portrait/store";
import type { VideoPortrait, VideoPortraitClipOpportunity, VideoPortraitTimelineUnit } from "../portrait/types";
import { getPortraitSlice, listPortraitSlices, replacePortraitSlices, updatePortraitSlice } from "./store";
import type { SavePortraitSliceInput } from "./types";

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function sliceFromUnits(
  jobId: string,
  portrait: VideoPortrait,
  units: VideoPortraitTimelineUnit[],
  opportunity?: VideoPortraitClipOpportunity,
): SavePortraitSliceInput {
  const valueDimensions = unique(units.flatMap((unit) => unit.valueDimensions));
  const suggestedUses = unique(units.flatMap((unit) => unit.recommendedUses ?? [])) as SavePortraitSliceInput["suggestedUses"];
  const confidences = units.map((unit) => unit.confidence).filter((value): value is number => typeof value === "number");
  const evidenceIds = unique([...(opportunity?.evidenceIds ?? []), ...units.flatMap((unit) => unit.evidenceIds)]);
  return {
    jobId,
    videoPortraitId: portrait.id,
    videoPortraitVersion: portrait.version,
    sourceAssetId: units[0]!.sourceAssetId,
    portraitTimelineUnitIds: units.map((unit) => unit.id),
    sourceOpportunityId: opportunity?.id,
    startMs: Math.min(...units.map((unit) => unit.startMs)),
    endMs: Math.max(...units.map((unit) => unit.endMs)),
    role: opportunity?.role ?? units[0]!.role,
    semanticSummary: units.map((unit) => unit.summary).filter(Boolean).join(" / ").slice(0, 500),
    evidenceIds,
    valueDimensions,
    valueScores: valueDimensions.map((dimension) => {
      const value = portrait.valueMap.find((item) => item.dimension === dimension);
      return { dimension, score: value?.score ?? 0.5, evidenceIds: (value?.evidenceIds ?? []).filter((id) => evidenceIds.includes(id)) };
    }),
    suggestedUses,
    enabled: true,
    qualityScore: opportunity?.score ?? (confidences.length > 0 ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length : 0.5),
    integrityRisk: {
      constraints: [...portrait.integrityConstraints],
      riskFlags: unique([...units.flatMap((unit) => unit.riskFlags), ...portrait.risks]),
      avoidReasons: unique(units.flatMap((unit) => unit.avoidReasons ?? [])),
    },
  };
}

export function generatePortraitSlices(input: { jobId: string; videoPortraitId: string }) {
  const job = getVideoOpsJob(input.jobId);
  if (!job) throw new Error("VideoOps job not found");
  const portrait = getVideoPortrait(input.videoPortraitId);
  if (!portrait || portrait.status !== "confirmed") throw new Error("A confirmed portrait is required");
  if (portrait.jobId !== job.id) throw new Error("Portrait does not belong to job");
  if (portrait.sourceAssetIds.some((assetId) => !job.sourceAssetIds.includes(assetId))) {
    throw new Error("Portrait source asset is outside job");
  }
  const existing = listPortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });
  if (existing.length > 0 && existing.every((slice) =>
    slice.videoPortraitVersion === portrait.version &&
    job.sourceAssetIds.includes(slice.sourceAssetId) &&
    slice.portraitTimelineUnitIds.every((unitId) => portrait.timelineUnits.some((unit) => unit.id === unitId))
  )) return existing;

  const unitsById = new Map(portrait.timelineUnits.map((unit) => [unit.id, unit]));
  const inputs: SavePortraitSliceInput[] = [];
  for (const opportunity of portrait.clipOpportunities) {
    const units = opportunity.timelineUnitIds.map((id) => unitsById.get(id)).filter((unit): unit is VideoPortraitTimelineUnit => Boolean(unit));
    if (units.length !== opportunity.timelineUnitIds.length) throw new Error("Portrait opportunity references an unknown timeline unit");
    const byAsset = new Map<string, VideoPortraitTimelineUnit[]>();
    for (const unit of units) byAsset.set(unit.sourceAssetId, [...(byAsset.get(unit.sourceAssetId) ?? []), unit]);
    for (const assetUnits of byAsset.values()) inputs.push(sliceFromUnits(job.id, portrait, assetUnits, opportunity));
  }
  if (inputs.length === 0) {
    for (const unit of portrait.timelineUnits) inputs.push(sliceFromUnits(job.id, portrait, [unit]));
  }
  if (inputs.length === 0) throw new Error("Confirmed portrait has no semantic units to slice");
  return replacePortraitSlices(portrait.id, inputs);
}

export function updatePortraitSliceSelection(input: { id: string; enabled?: boolean; startMs?: number; endMs?: number }) {
  const slice = getPortraitSlice(input.id);
  if (!slice) throw new Error("Portrait slice not found");
  const job = getVideoOpsJob(slice.jobId);
  const portrait = getVideoPortrait(slice.videoPortraitId);
  if (!job || !portrait || portrait.status !== "confirmed" || portrait.version !== slice.videoPortraitVersion) {
    throw new Error("Portrait slice source is no longer current");
  }
  if (!job.sourceAssetIds.includes(slice.sourceAssetId)) throw new Error("Portrait slice source asset is outside job");
  const startMs = input.startMs ?? slice.startMs;
  const endMs = input.endMs ?? slice.endMs;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < 0 || endMs <= startMs) {
    throw new Error("Portrait slice has invalid boundaries");
  }
  const durationMs = getVideoAsset(slice.sourceAssetId)?.durationMs;
  if (durationMs === undefined || endMs > durationMs) throw new Error("Portrait slice boundaries are outside the source video");
  const sourceUnits = portrait.timelineUnits.filter((unit) => slice.portraitTimelineUnitIds.includes(unit.id));
  if (sourceUnits.length === 0 || !sourceUnits.some((unit) => unit.startMs < endMs && unit.endMs > startMs)) {
    throw new Error("Portrait slice boundaries no longer overlap semantic evidence");
  }
  return updatePortraitSlice(slice.id, {
    enabled: input.enabled ?? slice.enabled,
    startMs: Math.round(startMs),
    endMs: Math.round(endMs),
  });
}
