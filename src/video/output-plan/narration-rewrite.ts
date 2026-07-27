import { getCreativeBrief } from "../brief/store";
import { getCampaignPlan } from "../campaign/store";
import {
  configuredCampaignNarrator,
} from "../campaign/planner";
import {
  generateCampaignNarration,
  type CampaignNarrationWriter,
} from "../campaign/narration";
import { listCampaignCandidates } from "../candidates/store";
import type { CampaignCandidate } from "../candidates/types";
import { getVideoPortrait } from "../portrait/store";
import { getOutputPlan, updateOutputPlan } from "./store";

function currentCandidates(outputPlanId: string) {
  const outputPlan = getOutputPlan(outputPlanId);
  if (!outputPlan) throw new Error("Output plan not found");
  const campaign = getCampaignPlan(outputPlan.campaignId);
  if (!campaign) throw new Error("Campaign plan not found");
  const portrait = getVideoPortrait(campaign.videoPortraitId);
  if (!portrait || portrait.status !== "confirmed") throw new Error("A confirmed portrait is required");
  const brief = getCreativeBrief(campaign.creativeBriefId);
  if (!brief || brief.status !== "confirmed") throw new Error("A confirmed creative brief is required");

  const stored = new Map(
    listCampaignCandidates({ creativeBriefId: brief.id }).map((candidate) => [candidate.id, candidate]),
  );
  const candidates = outputPlan.timeline.clips
    .filter((clip) => clip.enabled)
    .map((clip, index): CampaignCandidate => {
      const source = stored.get(clip.candidateId);
      return {
        id: clip.id,
        jobId: outputPlan.jobId,
        videoPortraitId: clip.videoPortraitId || portrait.id,
        videoPortraitVersion: source?.videoPortraitVersion ?? portrait.version,
        creativeBriefId: brief.id,
        creativeBriefVersion: brief.version,
        portraitSliceId: source?.portraitSliceId ?? clip.portraitTimelineUnitIds[0] ?? `output_clip_${index + 1}`,
        sourceAssetId: clip.sourceAssetId,
        portraitTimelineUnitIds: [...clip.portraitTimelineUnitIds],
        sourceOpportunityId: source?.sourceOpportunityId,
        startMs: clip.startMs,
        endMs: clip.endMs,
        role: clip.role,
        title: clip.title,
        reason: clip.reason,
        evidenceIds: [...clip.evidenceIds],
        valueScores: source?.valueScores ?? [],
        objectiveScore: source?.objectiveScore ?? 0,
        riskFlags: [...clip.riskFlags],
        riskScore: source?.riskScore ?? 0,
        integrityConstraints: source?.integrityConstraints ?? portrait.integrityConstraints,
        status: "active",
        createdAt: source?.createdAt ?? outputPlan.createdAt,
      };
    });

  if (!candidates.length) throw new Error("Output plan has no enabled clips");
  if (candidates.some((candidate) => !candidate.evidenceIds.length)) {
    throw new Error("Every enabled clip requires video evidence before narration can be rewritten");
  }
  return { outputPlan, portrait, brief, candidates };
}

export async function rewriteOutputPlanNarration(
  outputPlanId: string,
  expectedRevision: number,
  writer: CampaignNarrationWriter | undefined = configuredCampaignNarrator(),
) {
  const { outputPlan, portrait, brief, candidates } = currentCandidates(outputPlanId);
  if (outputPlan.revision !== expectedRevision) {
    throw new Error(`Output plan revision conflict: expected ${expectedRevision}, current ${outputPlan.revision}`);
  }

  const result = await generateCampaignNarration({
    candidates,
    portrait,
    brief,
    angle: outputPlan.angle,
    targetPlatform: outputPlan.targetPlatform,
  }, writer);

  let cursorMs = 0;
  const narration = result.narration.map((item, index) => {
    const candidate = candidates[index]!;
    const durationMs = candidate.endMs - candidate.startMs;
    const startMs = cursorMs;
    const endMs = startMs + durationMs;
    cursorMs = endMs;
    return {
      id: `narration_${candidate.id}`,
      clipId: candidate.id,
      startMs,
      endMs,
      text: item.text,
      evidenceIds: [...candidate.evidenceIds],
      voiceover: { status: "queued" as const },
    };
  });

  const updated = updateOutputPlan(outputPlan.id, expectedRevision, {
    timeline: {
      ...outputPlan.timeline,
      narration,
    },
  });
  if (!updated) throw new Error("Output plan not found");
  return { outputPlan: updated, mode: result.mode, degradedReason: result.degradedReason };
}
