import { createHash } from "node:crypto";

import { analyzeVideoAsset } from "../analyze";
import {
  listStoredVideoAnalysisBundles,
  saveVideoAnalysisBundle,
  saveVideoAnalysisCheckpoint,
} from "../analysis-store";
import type {
  VideoAnalysisPartition,
  VideoAnalysisStageMetrics,
  VideoEventCandidate,
  VideoGlobalUnderstanding,
  VideoLocalEventObservation,
  VideoTranscriptQuality,
  VideoTranscriptSegment,
} from "../analysis-types";
import type { HighlightSignal } from "../../youtube/highlights/signals/types";
import { getVideoAsset } from "../asset-store";
import { classifyVideoContent } from "../classifier";
import { resolveContentProfile } from "../content-profiles";
import { createEvidenceRecord, listEvidenceRecords } from "../evidence/store";
import type { EvidenceRecord } from "../evidence/types";
import {
  attachVideoOpsJobRecords,
  createVideoOpsJob,
  findLatestVideoOpsJobForAsset,
  getVideoOpsJob,
  updateVideoOpsJob,
} from "../job-store";
import type { StoredVideoAnalysisBundle, VideoAnalysisBundle, VideoOpsJob } from "../types";
import { researchEntity as runEntityResearch } from "../research/service";
import type { ResearchDocument, ResearchSubject } from "../research/registry";
import {
  ANALYSIS_PIPELINE_VERSION,
  buildAnalysisCandidateWindows,
  evaluateAnalysisEvidence,
  resolveAnalysisPolicy,
  transcriptGapRanges,
  type AnalysisDepth,
  type AnalysisPolicy,
  type AnalysisTimeRange,
} from "./policy";
import { createConfiguredGapAsrService } from "./asr";
import { acquireVideoTranscript, buildTranscriptQuality } from "./transcript-resolver";
import {
  createConfiguredVideoSemanticUnderstandingService,
  localObservationsToSemanticSegments,
  type VideoSemanticUnderstandingResult,
} from "./semantic-understanding";
import { createConfiguredVisualAnalysisService } from "./visual";
import { buildVideoSemanticSegments } from "./semantic-segments";
import { createConfiguredPartitionedEventPipeline } from "./partitioned-event-pipeline";

type StageMetadata = {
  provider?: string;
  providerVersion?: string;
  cacheHit?: boolean;
  costUnits?: number;
};

type TranscriptStageResult = StageMetadata & {
  transcriptText?: string;
  transcriptSegments?: VideoTranscriptSegment[];
  transcriptQuality?: VideoTranscriptQuality;
  metrics?: StageMetadata;
};

type VisualStageResult = StageMetadata & {
  visualSummary?: string;
  ocrText?: string[];
  signals?: HighlightSignal[];
  metrics?: StageMetadata;
};

type EventPipelineResult = {
  partitions: VideoAnalysisPartition[];
  eventCandidates: VideoEventCandidate[];
  localEventObservations: VideoLocalEventObservation[];
  globalUnderstanding?: VideoGlobalUnderstanding;
  warnings: string[];
  provider?: string;
  providerVersion?: string;
};

type CoordinatorDependencies = {
  analyzeBase?: typeof analyzeVideoAsset;
  acquireTranscript?: (input: {
    assetId: string;
    policy: AnalysisPolicy;
  }) => Promise<TranscriptStageResult>;
  runGapAsr?: (input: {
    assetId: string;
    gapRanges: AnalysisTimeRange[];
    policy: AnalysisPolicy;
  }) => Promise<TranscriptStageResult>;
  runVisualAnalysis?: (input: {
    assetId: string;
    windows: AnalysisTimeRange[];
    policy: AnalysisPolicy;
  }) => Promise<VisualStageResult>;
  runEventPipeline?: ((input: {
    assetId: string;
    videoPath: string;
    durationMs: number;
    policy: AnalysisPolicy;
    bundle: VideoAnalysisBundle;
    supportingContext: { user?: string[]; official?: string[] };
    resume?: {
      partitions: VideoAnalysisPartition[];
      eventCandidates: VideoEventCandidate[];
      localEventObservations: VideoLocalEventObservation[];
    };
    onCheckpoint?: (checkpoint: {
      partitions: VideoAnalysisPartition[];
      eventCandidates: VideoEventCandidate[];
      localEventObservations: VideoLocalEventObservation[];
    }) => Promise<void> | void;
  }) => Promise<EventPipelineResult>) | null;
  runSemanticUnderstanding?: ((input: {
    assetId: string;
    durationMs: number;
    contentType: VideoAnalysisBundle["classification"]["contentType"];
    transcriptSegments: VideoTranscriptSegment[];
    signals: HighlightSignal[];
    candidateWindows: AnalysisTimeRange[];
    fallbackSegments: NonNullable<VideoAnalysisBundle["semanticSegments"]>;
    supportingContext?: { user?: string[]; official?: string[] };
  }) => Promise<VideoSemanticUnderstandingResult>) | null;
  researchEntity?: (subject: ResearchSubject) => Promise<{
    status: "completed" | "no_source" | "failed";
    documents: ResearchDocument[];
    warnings: string[];
  }>;
};

