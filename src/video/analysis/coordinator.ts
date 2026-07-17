import { analyzeVideoAsset } from "../analyze";
import {
  getLatestVideoAnalysisBundleForAsset,
  saveVideoAnalysisBundle,
} from "../analysis-store";
import type {
  VideoAnalysisStageMetrics,
  VideoTranscriptQuality,
  VideoTranscriptSegment,
} from "../analysis-types";
import { getVideoAsset } from "../asset-store";
import {
  attachVideoOpsJobRecords,
  createVideoOpsJob,
  findLatestVideoOpsJobForAsset,
  getVideoOpsJob,
  updateVideoOpsJob,
} from "../job-store";
import type { StoredVideoAnalysisBundle, VideoAnalysisBundle, VideoOpsJob } from "../types";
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
  metrics?: StageMetadata;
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
};

export type CoordinateAnalysisInput = {
  assetId: string;
  jobId?: string;
  force?: boolean;
  depth?: AnalysisDepth;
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
  return {
    ...bundle,
    transcriptText: texts.length > 0 ? [...new Set(texts)].join("\n") : undefined,
    transcriptSegments: [
      ...(bundle.transcriptSegments ?? []),
      ...(result.transcriptSegments ?? []),
    ],
    transcriptQuality: result.transcriptQuality ?? bundle.transcriptQuality,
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

export function createAnalysisCoordinator(dependencies: CoordinatorDependencies = {}) {
  const analyzeBase = dependencies.analyzeBase ?? analyzeVideoAsset;

  return {
    async analyze(input: CoordinateAnalysisInput): Promise<CoordinateAnalysisResult> {
      const asset = getVideoAsset(input.assetId);
      if (!asset) {
        throw new AnalysisCoordinatorError(404, "Missing video asset");
      }

      const policy = resolveAnalysisPolicy(input.depth ?? "standard", asset.durationMs ?? 0);
      const latest = getLatestVideoAnalysisBundleForAsset(input.assetId);
      const job = ensureJob(input.assetId, input.jobId);

      if (
        !input.force &&
        latest?.pipelineVersion === ANALYSIS_PIPELINE_VERSION &&
        latest.analysisPolicyVersion === policy.version
      ) {
        const attached = attachVideoOpsJobRecords(job.id, {
          analysisBundleIds: [latest.id],
          status: "analyzed",
        });
        return { bundle: latest, job: attached ?? job, cacheHit: true };
      }

      updateVideoOpsJob(job.id, { status: "analyzing", lastError: undefined });

      try {
        let bundle = await analyzeBase(input.assetId);
        const stageCosts = { ...(bundle.stageCosts ?? {}) };
        const degradedReasons = [...(bundle.degradedReasons ?? [])];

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

        if (!evidenceState(bundle, policy).sufficient && dependencies.acquireTranscript) {
          try {
            const transcript = await dependencies.acquireTranscript({ assetId: input.assetId, policy });
            bundle = mergeTranscript(bundle, transcript);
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
        } else {
          stageCosts.transcript_acquisition = stageMetrics(
            "skipped",
            0,
            {},
            evidenceState(bundle, policy).sufficient ? "sufficient_evidence" : "adapter_unavailable",
          );
        }

        let sufficient = evidenceState(bundle, policy).sufficient;
        const gaps = transcriptGapRanges(bundle.transcriptQuality, bundle.metadata.durationMs ?? 0);
        if (!sufficient && dependencies.runGapAsr && gaps.length > 0 && asset.mediaStatus === "ready") {
          try {
            const asr = await dependencies.runGapAsr({ assetId: input.assetId, gapRanges: gaps, policy });
            bundle = mergeTranscript(bundle, asr);
            stageCosts.asr = stageMetrics(
              "completed",
              gaps.reduce((total, gap) => total + gap.endMs - gap.startMs, 0),
              stageMetadata(asr),
            );
          } catch (error) {
            degradedReasons.push("asr_failed");
            stageCosts.asr = stageMetrics("failed", gaps.length, {}, error instanceof Error ? error.message : "ASR failed");
          }
        } else {
          stageCosts.asr = stageMetrics(
            "skipped",
            gaps.length,
            {},
            sufficient ? "sufficient_evidence" : asset.mediaStatus !== "ready" ? "media_unavailable" : "adapter_unavailable",
          );
        }

        sufficient = evidenceState(bundle, policy).sufficient;
        const windows = buildAnalysisCandidateWindows({
          durationMs: bundle.metadata.durationMs ?? 0,
          budget: policy.visualWindowBudget,
          gapRanges: gaps,
          signalRanges: bundle.signals.map((signal) => ({ startMs: signal.startMs, endMs: signal.endMs })),
        });
        if ((!sufficient || policy.forceVisualAnalysis) && dependencies.runVisualAnalysis && windows.length > 0) {
          try {
            const visual = await dependencies.runVisualAnalysis({ assetId: input.assetId, windows, policy });
            bundle = {
              ...bundle,
              visualSummary: visual.visualSummary ?? bundle.visualSummary,
              ocrText: [...(bundle.ocrText ?? []), ...(visual.ocrText ?? [])],
            };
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
        } else {
          stageCosts.visual_llm = stageMetrics(
            "skipped",
            windows.length,
            {},
            sufficient && !policy.forceVisualAnalysis ? "sufficient_evidence" : windows.length === 0 ? "no_candidate_windows" : "adapter_unavailable",
          );
        }

        bundle = {
          ...bundle,
          pipelineVersion: ANALYSIS_PIPELINE_VERSION,
          analysisPolicyVersion: policy.version,
          stageCosts,
          degradedReasons: [...new Set(degradedReasons)],
        };
        const saved = saveVideoAnalysisBundle(bundle, { jobId: job.id });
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
