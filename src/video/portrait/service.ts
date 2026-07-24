import { getStoredVideoAnalysisBundle } from "../analysis-store";
import { requestProviderStructuredJson } from "../../llm/provider";
import { resolveContentProfile } from "../content-profiles";
import { getEntityProfile, getVideoAnalysisConfirmation } from "../entities/store";
import { listEvidenceRecords } from "../evidence/store";
import type { EvidenceRecord } from "../evidence/types";
import { getVideoOpsJob, updateVideoOpsJob } from "../job-store";
import type { StoredVideoAnalysisBundle } from "../types";
import type { VideoSemanticSegment, VideoUseScores } from "../analysis-types";
import { resolveVideoOpsLlmConnection } from "../llm-connection";
import { selectPortraitRepresentatives } from "./representative-selector";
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
  unitRoles?: Array<{
    unitId: string;
    role: string;
    summary?: string;
    valueDimensions?: string[];
    opportunityReason?: string;
    contentTags?: string[];
    eventTags?: string[];
    emotionTags?: string[];
    operationalTags?: string[];
    useScores?: Partial<VideoUseScores>;
    bestUse?: string;
    notGoodFor?: string[];
    editHint?: string;
  }>;
};

type PortraitServiceDependencies = {
  aggregate?: (input: unknown) => Promise<{ aggregation: PortraitAggregation; provider?: string; model?: string } | null>;
};