export type CoordinateAnalysisInput = {
  assetId: string;
  jobId?: string;
  force?: boolean;
  depth?: AnalysisDepth;
  researchMode?: "auto" | "off";
  requireLlm?: boolean;
};

export type CoordinateAnalysisResult = {
  bundle: StoredVideoAnalysisBundle;
  job: VideoOpsJob;
  cacheHit: boolean;
};

export class AnalysisCoordinatorError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "AnalysisCoordinatorError";
  }
}

function stageMetrics(
  status: VideoAnalysisStageMetrics["status"],
  inputSize: number,
  metadata: StageMetadata = {},
  reason?: string,
): VideoAnalysisStageMetrics {
  return {
    status,
    reason,
    inputSize,
    cacheHit: metadata.cacheHit ?? false,
    costUnits: metadata.costUnits ?? 0,
    provider: metadata.provider,
    providerVersion: metadata.providerVersion,
  };
}

function mergeTranscript(bundle: VideoAnalysisBundle, result: TranscriptStageResult): VideoAnalysisBundle {
  const texts = [bundle.transcriptText, result.transcriptText].filter((value): value is string => Boolean(value?.trim()));
  const transcriptSegments = [
    ...(bundle.transcriptSegments ?? []),
    ...(result.transcriptSegments ?? []),
  ].filter((segment, index, all) =>
    all.findIndex((candidate) =>
      candidate.startMs === segment.startMs &&
      candidate.endMs === segment.endMs &&
      candidate.text === segment.text
    ) === index
  );
  const sourceQuality = result.transcriptQuality ?? bundle.transcriptQuality;
  return {
    ...bundle,
    transcriptText: texts.length > 0 ? [...new Set(texts)].join("\n") : undefined,
    transcriptSegments,
    transcriptQuality: buildTranscriptQuality({
      segments: transcriptSegments,
      durationMs: bundle.metadata.durationMs ?? 0,
      provider: sourceQuality?.provider,
      trackKind: sourceQuality?.trackKind,
      language: sourceQuality?.language,
      timestampPrecision: sourceQuality?.timestampPrecision,
    }),
  };
}

function evidenceState(bundle: VideoAnalysisBundle, policy: AnalysisPolicy) {
  return evaluateAnalysisEvidence({
    transcriptCoverage:
      bundle.transcriptQuality?.coverageRatio ?? bundle.transcriptQuality?.subtitleCoverage ?? 0,
    timedTranscriptSegmentCount: bundle.transcriptSegments?.length ?? 0,
    classificationConfidence: bundle.classification.confidence,
    signalCount: bundle.signals.length,
    policy,
  });
}

function stageMetadata(result: TranscriptStageResult | VisualStageResult): StageMetadata {
  return result.metrics ?? result;
}

function providerVersion(result: TranscriptStageResult | VisualStageResult) {
  const metadata = stageMetadata(result);
  const provider = metadata.provider ?? ("transcriptQuality" in result ? result.transcriptQuality?.provider : undefined);
  return [provider, metadata.providerVersion].filter(Boolean).join("@") || undefined;
}

function isDeterministicSemanticFallback(reason: unknown) {
  return reason === "llm_not_configured_using_deterministic_semantics" ||
    reason === "llm_failed_using_deterministic_semantics" ||
    reason === "llm_output_rejected_using_deterministic_semantics";
}

function transcriptSignals(bundle: VideoAnalysisBundle): HighlightSignal[] {
  return (bundle.transcriptSegments ?? []).map((segment) => ({
    kind: "transcript",
    startMs: segment.startMs,
    endMs: segment.endMs,
    score: segment.confidence ?? 0.72,
    text: segment.text,
    labels: segment.text.split(/[,，、\s]+/).filter(Boolean).slice(0, 16),
    evidence: { transcriptSegmentId: segment.id },
  }));
}

function dedupeSignals(signals: HighlightSignal[]) {
  return signals.filter((signal, index, all) =>
    all.findIndex((candidate) =>
      candidate.kind === signal.kind &&
      candidate.startMs === signal.startMs &&
      candidate.endMs === signal.endMs &&
      candidate.text === signal.text
    ) === index
  );
}

