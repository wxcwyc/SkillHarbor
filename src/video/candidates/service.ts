import { refreshCreativeBriefStaleness } from "../brief/service";
import { resolveContentProfile } from "../content-profiles";
import { getVideoOpsJob } from "../job-store";
import { getVideoPortrait } from "../portrait/store";
import type { VideoPortrait } from "../portrait/types";
import { generatePortraitSlices } from "../slices/service";
import { listPortraitSlices } from "../slices/store";
import type { PortraitSlice } from "../slices/types";
import { replaceCampaignCandidates } from "./store";
import type { SaveCampaignCandidateInput } from "./types";

type GenerateCampaignCandidatesInput = {
  jobId: string;
  videoPortraitId: string;
  creativeBriefId: string;
  materializedSegmentIdBySliceId?: Record<string, string>;
};

function clamp(score: number) {
  return Math.max(0, Math.min(1, score));
}

function candidateFromSlice(
  slice: PortraitSlice,
  portrait: VideoPortrait,
  input: GenerateCampaignCandidatesInput,
  brief: NonNullable<ReturnType<typeof refreshCreativeBriefStaleness>>,
): SaveCampaignCandidateInput {
  const profile = resolveContentProfile(portrait.contentIdentity.contentType);
  if (!profile) throw new Error("Slicing profile is required for campaign candidates");
  const objectiveWeights = profile.slicing.objectiveWeights[brief.objective];
  const valueScores = slice.valueScores;
  const weighted = valueScores.map((value) => {
    const objectiveWeight = objectiveWeights[value.dimension] ?? 0.65;
    const focusBoost = brief.focusPoints.includes(value.dimension) ? 0.2 : 0;
    return { score: value.score, weight: objectiveWeight + focusBoost };
  });
  const valueScore = weighted.length > 0
    ? weighted.reduce((sum, item) => sum + item.score * item.weight, 0) / weighted.reduce((sum, item) => sum + item.weight, 0)
    : 0.5;
  const suggestedUses = new Set<string>(slice.suggestedUses);
  const structuralFocusBoost = brief.focusPoints.some(
    (focusPoint) => focusPoint === slice.role || suggestedUses.has(focusPoint),
  ) ? 0.08 : 0;
  const riskFlags = slice.integrityRisk.riskFlags;
  return {
    jobId: input.jobId,
    videoPortraitId: portrait.id,
    videoPortraitVersion: portrait.version,
    creativeBriefId: brief.id,
    creativeBriefVersion: brief.version,
    portraitSliceId: slice.id,
    materializedSegmentId: input.materializedSegmentIdBySliceId?.[slice.id],
    sourceAssetId: slice.sourceAssetId,
    portraitTimelineUnitIds: slice.portraitTimelineUnitIds,
    sourceOpportunityId: slice.sourceOpportunityId,
    startMs: slice.startMs,
    endMs: slice.endMs,
    role: slice.role,
    title: slice.semanticSummary.slice(0, 160),
    reason: slice.semanticSummary,
    evidenceIds: slice.evidenceIds,
    valueScores,
    objectiveScore: clamp(slice.qualityScore * 0.55 + valueScore * 0.45 + structuralFocusBoost),
    riskFlags,
    riskScore: clamp(riskFlags.length * 0.2),
    integrityConstraints: slice.integrityRisk.constraints,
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

  let slices = listPortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });
  if (slices.length === 0) slices = generatePortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });
  if (slices.some((slice) => slice.jobId !== job.id || slice.videoPortraitId !== portrait.id || slice.videoPortraitVersion !== portrait.version)) {
    throw new Error("Portrait slice does not belong to the requested portrait version");
  }
  const candidateInputs: SaveCampaignCandidateInput[] = slices.filter((slice) => slice.enabled !== false).map((slice) => candidateFromSlice(slice, portrait, input, brief));
  if (candidateInputs.some((candidate) => !job.sourceAssetIds.includes(candidate.sourceAssetId))) {
    throw new Error("Candidate source asset is outside job");
  }
  return replaceCampaignCandidates(brief.id, candidateInputs);
}