function configuredAggregator(): PortraitServiceDependencies["aggregate"] {
  const connection = resolveVideoOpsLlmConnection();
  if (!connection) return undefined;
  const model = connection.model;
  return async (input) => {
    const result = await requestProviderStructuredJson<PortraitAggregation>(input, {
      connection,
      systemPrompt: [
        "你是视频内容画像聚合器。只依据输入中的已验证分析、资料和时间单元输出 JSON。",
        "不得创造未出现的事实、时间、实体或风险。",
        "所有面向用户的自然语言必须使用简体中文，专有名词可以保留原文。",
        "辅助资料只能解释视频事实，不能证明画面中发生了某个事件。",
        "为每个单元判断内容、事件、情绪和运营标签，给出高光、开场、证明、收束、转化、上下文六维 0 到 1 评分。",
        "每个单元的语义和价值判断只能使用该单元 evidenceIds 引用的证据；其他资料不能证明该时段发生了什么。",
        "普通移动、跑图、菜单和无结果操作不得因为运动或转场信号而获得高分。",
        "structure 必须描述当前视频实际存在的结构，只有出现可验证结果时才能使用“结果呈现”或同义结构。",
        "整段素材用途必须是可用于运营策略的概括，不得把每个时间单元的 bestUse 逐条拼接成整段用途。",
        "同一来源中明显属于同一玩家控制角色的主体称谓必须保持一致；身份不确定时统一使用“玩家控制角色”或“画面中的角色”，不得擅自改成士兵、骑士或具体人物。",
        "仅返回 summary、structure、unitRoles；unitRoles 必须使用输入提供的 unitId，不能修改时间、来源或证据。",
        "unitRoles 可返回 role、summary、valueDimensions、opportunityReason、contentTags、eventTags、emotionTags、operationalTags、useScores、bestUse、notGoodFor、editHint。",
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

function cleanText(value: unknown, limit = 240) {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, limit) : undefined;
}

function containsChinese(value: string | undefined) {
  return Boolean(value && /[\u3400-\u9fff]/u.test(value));
}

function rounded(value: number) {
  return Number(Math.min(1, Math.max(0, value)).toFixed(3));
}

function deterministicUseScores(segment: Pick<
  VideoSemanticSegment,
  "confidence" | "eventType" | "outcome" | "recommendedUses" | "avoidReasons"
>): VideoUseScores {
  const confidence = segment.confidence ?? 0.55;
  const uses = new Set(segment.recommendedUses ?? []);
  const movementOnly = /traversal|movement|walking|walk|move|移动|行走|转向|跑图|探索/i.test(segment.eventType ?? "") &&
    !segment.outcome;
  if (movementOnly) {
    return { highlight: 0.24, hook: 0.18, proof: 0.22, payoff: 0.14, conversion: 0.16, context: 0.58 };
  }
  const penalty = segment.avoidReasons?.length ? 0.08 : 0;
  return {
    highlight: rounded(Math.max(confidence * 0.58, uses.has("hook") || uses.has("payoff") ? 0.76 : 0) - penalty),
    hook: rounded(Math.max(confidence * 0.48, uses.has("hook") ? 0.82 : 0) - penalty),
    proof: rounded(Math.max(confidence * 0.5, uses.has("proof") || Boolean(segment.outcome) ? 0.72 : 0) - penalty),
    payoff: rounded(Math.max(confidence * 0.5, uses.has("payoff") || Boolean(segment.outcome) ? 0.78 : 0) - penalty),
    conversion: rounded(confidence * 0.38),
    context: rounded(Math.max(confidence * 0.5, uses.has("context") ? 0.72 : 0)),
  };
}

function validatedUseScores(value: unknown, fallback: VideoUseScores): VideoUseScores {
  if (!value || typeof value !== "object") return fallback;
  const source = value as Record<string, unknown>;
  const keys = ["highlight", "hook", "proof", "payoff", "conversion", "context"] as const;
  if (keys.some((key) => typeof source[key] !== "number" || !Number.isFinite(source[key]))) return fallback;
  return Object.fromEntries(keys.map((key) => [key, rounded(source[key] as number)])) as VideoUseScores;
}

function unique(values: Array<string | undefined>) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function recommendedUseText(value: string) {
  const labels: Record<string, string> = {
    hook: "强开场",
    context: "背景介绍",
    proof: "内容证明",
    payoff: "结果收束",
    transition: "转场衔接",
  };
  return labels[value];
}

function fallbackUnitSummary(unit: VideoPortraitTimelineUnit) {
  if (containsChinese(unit.summary)) return unit.summary;
  const value = `${unit.eventType ?? ""} ${unit.role}`;
  if (/combat|battle|fight|kill|战斗|击杀|反杀/i.test(value)) return "画面展示战斗过程及结果反馈";
  if (/traversal|movement|walk|move|explor|移动|行走|探索/i.test(value)) return "角色在场景中移动并展示环境";
  if (/dialog|conversation|对话|交互/i.test(value)) return "角色在场景中进行对话或交互";
  return "该时段展示了可核对的视频内容，具体语义需结合画面确认";
}

function opportunityScore(unit: VideoPortraitTimelineUnit) {
  return Math.max(...Object.values(unit.useScores ?? deterministicUseScores(unit)));
}

function normalizedRole(
  proposedRole: unknown,
  unit: VideoPortraitTimelineUnit,
  proposedSummary: string | undefined,
) {
  const role = typeof proposedRole === "string" && proposedRole.trim()
    ? proposedRole.trim().slice(0, 80)
    : unit.role;
  if (!/turning_point|turning point|转折/i.test(role)) return role;
  const content = `${unit.eventType ?? ""} ${proposedSummary ?? unit.summary} ${unit.outcome ?? ""}`;
  const spatialMovement = /traversal|movement|walk|move|移动|行走|穿过|进入|来到|空间切换/i.test(content);
  const structuredResult = /quest|objective|narrative|unlock|reward|任务|剧情|解锁|奖励/i.test(unit.eventType ?? "") ||
    [...(unit.recommendedUses ?? []), unit.bestUse ?? "", ...(unit.valueDimensions ?? [])]
      .some((value) => /proof|payoff|result|证明|结果/i.test(value));
  const meaningfulChange = structuredResult ||
    /胜利|失败|完成任务|发现|揭示|反转|击杀|获得|触发|冲突结果/i.test(content);
  return spatialMovement && !meaningfulChange ? "transition" : role;
}

function movementDominant(units: VideoPortraitTimelineUnit[]) {
  if (units.length === 0) return false;
  const movementUnits = units.filter((unit) =>
    /traversal|movement|walking|walk|move|explor|移动|行走|探索|推进/i.test(`${unit.eventType ?? ""} ${unit.role}`)
  );
  return movementUnits.length / units.length >= 0.6;
}

function wholeVideoSuitableUses(contentType: string, units: VideoPortraitTimelineUnit[], fallback: string[]) {
  if (!movementDominant(units)) return fallback.slice(0, 4);
  return contentType === "game"
    ? ["游戏世界观与环境展示", "探索氛围混剪", "场景路线展示"]
    : ["环境与空间展示", "探索氛围混剪", "场景路线展示"];
}

function movementStructure(units: VideoPortraitTimelineUnit[]) {
  const structure = ["环境建立", "路线推进"];
  if (units.some((unit) => /transition|turning|转场|转折|转换/i.test(`${unit.eventType ?? ""} ${unit.role}`))) {
    structure.push("空间转换");
  }
  const closingUnits = units.filter((unit) => /payoff|closing|收束|结尾/i.test(unit.role));
  if (closingUnits.length > 0) {
    const sightseeing = closingUnits.some((unit) => /眺望|俯视|观景|远景|风景|海景|环境展示/.test(unit.summary));
    structure.push(sightseeing ? "观景收束" : "探索收束");
  }
  return structure;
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

function videoEvidenceIds(bundle: StoredVideoAnalysisBundle) {
  const ids = new Set(bundle.transcriptSegments.map((segment) => segment.id));
  bundle.signals.forEach((signal, index) => {
    const hasFrameText = signal.kind === "frameOcr" && Boolean(signal.text?.trim());
    const hasVisualObservation = signal.kind === "metadata" && signal.evidence?.source === "visual_model" && Boolean(signal.text?.trim());
    if (hasFrameText || hasVisualObservation) ids.add(`signal_${signal.kind}_${index + 1}`);
  });
  bundle.localEventObservations?.forEach((observation) => {
    observation.evidenceIds.forEach((id) => ids.add(id));
    observation.frameReferences.forEach((frame) => frame.evidenceIds.forEach((id) => ids.add(id)));
  });
  return ids;
}

function semanticCoverage(units: VideoPortraitTimelineUnit[], bundles: StoredVideoAnalysisBundle[]) {
  const coveredMs = bundles.reduce((total, bundle) => {
    const ranges = units
      .filter((unit) => unit.sourceAssetId === bundle.assetId)
      .map((unit) => ({ startMs: unit.startMs, endMs: unit.endMs }))
      .sort((left, right) => left.startMs - right.startMs);
    let covered = 0;
    let current: { startMs: number; endMs: number } | null = null;
    for (const range of ranges) {
      if (!current || range.startMs > current.endMs) {
        if (current) covered += current.endMs - current.startMs;
        current = { ...range };
      } else {
        current.endMs = Math.max(current.endMs, range.endMs);
      }
    }
    if (current) covered += current.endMs - current.startMs;
    return total + covered;
  }, 0);
  const totalMs = bundles.reduce((total, bundle) => total + Math.max(0, bundle.metadata.durationMs ?? 0), 0);
  return totalMs > 0 ? Math.min(1, coveredMs / totalMs) : 0;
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
  const rawTimelineUnits: VideoPortraitTimelineUnit[] = storedBundles.flatMap((bundle) => {
    const allowedVideoEvidence = videoEvidenceIds(bundle);
    const incompleteLocalEventIds = new Set((bundle.localEventObservations ?? [])
      .filter((event) => !event.subject.trim() || !event.action.trim() || !event.result.trim())
      .map((event) => event.id));
    return bundle.semanticSegments.flatMap((segment, index) => {
      if (incompleteLocalEventIds.has(segment.id)) return [];
      if (typeof segment.confidence === "number" && segment.confidence < 0.7) return [];
      const segmentEvidenceIds = segment.evidenceIds.filter((id) => allowedVideoEvidence.has(id));
      if (segmentEvidenceIds.length === 0) return [];
      const unitEvidence = evidenceForUnit(evidence, bundle, segment.startMs, segment.endMs);
      return [{
        id: `portrait_unit_${bundle.id}_${index + 1}`,
        sourceAssetId: bundle.assetId,
        analysisBundleId: bundle.id,
        semanticSegmentIds: [segment.id],
        startMs: segment.startMs,
        endMs: segment.endMs,
        role: segment.recommendedUses?.[0] || segment.label || segment.eventType || "content",
        summary: segment.summary,
        evidenceIds: [...new Set([...segmentEvidenceIds, ...unitEvidence.map((record) => record.id)])],
        eventType: segment.eventType,
        entities: segment.entities,
        outcome: segment.outcome,
        valueDimensions: segment.valueDimensions ?? [],
        recommendedUses: segment.recommendedUses,
        avoidReasons: segment.avoidReasons,
        contentTags: segment.contentTags ?? [],
        eventTags: segment.eventTags ?? [],
        emotionTags: segment.emotionTags ?? [],
        operationalTags: segment.operationalTags ?? [],
        useScores: segment.useScores ?? deterministicUseScores(segment),
        bestUse: segment.bestUse,
        notGoodFor: segment.notGoodFor ?? [],
        editHint: segment.editHint,
        confidence: segment.confidence,
        riskFlags: bundle.riskSignals,
      }];
    });
  });
  const timelineUnits = [...rawTimelineUnits].sort((left, right) => left.startMs - right.startMs);
  const risks = [...new Set(storedBundles.flatMap((bundle) => bundle.riskSignals))];
  const aggregate = timelineUnits.length > 0 ? dependencies.aggregate ?? configuredAggregator() : undefined;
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
      globalUnderstanding: bundle.globalUnderstanding,
    })),
    timelineUnits: timelineUnits.map((unit) => ({
      id: unit.id,
      startMs: unit.startMs,
      endMs: unit.endMs,
      evidenceIds: unit.evidenceIds,
      summary: unit.summary,
      role: unit.role,
      eventType: unit.eventType,
      outcome: unit.outcome,
      valueDimensions: unit.valueDimensions,
      recommendedUses: unit.recommendedUses,
      avoidReasons: unit.avoidReasons,
      contentTags: unit.contentTags,
      eventTags: unit.eventTags,
      emotionTags: unit.emotionTags,
      operationalTags: unit.operationalTags,
      useScores: unit.useScores,
    })),
    trustedEvidence: evidence.map((record) => ({ id: record.id, factKind: record.factKind, trustLevel: record.trustLevel, text: record.text.slice(0, 1_000) })),
    portraitProfile: contentProfile.portrait,
  }).catch(() => null) : null;
  const aggregation = aggregationResult?.aggregation;
  const unitAggregation = new Map((aggregation?.unitRoles ?? [])
    .filter((item) => typeof item?.unitId === "string")
    .map((item) => [item.unitId, item]));
  const enrichedUnits = timelineUnits.map((unit) => {
    const item = unitAggregation.get(unit.id);
    const suggestedDimensions = cleanStrings(item?.valueDimensions).filter((dimension) => unit.valueDimensions.includes(dimension));
    const proposedSummary = containsChinese(cleanText(item?.summary, 500)) ? cleanText(item?.summary, 500)! : fallbackUnitSummary(unit);
    return {
      ...unit,
      role: normalizedRole(item?.role, unit, proposedSummary),
      summary: proposedSummary,
      valueDimensions: suggestedDimensions.length > 0 ? suggestedDimensions : unit.valueDimensions,
      contentTags: cleanStrings(item?.contentTags, 8).length ? cleanStrings(item?.contentTags, 8) : unit.contentTags,
      eventTags: cleanStrings(item?.eventTags, 8).length ? cleanStrings(item?.eventTags, 8) : unit.eventTags,
      emotionTags: cleanStrings(item?.emotionTags, 8).length ? cleanStrings(item?.emotionTags, 8) : unit.emotionTags,
      operationalTags: cleanStrings(item?.operationalTags, 8).length ? cleanStrings(item?.operationalTags, 8) : unit.operationalTags,
      useScores: validatedUseScores(item?.useScores, unit.useScores ?? deterministicUseScores(unit)),
      bestUse: containsChinese(cleanText(item?.bestUse)) ? cleanText(item?.bestUse) : unit.bestUse,
      notGoodFor: cleanStrings(item?.notGoodFor, 8).length ? cleanStrings(item?.notGoodFor, 8) : unit.notGoodFor,
      editHint: containsChinese(cleanText(item?.editHint)) ? cleanText(item?.editHint) : unit.editHint,
    };
  });
  const summaryParts = enrichedUnits.map((unit) => unit.summary).filter(Boolean);
  const globalSummary = storedBundles.map((bundle) => bundle.globalUnderstanding?.theme).find(containsChinese);
  const deterministicSummary = globalSummary ||
    summaryParts.join("；").slice(0, 1_500) ||
    "当前分析没有足够内容摘要。";
  const degradedReasons = [...new Set([
    ...storedBundles.flatMap((bundle) => bundle.degradedReasons),
    ...(!aggregationResult ? ["llm_unavailable_deterministic_portrait"] : []),
    ...(timelineUnits.length === 0 ? ["no_timed_semantic_units"] : []),
  ])];
  const qualityScores = storedBundles.map((bundle) => bundle.quality.score);
  const timedEvidenceCoverage = timelineUnits.length === 0 ? 0 : timelineUnits.filter((unit) => unit.evidenceIds.length > 0).length / timelineUnits.length;
  const completeness = semanticCoverage(enrichedUnits, storedBundles);
  const portraitEvidenceIds = [...new Set([
    ...evidence.map((record) => record.id),
    ...enrichedUnits.flatMap((unit) => unit.evidenceIds),
  ])];
  const valueMap = [...new Set(enrichedUnits.flatMap((unit) => unit.valueDimensions))].map((dimension) => {
    const matching = enrichedUnits.filter((unit) => unit.valueDimensions.includes(dimension));
    const scores = matching.map((unit) => unit.confidence ?? 0.5);
    return {
      dimension,
      score: scores.reduce((total, score) => total + score, 0) / scores.length,
      evidenceIds: [...new Set(matching.flatMap((unit) => unit.evidenceIds))],
    };
  });
  const suitableUseCandidates = unique([
    ...storedBundles.flatMap((bundle) => bundle.globalUnderstanding?.valueOpportunities ?? []),
    ...enrichedUnits.flatMap((unit) => unit.operationalTags ?? []),
    ...enrichedUnits.flatMap((unit) => (unit.recommendedUses ?? []).map(recommendedUseText)),
  ]).filter(containsChinese).slice(0, 4);
  const suitableUses = wholeVideoSuitableUses(primaryClassification.contentType, enrichedUnits, suitableUseCandidates);
  const unsuitableUses = unique([
    ...enrichedUnits.flatMap((unit) => unit.notGoodFor ?? []),
    ...enrichedUnits.flatMap((unit) => unit.avoidReasons ?? []),
  ]).filter(containsChinese).slice(0, 4);
  const portraitStructure = movementDominant(enrichedUnits)
    ? movementStructure(enrichedUnits)
    : cleanStrings(aggregation?.structure).filter(containsChinese).length > 0
      ? cleanStrings(aggregation?.structure).filter(containsChinese).slice(0, 5)
      : storedBundles.flatMap((bundle) => bundle.globalUnderstanding?.contentStructure ?? []).filter(containsChinese).slice(0, 5).length > 0
        ? storedBundles.flatMap((bundle) => bundle.globalUnderstanding?.contentStructure ?? []).filter(containsChinese).slice(0, 5)
        : ["内容建立", "关键过程", "内容收束"];
  const integrityConstraints = movementDominant(enrichedUnits)
    ? ["保留进入新区域前后的空间关系", "避免将普通探索描述成任务完成或剧情结果"]
    : contentProfile.portrait.integrityConstraints;
  const totalDurationMs = storedBundles.reduce((total, bundle) => total + Math.max(0, bundle.metadata.durationMs ?? 0), 0);
  const selection = selectPortraitRepresentatives(enrichedUnits, totalDurationMs);
  const portraitInput: CreateVideoPortraitInput = {
    jobId: job.id,
    sourceAssetIds,
    analysisBundleIds: analysisIds,
    evidenceIds: portraitEvidenceIds,
    entityProfileIds: entityProfiles.map((profile) => profile.id),
    status: enrichedUnits.length > 0 ? "needs_confirmation" : "needs_review",
    contentIdentity: {
      contentType: primaryClassification.contentType,
      entityName: entityProfiles.map((profile) => profile.canonicalName).join(" + "),
      entityType: entityProfiles[0]!.type,
      confidence: Math.min(...entityProfiles.map((profile) => profile.confidence)),
    },
    summary: containsChinese(cleanText(aggregation?.summary, 1_500)) ? cleanText(aggregation?.summary, 1_500)! : deterministicSummary,
    structure: portraitStructure,
    operationalAssessment: {
      suitableUses,
      unsuitableUses,
    },
    selection,
    guidance: {
      recommendedRecognition: contentProfile.portrait.recommendedRecognition,
      disabledRecognition: contentProfile.portrait.disabledRecognition,
      uiSignals: contentProfile.portrait.uiSignals,
      misclassificationBoundaries: contentProfile.portrait.misclassificationBoundaries,
    },
    timelineUnits: enrichedUnits,
    valueMap,
    clipOpportunities: enrichedUnits.map((unit, index) => ({
      id: `portrait_opportunity_${index + 1}`,
      timelineUnitIds: [unit.id],
      role: unit.role,
      reason: containsChinese(cleanText(unitAggregation.get(unit.id)?.opportunityReason))
        ? cleanText(unitAggregation.get(unit.id)?.opportunityReason)!
        : unit.bestUse ?? unit.summary,
      evidenceIds: unit.evidenceIds,
      score: opportunityScore(unit),
    })),
    integrityConstraints,
    risks,
    riskBoundaries: risks.map((risk, index) => ({ code: `analysis_risk_${index + 1}`, summary: risk, evidenceIds: evidence.map((record) => record.id) })),
    quality: {
      score: qualityScores.length > 0 ? qualityScores.reduce((sum, score) => sum + score, 0) / qualityScores.length : 0,
      completeness,
      timedEvidenceCoverage,
    },
    degradedReasons,
    missingContext: timelineUnits.length > 0 ? [] : ["缺少有字幕、OCR 或视觉证据支撑的内容事件"],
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