function finalizeUnderstanding(
  bundle: VideoAnalysisBundle,
  asset: NonNullable<ReturnType<typeof getVideoAsset>>,
  context: EvidenceRecord[] = [],
) {
  const signals = dedupeSignals([...bundle.signals, ...transcriptSignals(bundle)]);
  const visualText = [
    bundle.visualSummary,
    bundle.globalUnderstanding?.theme,
    ...(bundle.globalUnderstanding?.contentStructure ?? []),
    ...(bundle.localEventObservations ?? []).flatMap((event) => [
      event.subject,
      event.action,
      event.result,
      ...(event.contentTags ?? []),
      ...(event.eventTags ?? []),
    ]),
  ].filter(Boolean).join("\n");
  const detected = classifyVideoContent({
    title: bundle.metadata.title,
    description: bundle.metadata.description,
    transcriptText: bundle.transcriptText,
    ocrText: bundle.ocrText,
    visualText,
    supportingContextText: context.map((record) => record.text).filter(Boolean).join("\n"),
  });
  const classification = asset.contentType
    ? {
        ...detected,
        contentType: asset.contentType,
        confidence: Math.max(0.85, detected.confidence),
        selectedProfileId: resolveContentProfile(asset.contentType)?.id,
        reasons: [`user selected content type: ${asset.contentType}`, ...detected.reasons],
      }
    : detected;
  const semanticSegments = buildVideoSemanticSegments({
    durationMs: bundle.metadata.durationMs ?? 0,
    contentType: classification.contentType,
    transcriptSegments: bundle.transcriptSegments ?? [],
    signals,
  });
  return {
    ...bundle,
    signals,
    classification,
    classificationCandidates: [classification],
    semanticSegments,
  };
}

function ensureJob(assetId: string, jobId?: string) {
  if (jobId) {
    const job = getVideoOpsJob(jobId);
    if (!job || !job.sourceAssetIds.includes(assetId)) {
      throw new AnalysisCoordinatorError(404, "VideoOps job not found for asset");
    }
    return job;
  }
  return findLatestVideoOpsJobForAsset(assetId) ?? createVideoOpsJob({ sourceAssetIds: [assetId] });
}

function scopedContext(jobId: string, assetId: string) {
  return listEvidenceRecords().filter((record) =>
    record.isActive &&
    record.adoptionState !== "rejected" &&
    (!record.jobId || record.jobId === jobId) &&
    (!record.assetId || record.assetId === assetId) &&
    Boolean(record.jobId || record.assetId)
  );
}

