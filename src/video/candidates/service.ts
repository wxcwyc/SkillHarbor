import { refreshCreativeBriefStaleness } from "../brief/service";
import { resolveContentProfile } from "../content-profiles";
import { getVideoOpsJob } from "../job-store";
import { getVideoPortrait } from "../portrait/store";
import type { VideoPortrait, VideoPortraitClipOpportunity, VideoPortraitTimelineUnit } from "../portrait/types";
import { replaceCampaignCandidates } from "./store";
import type { SaveCampaignCandidateInput } from "./types";

type GenerateCampaignCandidatesInput = {
  jobId: string;
  videoPortraitId: string;
  creativeBriefId: string;
};

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function clamp(score: number) {
  return Math.max(0, Math.min(1, score));
}

function candidateFromUnits(
  units: VideoPortraitTimelineUnit[],
  portrait: VideoPortrait,
  opportunity: VideoPortraitClipOpportunity | undefined,
  input: GenerateCampaignCandidatesInput,
  brief: NonNullable<ReturnType<typeof refreshCreativeBriefStaleness>>,
): SaveCampaignCandidateInput {
  const profile = resolveContentProfile(portrait.contentIdentity.contentType);
  if (!profile) throw new Error("Slicing profile is required for campaign candidates");
  const objectiveWeights = profile.slicing.objectiveWeights[brief.objective];
  const dimensions = unique(units.flatMap((unit) => unit.valueDimensions));
  const valueScores = dimensions.map((dimension) => {
    const value = portrait.valueMap.find((item) => item.dimension === dimension);
    return { dimension, score: value?.score ?? 0.5, evidenceIds: value?.evidenceIds ?? [] };
  });
  const weighted = valueScores.map((value) => {
    const objectiveWeight = objectiveWeights[value.dimension] ?? 0.65;
    const focusBoost = brief.focusPoints.includes(value.dimension) ? 0.2 : 0;
    return { score: value.score, weight: objectiveWeight + focusBoost };
  });
  const valueScore = weighted.length > 0
    ? weighted.reduce((sum, item) => sum + item.score * item.weight, 0) / weighted.reduce((sum, item) => sum + item.weight, 0)
    : 0.5;
  const opportunityScore = opportunity?.score ?? 0.6;
  const riskFlags = unique([...units.flatMap((unit) => unit.riskFlags), ...portrait.risks]);
  return {
    jobId: input.jobId,
    videoPortraitId: portrait.id,
    videoPortraitVersion: portrait.version,
    creativeBriefId: brief.id,
    creativeBriefVersion: brief.version,
    sourceAssetId: units[0]!.sourceAssetId,
    portraitTimelineUnitIds: units.map((unit) => unit.id),
    sourceOpportunityId: opportunity?.id,
    startMs: Math.min(...units.map((unit) => unit.startMs)),
    endMs: Math.max(...units.map((unit) => unit.endMs)),
    role: opportunity?.role ?? units[0]!.role,
    title: units.map((unit) => unit.summary).filter(Boolean).join(" / ").slice(0, 160),
    reason: opportunity?.reason ?? units[0]!.summary,
    evidenceIds: unique([...(opportunity?.evidenceIds ?? []), ...units.flatMap((unit) => unit.evidenceIds)]),
    valueScores,
    objectiveScore: clamp(opportunityScore * 0.55 + valueScore * 0.45),
    riskFlags,
    riskScore: clamp(riskFlags.length * 0.2),
    integrityConstraints: [...portrait.integrityConstraints],
  };
}

export function generateCampaignCandidates(input: GenerateCampaignCandidatesInput) {
  const job = getVideoOpsJob(input.jobId);
  if (!job) throw new Error("VideoOps job not found");
  const portrait = getVideoPortrait(input.videoPortraitId);
  if (!portrait || portrait.status !== "confirmed") throw new Error("A confirmed portrait is required");
  if (portrait.jobId !== job.id) throw new Error("Portrait does not belong to job");
  if (portrait.sourceAssetIds.some((assetId) => !job.sourceAssetIds.includes(assetId))) {
    throw new Error("Portrait source asset is outside job");
  }
  const brief = refreshCreativeBriefStaleness(input.creativeBriefId);
  if (!brief || brief.status !== "confirmed") throw new Error("A confirmed, current brief is required");
  if (brief.jobId !== job.id || brief.videoPortraitId !== portrait.id || brief.videoPortraitVersion !== portrait.version) {
    throw new Error("Brief does not reference the requested portrait version");
  }

  const unitsById = new Map(portrait.timelineUnits.map((unit) => [unit.id, unit]));
  const candidateInputs: SaveCampaignCandidateInput[] = [];
  for (const opportunity of portrait.clipOpportunities) {
    const units = opportunity.timelineUnitIds.map((id) => unitsById.get(id)).filter((unit): unit is VideoPortraitTimelineUnit => Boolean(unit));
    if (units.length !== opportunity.timelineUnitIds.length) throw new Error("Portrait opportunity references an unknown timeline unit");
    const byAsset = new Map<string, VideoPortraitTimelineUnit[]>();
    for (const unit of units) byAsset.set(unit.sourceAssetId, [...(byAsset.get(unit.sourceAssetId) ?? []), unit]);
    for (const assetUnits of byAsset.values()) candidateInputs.push(candidateFromUnits(assetUnits, portrait, opportunity, input, brief));
  }
  if (candidateInputs.length === 0) {
    for (const unit of portrait.timelineUnits) candidateInputs.push(candidateFromUnits([unit], portrait, undefined, input, brief));
  }
  if (candidateInputs.some((candidate) => !job.sourceAssetIds.includes(candidate.sourceAssetId))) {
    throw new Error("Candidate source asset is outside job");
  }
  return replaceCampaignCandidates(brief.id, candidateInputs);
}
