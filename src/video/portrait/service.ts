import { getStoredVideoAnalysisBundle } from "../analysis-store";
import { resolveApiKeyConnection } from "../../llm/auth/api-key";
import { requestProviderStructuredJson } from "../../llm/provider";
import { resolveContentProfile } from "../content-profiles";
import { getEntityProfile, getVideoAnalysisConfirmation } from "../entities/store";
import { listEvidenceRecords } from "../evidence/store";
import type { EvidenceRecord } from "../evidence/types";
import { getVideoOpsJob, updateVideoOpsJob } from "../job-store";
import type { StoredVideoAnalysisBundle } from "../types";
import { createVideoPortrait } from "./store";
import type { CreateVideoPortraitInput, VideoPortraitTimelineUnit } from "./types";

export class VideoPortraitServiceError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = "VideoPortraitServiceError";
  }
}

type PortraitAggregation = {
  summary?: string;
  structure?: string[];
  unitRoles?: Array<{ unitId: string; role: string; valueDimensions?: string[]; opportunityReason?: string }>;
};

type PortraitServiceDependencies = {
  aggregate?: (input: unknown) => Promise<{ aggregation: PortraitAggregation; provider?: string; model?: string } | null>;
};

function configuredAggregator(): PortraitServiceDependencies["aggregate"] {
  const apiKey = (process.env.OPENAI_API_KEY ?? process.env.SKILLHARBOR_LLM_API_KEY)?.trim();
  if (!apiKey) return undefined;
  const model = process.env.SKILLHARBOR_LLM_MODEL ?? "gpt-5.4";
  const connection = resolveApiKeyConnection({
    apiKey,
    baseUrl: process.env.SKILLHARBOR_OPENAI_BASE_URL ?? process.env.SKILLHARBOR_LLM_BASE_URL,
  }, { enabled: true, model });
  return async (input) => {
    const result = await requestProviderStructuredJson<PortraitAggregation>(input, {
      connection,
      systemPrompt: [
        "你是视频内容画像聚合器。只依据输入中的已验证分析、资料和时间单元输出 JSON。",
        "不得创造未出现的事实、时间、实体或风险。",
        "仅返回 summary、structure、unitRoles；unitRoles 必须使用输入提供的 unitId。",
      ].join("\n"),
      usageSource: "llm.video_portrait",
    });
    if (!result.ok || !result.data) return null;
    return { aggregation: result.data, provider: "openai", model: result.model ?? model };
  };
}

function cleanStrings(value: unknown, limit = 12) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim().slice(0, 160)).slice(0, limit)
    : [];
}

function overlaps(startMs: number, endMs: number, evidence: EvidenceRecord) {
  return evidence.startMs !== undefined && evidence.endMs !== undefined && evidence.startMs < endMs && evidence.endMs > startMs;
}

function validTaskEvidence(records: EvidenceRecord[], jobId: string, sourceAssetIds: string[], analysisIds: string[]) {
  return records.filter((record) =>
    record.isActive &&
    record.adoptionState !== "rejected" &&
    (!record.jobId || record.jobId === jobId) &&
    (!record.assetId || sourceAssetIds.includes(record.assetId)) &&
    (!record.analysisBundleId || analysisIds.includes(record.analysisBundleId)) &&
    Boolean(record.jobId || record.assetId || record.analysisBundleId)
  );
}

function evidenceForUnit(evidence: EvidenceRecord[], bundle: StoredVideoAnalysisBundle, startMs: number, endMs: number) {
  return evidence.filter((record) =>
    (!record.assetId || record.assetId === bundle.assetId) &&
    (!record.analysisBundleId || record.analysisBundleId === bundle.id) &&
    overlaps(startMs, endMs, record)
  );
}