function contextSnapshot(records: EvidenceRecord[]) {
  return records
    .map((record) => ({
      id: record.id,
      updatedAt: record.updatedAt,
      kind: record.kind,
      adoptionState: record.adoptionState,
      sourceUrl: record.sourceUrl,
    }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

function contextFingerprint(records: EvidenceRecord[]) {
  if (records.length === 0) return undefined;
  return createHash("sha1").update(JSON.stringify(contextSnapshot(records))).digest("hex");
}

function platformString(asset: NonNullable<ReturnType<typeof getVideoAsset>>, key: string) {
  const value = asset.platformMetadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function researchSubject(bundle: VideoAnalysisBundle, asset: NonNullable<ReturnType<typeof getVideoAsset>>): ResearchSubject | null {
  const entityName = asset.domainLabel?.trim() || bundle.entityCandidates?.[0]?.label?.trim();
  if (!entityName) return null;
  return {
    entityName,
    entityType: bundle.classification.contentType === "game" ? "game" : bundle.entityCandidates?.[0]?.entityType ?? bundle.classification.contentType,
    contentType: bundle.classification.contentType,
    officialUrl: platformString(asset, "officialUrl"),
    steamAppId: platformString(asset, "steamAppId"),
    steamStoreUrl: platformString(asset, "steamStoreUrl"),
  };
}

function needsEntityResearch(bundle: VideoAnalysisBundle) {
  const entityConfidence = bundle.entityCandidates?.[0]?.confidence ?? 0;
  return bundle.classification.confidence < 0.75 || entityConfidence < 0.75;
}

function storeResearchDocuments(jobId: string, assetId: string, documents: ResearchDocument[]) {
  const existing = scopedContext(jobId, assetId);
  return documents.map((document) => {
    const stored = existing.find((record) => record.sourceUrl === document.sourceUrl && record.kind === document.sourceKind);
    return stored ?? createEvidenceRecord({
      jobId,
      assetId,
      kind: document.sourceKind,
      sourceUrl: document.sourceUrl,
      sourceTitle: document.sourceTitle,
      text: document.text,
      capturedAt: document.capturedAt,
      factKind: "context",
      adoptionState: "pending",
    });
  });
}

function supportingContext(records: EvidenceRecord[]) {
  return {
    user: records.filter((record) => record.kind === "user").map((record) => record.text),
    official: records.filter((record) => record.kind === "official" || record.kind === "trusted" || record.kind === "platform").map((record) => record.text),
  };
}

export function createAnalysisCoordinator(dependencies: CoordinatorDependencies = {}) {
  const analyzeBase = dependencies.analyzeBase ?? analyzeVideoAsset;
  const acquireTranscript = dependencies.acquireTranscript ?? acquireVideoTranscript;
  const runGapAsr = dependencies.runGapAsr ?? createConfiguredGapAsrService();
  const runVisualAnalysis = dependencies.runVisualAnalysis ?? createConfiguredVisualAnalysisService();
  const runEventPipeline = Object.prototype.hasOwnProperty.call(dependencies, "runEventPipeline")
    ? dependencies.runEventPipeline ?? undefined
    : createConfiguredPartitionedEventPipeline();
  const runSemanticUnderstanding = Object.prototype.hasOwnProperty.call(dependencies, "runSemanticUnderstanding")
    ? dependencies.runSemanticUnderstanding ?? undefined
    : createConfiguredVideoSemanticUnderstandingService();
  const researchEntity = dependencies.researchEntity ?? runEntityResearch;

  return {
    async analyze(input: CoordinateAnalysisInput): Promise<CoordinateAnalysisResult> {
      const asset = getVideoAsset(input.assetId);
      if (!asset) {
        throw new AnalysisCoordinatorError(404, "Missing video asset");
      }
      const assetCanRunEventPipeline = Boolean(
        runEventPipeline && asset.storagePath && (asset.durationMs ?? 0) > 0,
      );
      if (input.requireLlm && !assetCanRunEventPipeline && !runSemanticUnderstanding) {
        throw new AnalysisCoordinatorError(
          503,
          "视频内容分析需要 LLM。请在模型连接中保存 API Key，或配置 OPENAI_API_KEY。",
        );
      }

      const policy = resolveAnalysisPolicy(input.depth ?? "standard", asset.durationMs ?? 0);
      const job = ensureJob(input.assetId, input.jobId);
      const initialContext = scopedContext(job.id, input.assetId);
      const initialContextFingerprint = contextFingerprint(initialContext);
      const compatible = listStoredVideoAnalysisBundles({ assetId: input.assetId }).find((bundle) =>
        bundle.pipelineVersion === ANALYSIS_PIPELINE_VERSION &&
        bundle.analysisPolicyVersion === policy.version &&
        bundle.technicalMetadata.assetUpdatedAt === asset.updatedAt &&
        bundle.technicalMetadata.analysisContextFingerprint === initialContextFingerprint &&
        bundle.technicalMetadata.eventPipelineComplete !== false &&
        (!input.requireLlm || (
          Boolean(bundle.providerVersions?.semantic_understanding) &&
          !isDeterministicSemanticFallback(bundle.technicalMetadata.semanticUnderstandingDegradedReason)
        ))
      );
      const resumable = input.force ? undefined : listStoredVideoAnalysisBundles({ assetId: input.assetId }).find((bundle) =>
        bundle.pipelineVersion === ANALYSIS_PIPELINE_VERSION &&
        bundle.analysisPolicyVersion === policy.version &&
        bundle.technicalMetadata.assetUpdatedAt === asset.updatedAt &&
        bundle.technicalMetadata.analysisContextFingerprint === initialContextFingerprint &&
        bundle.technicalMetadata.eventPipelineComplete === false &&
        Boolean(bundle.analysisPartitions?.some((partition) => partition.status === "completed"))
      );

      if (!input.force && compatible) {
        const attached = attachVideoOpsJobRecords(job.id, {
          analysisBundleIds: [compatible.id],
          status: "analyzed",
        });
        return { bundle: compatible, job: attached ?? job, cacheHit: true };
      }

      const analysisRunId = createHash("sha1")
        .update(`${job.id}:${Date.now()}:${Math.random()}`)
        .digest("hex")
        .slice(0, 16);
      updateVideoOpsJob(job.id, { status: "analyzing", analysisRunId, lastError: undefined });

      try {
        let bundle = await analyzeBase(input.assetId);
        const stageCosts = { ...(bundle.stageCosts ?? {}) };
        const providerVersions = { ...(bundle.providerVersions ?? {}) };
        const degradedReasons = [...(bundle.degradedReasons ?? [])];
        let checkpointId: string | undefined;
        const persistStageProgress = () => {
          const checkpoint = saveVideoAnalysisCheckpoint({
            ...bundle,
            pipelineVersion: ANALYSIS_PIPELINE_VERSION,
            analysisPolicyVersion: policy.version,
            technicalMetadata: {
              ...(bundle.technicalMetadata ?? {}),
              assetUpdatedAt: asset.updatedAt,
              analysisContextFingerprint: initialContextFingerprint,
              analysisJobId: job.id,
              analysisRunId,
              eventPipelineComplete: false,
            },
            stageCosts,
          }, checkpointId);
          checkpointId = checkpoint.id;
        };

        stageCosts.technical_probe = stageMetrics(
          "completed",
          Object.keys(bundle.metadata).length,
          { provider: asset.storagePath ? "ffprobe" : "asset_metadata" },
        );
        stageCosts.audio_scene_analysis = stageMetrics(
          bundle.signals.length > 0 ? "completed" : "degraded",
          bundle.signals.length,
          { provider: asset.storagePath ? "ffmpeg" : "stored_signals" },
          bundle.signals.length > 0 ? undefined : "no_timed_media_signals",
        );
        persistStageProgress();

        const canAcquirePlatformTranscript = Boolean(dependencies.acquireTranscript) || asset.source === "youtube";
        if (!evidenceState(bundle, policy).sufficient && canAcquirePlatformTranscript) {
          stageCosts.transcript_acquisition = stageMetrics("running", 0);
          persistStageProgress();
          try {
            const transcript = await acquireTranscript({ assetId: input.assetId, policy });
            bundle = mergeTranscript(bundle, transcript);
            const transcriptProviderVersion = providerVersion(transcript);
            if (transcriptProviderVersion) providerVersions.transcript = transcriptProviderVersion;
            stageCosts.transcript_acquisition = stageMetrics(
              transcript.transcriptSegments?.length ? "completed" : "degraded",
              transcript.transcriptText?.length ?? 0,
              stageMetadata(transcript),
              transcript.transcriptSegments?.length ? undefined : "transcript_has_no_timestamps",
            );
          } catch (error) {
            degradedReasons.push("transcript_acquisition_failed");
            stageCosts.transcript_acquisition = stageMetrics(
              "failed",
              0,
              {},
              error instanceof Error ? error.message : "transcript acquisition failed",
            );
          }
          persistStageProgress();
        } else {
          stageCosts.transcript_acquisition = stageMetrics(
            "skipped",
            0,
            {},
            evidenceState(bundle, policy).sufficient ? "sufficient_evidence" : "adapter_unavailable",
          );
          persistStageProgress();
        }

        let sufficient = evidenceState(bundle, policy).sufficient;
        const gaps = transcriptGapRanges(bundle.transcriptQuality, bundle.metadata.durationMs ?? 0);
        if (!sufficient && runGapAsr && gaps.length > 0 && asset.mediaStatus === "ready") {
          stageCosts.asr = stageMetrics("running", gaps.length);
          persistStageProgress();
          try {
            const asr = await runGapAsr({ assetId: input.assetId, gapRanges: gaps, policy });
            bundle = mergeTranscript(bundle, asr);
            const asrProviderVersion = providerVersion(asr);
            if (asrProviderVersion) providerVersions.asr = asrProviderVersion;
            stageCosts.asr = stageMetrics(
              asr.transcriptSegments?.length ? "completed" : "degraded",
              gaps.reduce((total, gap) => total + gap.endMs - gap.startMs, 0),
              stageMetadata(asr),
              asr.transcriptSegments?.length ? undefined : "asr_returned_no_timed_segments",
            );
          } catch (error) {
            degradedReasons.push("asr_failed");
            stageCosts.asr = stageMetrics("failed", gaps.length, {}, error instanceof Error ? error.message : "ASR failed");
          }
          persistStageProgress();
        } else {
          stageCosts.asr = stageMetrics(
            "skipped",
            gaps.length,
            {},
            sufficient ? "sufficient_evidence" : asset.mediaStatus !== "ready" ? "media_unavailable" : "adapter_unavailable",
          );
          persistStageProgress();
        }

        sufficient = evidenceState(bundle, policy).sufficient;
        const windows = buildAnalysisCandidateWindows({
          durationMs: bundle.metadata.durationMs ?? 0,
          budget: policy.visualWindowBudget,
          gapRanges: gaps,
          signalRanges: [...bundle.signals]
            .sort((left, right) => right.score - left.score)
            .map((signal) => ({ startMs: signal.startMs, endMs: signal.endMs, reason: signal.kind })),
        });
        const canRunEventPipeline = Boolean(
          runEventPipeline && asset.storagePath && (bundle.metadata.durationMs ?? 0) > 0,
        );
        if (
          (!sufficient || policy.forceVisualAnalysis) &&
          !canRunEventPipeline &&
          runVisualAnalysis &&
          windows.length > 0 &&
          asset.mediaStatus === "ready" &&
          Boolean(asset.storagePath)
        ) {
          stageCosts.visual_llm = stageMetrics("running", windows.length);
          persistStageProgress();
          try {
            const visual = await runVisualAnalysis({ assetId: input.assetId, windows, policy });
            bundle = {
              ...bundle,
              visualSummary: visual.visualSummary ?? bundle.visualSummary,
              ocrText: [...new Set([...(bundle.ocrText ?? []), ...(visual.ocrText ?? [])])],
              signals: [...bundle.signals, ...(visual.signals ?? [])],
            };
            const visualProviderVersion = providerVersion(visual);
            if (visualProviderVersion) providerVersions.visual = visualProviderVersion;
            stageCosts.visual_llm = stageMetrics("completed", windows.length, stageMetadata(visual));
          } catch (error) {
            degradedReasons.push("visual_analysis_failed");
            stageCosts.visual_llm = stageMetrics(
              "failed",
              windows.length,
              {},
              error instanceof Error ? error.message : "visual analysis failed",
            );
          }
          persistStageProgress();
        } else {
          stageCosts.visual_llm = stageMetrics(
            "skipped",
            windows.length,
            {},
            sufficient && !policy.forceVisualAnalysis
              ? "sufficient_evidence"
              : canRunEventPipeline
                ? "partitioned_event_pipeline_enabled"
              : windows.length === 0
                ? "no_candidate_windows"
                : asset.mediaStatus !== "ready" || !asset.storagePath
                  ? "media_unavailable"
                  : "adapter_unavailable",
          );
          persistStageProgress();
        }

        bundle = finalizeUnderstanding(bundle, asset, initialContext);
        const semanticWindows =
        (bundle.transcriptSegments?.length ?? 0) > 0
          ? buildAnalysisCandidateWindows({
              durationMs: bundle.metadata.durationMs ?? 0,
              budget: policy.visualWindowBudget,
              gapRanges: [],
              signalRanges: bundle.signals.map((signal) => ({
                startMs: signal.startMs,
                endMs: signal.endMs,
                reason: signal.kind,
              })),
            })
          : windows;
        const researchWarnings: string[] = [];
        let researchStatus: "skipped" | "completed" | "no_source" | "failed" = "skipped";
        let analysisContext = initialContext;
        const subject = researchSubject(bundle, asset);
        const hasOfficialContext = analysisContext.some((record) =>
          record.kind === "platform" || record.kind === "official" || record.kind === "trusted"
        );
        if (input.researchMode !== "off" && subject && needsEntityResearch(bundle) && !hasOfficialContext) {
          try {
            const researched = await researchEntity(subject);
            researchStatus = researched.status;
            researchWarnings.push(...researched.warnings);
            if (researched.documents.length > 0) {
              storeResearchDocuments(job.id, input.assetId, researched.documents);
              analysisContext = scopedContext(job.id, input.assetId);
            }
          } catch (error) {
            researchStatus = "failed";
            researchWarnings.push(error instanceof Error ? error.message : "official research failed");
          }
        }
        const deterministicSemanticSegments = bundle.semanticSegments ?? [];
        let eventPipeline: EventPipelineResult | undefined;
        let eventPipelineHasFailedPartitions = false;
        if (canRunEventPipeline && runEventPipeline && asset.storagePath) {
          stageCosts.partitioning = stageMetrics("running", 0, { provider: "deterministic-partitioner", providerVersion: "v1" });
          stageCosts.technical_event_recall = stageMetrics("pending", 0, { provider: "local-signal-fusion", providerVersion: "v1" });
          stageCosts.local_event_understanding = stageMetrics("pending", 0);
          stageCosts.global_understanding = stageMetrics("pending", 0);
          persistStageProgress();
          eventPipeline = await runEventPipeline({
            assetId: input.assetId,
            videoPath: asset.storagePath,
            durationMs: bundle.metadata.durationMs ?? 0,
            policy,
            bundle,
            supportingContext: supportingContext(analysisContext),
            resume: resumable?.analysisPartitions ? {
              partitions: resumable.analysisPartitions,
              eventCandidates: resumable.eventCandidates ?? [],
              localEventObservations: resumable.localEventObservations ?? [],
            } : undefined,
            onCheckpoint: (checkpoint) => {
              stageCosts.partitioning = stageMetrics("running", checkpoint.partitions.length, { provider: "deterministic-partitioner", providerVersion: "v1" });
              stageCosts.technical_event_recall = stageMetrics("running", checkpoint.eventCandidates.length, { provider: "local-signal-fusion", providerVersion: "v1" });
              stageCosts.local_event_understanding = stageMetrics("running", checkpoint.localEventObservations.length);
              const savedCheckpoint = saveVideoAnalysisCheckpoint({
                ...bundle,
                pipelineVersion: ANALYSIS_PIPELINE_VERSION,
                analysisPolicyVersion: policy.version,
                analysisPartitions: checkpoint.partitions,
                eventCandidates: checkpoint.eventCandidates,
                localEventObservations: checkpoint.localEventObservations,
                semanticSegments: localObservationsToSemanticSegments(checkpoint.localEventObservations),
                technicalMetadata: {
                  ...(bundle.technicalMetadata ?? {}),
                  assetUpdatedAt: asset.updatedAt,
                  analysisContextFingerprint: contextFingerprint(analysisContext),
                  analysisJobId: job.id,
                  analysisRunId,
                  eventPipelineComplete: false,
                },
                stageCosts,
              }, checkpointId);
              checkpointId = savedCheckpoint.id;
            },
          });
          bundle = {
            ...bundle,
            analysisPartitions: eventPipeline.partitions,
            eventCandidates: eventPipeline.eventCandidates,
            localEventObservations: eventPipeline.localEventObservations,
            globalUnderstanding: eventPipeline.globalUnderstanding,
          };
          stageCosts.partitioning = stageMetrics("completed", eventPipeline.partitions.length, { provider: "deterministic-partitioner", providerVersion: "v1" });
          eventPipelineHasFailedPartitions = eventPipeline.partitions.some((partition) => partition.status === "failed");
          stageCosts.technical_event_recall = stageMetrics(
            eventPipeline.eventCandidates.length && !eventPipelineHasFailedPartitions ? "completed" : "degraded",
            eventPipeline.eventCandidates.length,
            { provider: "local-signal-fusion", providerVersion: "v1" },
            eventPipelineHasFailedPartitions ? "partition_failures" : eventPipeline.eventCandidates.length ? undefined : "no_event_candidates",
          );
          stageCosts.local_event_understanding = stageMetrics(
            eventPipeline.localEventObservations.length && !eventPipelineHasFailedPartitions ? "completed" : "degraded",
            eventPipeline.localEventObservations.length,
            { provider: eventPipeline.provider, providerVersion: eventPipeline.providerVersion },
            eventPipelineHasFailedPartitions ? "partition_failures" : eventPipeline.localEventObservations.length ? undefined : "no_validated_local_events",
          );
          stageCosts.global_understanding = stageMetrics(
            eventPipeline.globalUnderstanding?.status === "completed" && !eventPipelineHasFailedPartitions ? "completed" : "degraded",
            eventPipeline.localEventObservations.length,
            { provider: eventPipeline.provider, providerVersion: eventPipeline.providerVersion },
            eventPipelineHasFailedPartitions
              ? "partition_failures"
              : eventPipeline.globalUnderstanding?.status === "completed" ? undefined : "global_understanding_needs_review",
          );
          if (eventPipeline.provider || eventPipeline.providerVersion) {
            providerVersions.event_understanding = [eventPipeline.provider, eventPipeline.providerVersion].filter(Boolean).join("@");
          }
          bundle = finalizeUnderstanding(bundle, asset, analysisContext);
        }
        const semantic = await (async () => {
          if (eventPipeline) {
            const semanticSegments = localObservationsToSemanticSegments(eventPipeline.localEventObservations);
            return {
              semanticSegments,
              warnings: eventPipeline.warnings,
              degradedReason: eventPipelineHasFailedPartitions
                ? "partition_failures"
                : eventPipeline.globalUnderstanding?.status === "completed" ? undefined : "global_understanding_needs_review",
              provider: eventPipeline.provider,
              providerVersion: eventPipeline.providerVersion,
              needsReview: eventPipelineHasFailedPartitions || eventPipeline.globalUnderstanding?.status !== "completed",
            } satisfies VideoSemanticUnderstandingResult;
          }
          if (!runSemanticUnderstanding) {
            return {
              semanticSegments: deterministicSemanticSegments,
              warnings: deterministicSemanticSegments.length > 0 ? ["semantic_understanding degraded: llm_not_configured_using_deterministic_semantics"] : ["no_semantic_video_evidence"],
              degradedReason: deterministicSemanticSegments.length > 0
                ? "llm_not_configured_using_deterministic_semantics"
                : "no_semantic_video_evidence",
              needsReview: true,
            } satisfies VideoSemanticUnderstandingResult;
          }
          return runSemanticUnderstanding({
            assetId: input.assetId,
            durationMs: bundle.metadata.durationMs ?? 0,
            contentType: bundle.classification.contentType,
            transcriptSegments: bundle.transcriptSegments ?? [],
            signals: bundle.signals,
            //candidateWindows: windows,
            candidateWindows: semanticWindows,
            fallbackSegments: deterministicSemanticSegments,
            supportingContext: supportingContext(analysisContext),
          });
        })();
        const usedDeterministicFallback = isDeterministicSemanticFallback(semantic.degradedReason);
        console.error("[video-analysis] semantic validation", {
          requireLlm: input.requireLlm,
        
          semanticProvider: semantic.provider,
          semanticProviderVersion: semantic.providerVersion,
        
          semanticSegmentCount: semantic.semanticSegments.length,
        
          degradedReason: semantic.degradedReason,
          warnings: semantic.warnings,
          needsReview: semantic.needsReview,
        
          usedDeterministicFallback,
        
          eventPipelineEnabled: Boolean(eventPipeline),
          eventPipelineProvider: eventPipeline?.provider,
          eventPipelineProviderVersion: eventPipeline?.providerVersion,
        
          globalUnderstandingStatus:
            eventPipeline?.globalUnderstanding?.status,
        
          partitionCount:
            eventPipeline?.partitions.length,
        
          failedPartitions:
            eventPipeline?.partitions.filter(
              (partition) => partition.status === "failed"
            ).length,
        
          localEventObservationCount:
            eventPipeline?.localEventObservations.length,
        
          transcriptSegmentCount:
            bundle.transcriptSegments?.length ?? 0,
        
          signalCount:
            bundle.signals.length,

          visualCandidateWindowCount:
          windows.length,
        
          candidateWindowCount:
          semanticWindows.length,
        });
        if (input.requireLlm && (
          !semantic.provider ||
          semantic.semanticSegments.length === 0 ||
          usedDeterministicFallback ||
          (eventPipeline && eventPipeline.globalUnderstanding?.status !== "completed")
        )) {
          const noEvidence = semantic.degradedReason === "no_semantic_video_evidence";
          const failureDetail = semantic.warnings.find((warning) => warning && !warning.startsWith("semantic_understanding degraded:"));
          throw new AnalysisCoordinatorError(
            noEvidence ? 422 : 502,
            noEvidence
              ? "没有足够的字幕、OCR 或画面语义证据，LLM 无法形成可确认的视频信息。请补充资料或检查媒体后重新分析。"
              : `LLM 视频内容分析失败，未生成可确认的视频信息${failureDetail ? `：${failureDetail.slice(0, 240)}` : "。请检查模型连接后重试。"}`,
          );
        }
        bundle = {
          ...bundle,
          semanticSegments: semantic.semanticSegments,
        };
        stageCosts.classification = stageMetrics(
          "completed",
          (bundle.transcriptText?.length ?? 0) + (bundle.ocrText?.join(" ").length ?? 0),
          { provider: "deterministic-content-classifier", providerVersion: "v1" },
        );
        if (semantic.providerVersion || semantic.provider) {
          providerVersions.semantic_understanding =
            [semantic.provider, semantic.providerVersion].filter(Boolean).join("@");
        }
        if (semantic.degradedReason) {
          degradedReasons.push(semantic.degradedReason);
        }
        stageCosts.semantic_understanding = stageMetrics(
          semantic.degradedReason ? "degraded" : semantic.semanticSegments.length > 0 ? "completed" : "skipped",
          (bundle.transcriptSegments?.length ?? 0) + bundle.signals.length,
          {
            provider: semantic.provider,
            providerVersion: semantic.providerVersion,
          },
          semantic.degradedReason,
        );
        stageCosts.semantics = stageMetrics(
          bundle.semanticSegments?.length ? "completed" : semantic.degradedReason ? "degraded" : "skipped",
          bundle.signals.length + (bundle.transcriptSegments?.length ?? 0),
          {
            provider: semantic.provider ?? "timeline-segmenter",
            providerVersion: semantic.providerVersion ?? "v1",
          },
          bundle.semanticSegments?.length ? undefined : semantic.degradedReason ?? "no_timed_evidence",
        );

        bundle = {
          ...bundle,
          pipelineVersion: ANALYSIS_PIPELINE_VERSION,
          analysisPolicyVersion: policy.version,
          providerVersions,
          technicalMetadata: {
            ...(bundle.technicalMetadata ?? {}),
            assetUpdatedAt: asset.updatedAt,
            semanticUnderstandingWarnings: semantic.warnings,
            semanticUnderstandingNeedsReview: semantic.needsReview,
            semanticUnderstandingDegradedReason: semantic.degradedReason,
            analysisContextSnapshot: contextSnapshot(analysisContext),
            analysisContextFingerprint: contextFingerprint(analysisContext),
            researchStatus,
            researchWarnings,
            analysisJobId: job.id,
            analysisRunId,
            eventPipelineComplete: eventPipeline ? !eventPipelineHasFailedPartitions : undefined,
          },
          evidenceIds: [...new Set([...(bundle.evidenceIds ?? []), ...analysisContext.map((record) => record.id)])],
          stageCosts,
          degradedReasons: [...new Set(degradedReasons)],
        };
        const saved = saveVideoAnalysisBundle(bundle, { jobId: job.id, checkpointId });
        const updatedJob = getVideoOpsJob(job.id);
        if (!updatedJob) {
          throw new AnalysisCoordinatorError(500, "VideoOps job disappeared during analysis");
        }
        return { bundle: saved, job: updatedJob, cacheHit: false };
      } catch (error) {
        updateVideoOpsJob(job.id, {
          status: "failed",
          lastError: error instanceof Error ? error.message : "Video analysis failed",
        });
        throw error;
      }
    },
  };
}

export const analysisCoordinator = createAnalysisCoordinator();
