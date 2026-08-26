import { getCreativeBrief } from "../brief/store";
import { getCampaignPlan } from "../campaign/store";
import {
  configuredCampaignNarrator,
} from "../campaign/planner";
import {
  CAMPAIGN_NARRATION_PROMPT_VERSION,
  generateCampaignNarration,
  type CampaignNarrationWriter,
} from "../campaign/narration";
import { listCampaignCandidates } from "../candidates/store";
import type { CampaignCandidate } from "../candidates/types";
import { getVideoPortrait } from "../portrait/store";
import { generateOutputPlanPublication } from "./publication";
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
  voiceOverride?: NonNullable<ReturnType<typeof getOutputPlan>>["timeline"]["audio"]["voice"],
) {
  const { outputPlan, portrait, brief, candidates } = currentCandidates(outputPlanId);
  if (outputPlan.revision !== expectedRevision) {
    throw new Error(`Output plan revision conflict: expected ${expectedRevision}, current ${outputPlan.revision}`);
  }
  if (voiceOverride?.language && voiceOverride.language !== outputPlan.activeLanguage) {
    throw new Error("Switch the output language before rewriting narration");
  }
  const language = outputPlan.activeLanguage;
  const voiceoverMode = outputPlan.timeline.audio.voiceoverMode
    ?? (outputPlan.timeline.narration.length ? "replacement" : "original");

  if (voiceoverMode === "original") {
    const updated = updateOutputPlan(outputPlan.id, expectedRevision, {
      timeline: { ...outputPlan.timeline, subtitles: [], narration: [] },
    });
    if (!updated) throw new Error("Output plan not found");
    return {
      outputPlan: updated,
      mode: "deterministic" as const,
      validationErrors: [],
    };
  }

  const result = await generateCampaignNarration({
    candidates,
    portrait,
    brief,
    angle: outputPlan.angle,
    targetPlatform: outputPlan.targetPlatform,
    outputLanguage: language,
  }, writer);
  const narrationGeneration = {
    status: result.mode === "failed"
      ? "failed" as const
      : result.mode === "deterministic"
        ? "degraded" as const
        : "succeeded" as const,
    mode: result.mode === "deterministic" ? "deterministic" as const : "llm" as const,
    promptVersion: CAMPAIGN_NARRATION_PROMPT_VERSION,
    attemptCount: result.attemptCount,
    validationErrors: result.validationErrors,
  };

  if (result.mode === "failed") {
    const preserved = updateOutputPlan(outputPlan.id, expectedRevision, { narrationGeneration });
    if (!preserved) throw new Error("Output plan not found");
    return {
      outputPlan: preserved,
      mode: result.mode,
      degradedReason: result.degradedReason,
      validationErrors: result.validationErrors,
    };
  }

  const narrationDraft = voiceoverMode === "commentary"
    ? result.narration.slice(0, 1)
    : result.narration;
  const narrationCandidates = voiceoverMode === "commentary"
    ? candidates.slice(0, 1)
    : candidates;
  let cursorMs = 0;
  const languageKey = language.replace("-", "_");
  const subtitles = narrationDraft.map((item, index) => {
    const candidate = narrationCandidates[index]!;
    const durationMs = candidate.endMs - candidate.startMs;
    const startMs = cursorMs;
    const endMs = startMs + durationMs;
    cursorMs = endMs;
    return {
      id: `subtitle_${candidate.id}_${languageKey}`,
      clipId: candidate.id,
      startMs,
      endMs,
      text: item.text,
      stylePreset: outputPlan.timeline.subtitleStyle?.preset ?? "clean" as const,
    };
  });
  const totalDurationMs = candidates.reduce(
    (sum, candidate) => sum + candidate.endMs - candidate.startMs,
    0,
  );
  const narrationEndMs = voiceoverMode === "commentary"
    ? Math.round(totalDurationMs * 0.65)
    : cursorMs;
  const fullNarration = voiceoverMode === "commentary"
    ? narrationDraft[0]?.text.trim() ?? ""
    : result.fullNarration;
  const narration = [{
    id: `narration_full_${outputPlan.id}_${languageKey}`,
    startMs: 0,
    endMs: narrationEndMs,
    text: fullNarration,
    evidenceIds: [...new Set(narrationCandidates.flatMap((candidate) => candidate.evidenceIds))],
    voiceover: { status: "queued" as const },
  }];

  const updated = updateOutputPlan(outputPlan.id, expectedRevision, {
    narrationGeneration,
    timeline: {
      ...outputPlan.timeline,
      audio: voiceOverride
        ? { ...outputPlan.timeline.audio, voice: { ...voiceOverride, language } }
        : outputPlan.timeline.audio,
      subtitles,
      narration,
    },
  });
  if (!updated) throw new Error("Output plan not found");
  const publication = await generateOutputPlanPublication(updated.id, updated.revision);
  return {
    outputPlan: publication.outputPlan,
    mode: result.mode,
    degradedReason: result.degradedReason,
    validationErrors: result.validationErrors,
    publicationStatus: publication.status,
  };
}