export async function generateVideoPortrait(
  input: { jobId: string; analysisBundleIds?: string[] },
  dependencies: PortraitServiceDependencies = {},
) {
  const job = getVideoOpsJob(input.jobId);
  if (!job) throw new VideoPortraitServiceError(404, "job_not_found", "VideoOps job not found");
  const analysisIds = input.analysisBundleIds ?? job.analysisBundleIds;
  if (analysisIds.length === 0 || analysisIds.some((id) => !job.analysisBundleIds.includes(id))) {
    throw new VideoPortraitServiceError(422, "analysis_outside_job", "Analysis does not belong to job");
  }
  const bundles = analysisIds.map((id) => getStoredVideoAnalysisBundle(id));
  if (bundles.some((bundle) => !bundle)) {
    throw new VideoPortraitServiceError(404, "analysis_not_found", "Stored analysis not found");
  }
  const storedBundles = bundles as StoredVideoAnalysisBundle[];
  if (storedBundles.some((bundle) => !job.sourceAssetIds.includes(bundle.assetId))) {
    throw new VideoPortraitServiceError(422, "analysis_asset_outside_job", "Analysis asset does not belong to job");
  }

  const confirmations = storedBundles.map((bundle) => getVideoAnalysisConfirmation(bundle.id));
  if (confirmations.some((confirmation) => !confirmation)) {
    throw new VideoPortraitServiceError(409, "analysis_confirmation_required", "Every analysis must be confirmed before portrait generation");
  }
  const confirmed = confirmations.map((confirmation) => confirmation!);
  const profiles = confirmed.map((confirmation) => getEntityProfile(confirmation.entityProfileId));
  if (profiles.some((profile) => !profile || profile.status !== "confirmed")) {
    throw new VideoPortraitServiceError(409, "entity_confirmation_required", "Confirmed entity profile is required");
  }
  const entityProfiles = profiles.map((profile) => profile!);
  const sourceAssetIds = [...new Set(storedBundles.map((bundle) => bundle.assetId))];
  const evidence = validTaskEvidence(listEvidenceRecords(), job.id, sourceAssetIds, analysisIds);
  const primaryClassification = confirmed[0]!.classification;
  const contentProfile = resolveContentProfile(primaryClassification.contentType);
  if (!contentProfile) {
    throw new VideoPortraitServiceError(422, "content_profile_missing", "Confirmed content type has no portrait profile");
  }

  updateVideoOpsJob(job.id, { status: "portraiting" });
  const timelineUnits: VideoPortraitTimelineUnit[] = storedBundles.flatMap((bundle) =>
    bundle.semanticSegments.map((segment, index) => {
      const unitEvidence = evidenceForUnit(evidence, bundle, segment.startMs, segment.endMs);
      return {
        id: `portrait_unit_${bundle.id}_${index + 1}`,
        sourceAssetId: bundle.assetId,
        analysisBundleId: bundle.id,
        semanticSegmentIds: [segment.id],
        startMs: segment.startMs,
        endMs: segment.endMs,
        role: segment.label || contentProfile.portrait.timelineUnitRoles[index % contentProfile.portrait.timelineUnitRoles.length]!,
        summary: segment.summary,
        evidenceIds: unitEvidence.map((record) => record.id),
        valueDimensions: contentProfile.portrait.valueDimensions,
        riskFlags: bundle.riskSignals,
      };
    })
  );
  const signalScores = storedBundles.flatMap((bundle) => bundle.signals.map((signal) => signal.score));
  const baseScore = signalScores.length > 0 ? Math.max(...signalScores) : 0.5;
  const summaryParts = timelineUnits.map((unit) => unit.summary).filter(Boolean);
  const deterministicSummary = summaryParts.join("；").slice(0, 1_500) ||
    storedBundles.map((bundle) => bundle.visualSummary || bundle.transcriptText || bundle.metadata.title).filter(Boolean).join("；").slice(0, 1_500) ||
    "当前分析没有足够内容摘要。";
  const risks = [...new Set(storedBundles.flatMap((bundle) => bundle.riskSignals))];
  const aggregate = dependencies.aggregate ?? configuredAggregator();
  const aggregationResult = aggregate ? await aggregate({
    contentIdentity: {
      contentType: primaryClassification.contentType,
      entityNames: entityProfiles.map((profile) => profile.canonicalName),
    },
    analyses: storedBundles.map((bundle) => ({
      id: bundle.id,
      title: bundle.metadata.title,
      visualSummary: bundle.visualSummary,
      transcriptExcerpt: bundle.transcriptText?.slice(0, 4_000),
      riskSignals: bundle.riskSignals,
    })),
    timelineUnits: timelineUnits.map((unit) => ({ id: unit.id, startMs: unit.startMs, endMs: unit.endMs, summary: unit.summary, role: unit.role })),
    trustedEvidence: evidence.map((record) => ({ id: record.id, factKind: record.factKind, trustLevel: record.trustLevel, text: record.text.slice(0, 1_000) })),
    portraitProfile: contentProfile.portrait,
  }).catch(() => null) : null;
  const aggregation = aggregationResult?.aggregation;
  const unitAggregation = new Map((aggregation?.unitRoles ?? [])
    .filter((item) => typeof item?.unitId === "string")
    .map((item) => [item.unitId, item]));
  const enrichedUnits = timelineUnits.map((unit) => {
    const item = unitAggregation.get(unit.id);
    return {
      ...unit,
      role: typeof item?.role === "string" && item.role.trim() ? item.role.trim().slice(0, 80) : unit.role,
      valueDimensions: cleanStrings(item?.valueDimensions).length > 0 ? cleanStrings(item?.valueDimensions) : unit.valueDimensions,
    };
  });
  const degradedReasons = [...new Set([
    ...storedBundles.flatMap((bundle) => bundle.degradedReasons),
    ...(!aggregationResult ? ["llm_unavailable_deterministic_portrait"] : []),
    ...(timelineUnits.length === 0 ? ["no_timed_semantic_units"] : []),
  ])];
  const qualityScores = storedBundles.map((bundle) => bundle.quality.score);
  const timedEvidenceCoverage = timelineUnits.length === 0 ? 0 : timelineUnits.filter((unit) => unit.semanticSegmentIds.length > 0).length / timelineUnits.length;
  const portraitInput: CreateVideoPortraitInput = {
    jobId: job.id,
    sourceAssetIds,
    analysisBundleIds: analysisIds,
    evidenceIds: evidence.map((record) => record.id),
    entityProfileIds: entityProfiles.map((profile) => profile.id),
    status: "needs_confirmation",
    contentIdentity: {
      contentType: primaryClassification.contentType,
      entityName: entityProfiles.map((profile) => profile.canonicalName).join(" + "),
      entityType: entityProfiles[0]!.type,
      confidence: Math.min(...entityProfiles.map((profile) => profile.confidence)),
    },
    summary: typeof aggregation?.summary === "string" && aggregation.summary.trim() ? aggregation.summary.trim().slice(0, 1_500) : deterministicSummary,
    structure: cleanStrings(aggregation?.structure).length > 0 ? cleanStrings(aggregation?.structure) : contentProfile.portrait.structureHints,
    timelineUnits: enrichedUnits,
    valueMap: contentProfile.portrait.valueDimensions.map((dimension) => ({ dimension, score: baseScore, evidenceIds: evidence.map((record) => record.id) })),
    clipOpportunities: enrichedUnits.map((unit, index) => ({
      id: `portrait_opportunity_${index + 1}`,
      timelineUnitIds: [unit.id],
      role: unit.role,
      reason: typeof unitAggregation.get(unit.id)?.opportunityReason === "string"
        ? unitAggregation.get(unit.id)!.opportunityReason!.trim().slice(0, 240)
        : unit.summary,
      evidenceIds: unit.evidenceIds,
      score: baseScore,
    })),
    integrityConstraints: contentProfile.portrait.integrityConstraints,
    risks,
    riskBoundaries: risks.map((risk, index) => ({ code: `analysis_risk_${index + 1}`, summary: risk, evidenceIds: evidence.map((record) => record.id) })),
    quality: {
      score: qualityScores.reduce((sum, score) => sum + score, 0) / qualityScores.length,
      completeness: timelineUnits.length > 0 ? 1 : 0.35,
      timedEvidenceCoverage,
    },
    degradedReasons,
    missingContext: timelineUnits.length > 0 ? [] : ["缺少可定位的字幕、音频或画面语义段"],
    generation: aggregationResult
      ? { mode: "llm", provider: aggregationResult.provider, model: aggregationResult.model }
      : { mode: "deterministic" },
    dependencySnapshot: {
      analyses: storedBundles.map((bundle) => ({ id: bundle.id, version: bundle.version })),
      evidence: evidence.map((record) => ({
        id: record.id,
        updatedAt: record.updatedAt,
        isActive: record.isActive,
        adoptionState: record.adoptionState,
      })),
      entities: entityProfiles.map((profile) => ({ id: profile.id, updatedAt: profile.updatedAt })),
      confirmations: confirmed.map((confirmation) => ({ analysisId: confirmation.analysisId, updatedAt: confirmation.updatedAt })),
    },
  };
  return createVideoPortrait(portraitInput);
}
