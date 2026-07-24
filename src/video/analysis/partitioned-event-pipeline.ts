import type { VideoAnalysisPartition, VideoTranscriptSegment } from "../analysis-types";
import {
  DEFAULT_CONTENT_PROFILES,
  DEFAULT_EVENT_SIGNAL_WEIGHTS,
  resolveContentProfile,
  type ContentProfile,
} from "../content-profiles";
import { resolveVideoOpsLlmConnection } from "../llm-connection";
import type { VideoAnalysisBundle } from "../types";
import { buildFrameCandidates, fuseEventCandidates } from "./event-candidates";
import { createEventFrameGroup } from "./event-frame-groups";
import { mergeLocalEventObservations } from "./event-merge";
import { createGlobalUnderstandingService } from "./global-understanding";
import { createLocalEventUnderstandingService } from "./local-event-understanding";
import { compareOcrFrames, type OcrFrameChange } from "./ocr-change";
import { buildAnalysisPartitions, type AnalysisPartitionBoundary } from "./partitions";
import type { AnalysisPolicy } from "./policy";
import { createTesseractFrameOcr } from "./tesseract-ocr";
import {
  createFfmpegVisualFrameExtractor,
  type ExtractedVisualFrame,
  type ExtractFrames,
  type FrameOcrResult,
} from "./visual";

export type PartitionedEventPipelineInput = {
  assetId: string;
  videoPath: string;
  durationMs: number;
  policy: AnalysisPolicy;
  bundle: VideoAnalysisBundle;
  supportingContext: { user?: string[]; official?: string[] };
  resume?: {
    partitions: VideoAnalysisPartition[];
    eventCandidates: NonNullable<VideoAnalysisBundle["eventCandidates"]>;
    localEventObservations: NonNullable<VideoAnalysisBundle["localEventObservations"]>;
  };
  onCheckpoint?: (checkpoint: {
    partitions: VideoAnalysisPartition[];
    eventCandidates: NonNullable<VideoAnalysisBundle["eventCandidates"]>;
    localEventObservations: NonNullable<VideoAnalysisBundle["localEventObservations"]>;
  }) => Promise<void> | void;
};

type LocalUnderstanding = ReturnType<typeof createLocalEventUnderstandingService>;
type GlobalUnderstanding = ReturnType<typeof createGlobalUnderstandingService>;

function uniformTimestamps(partition: VideoAnalysisPartition, intervalMs: number) {
  const timestamps: number[] = [];
  for (let timestampMs = partition.startMs; timestampMs < partition.endMs; timestampMs += intervalMs) {
    timestamps.push(timestampMs);
  }
  if (timestamps.at(-1) !== partition.endMs - 1 && partition.endMs - partition.startMs > intervalMs) {
    timestamps.push(partition.endMs - 1);
  }
  return timestamps;
}

function fallbackProfile(): ContentProfile {
  const base = DEFAULT_CONTENT_PROFILES[0]!;
  return {
    ...base,
    id: "content.unknown.event-recall",
    contentType: "unknown",
    portrait: {
      ...base.portrait,
      terminologyHints: [],
    },
    slicing: {
      ...base.slicing,
      genre: "unknown",
      eventSignalWeights: { ...DEFAULT_EVENT_SIGNAL_WEIGHTS },
    },
  };
}

function ocrChanges(results: FrameOcrResult[]): OcrFrameChange[] {
  const sorted = [...results].sort((left, right) => left.timestampMs - right.timestampMs);
  const changes: OcrFrameChange[] = [];
  for (let index = 1; index < sorted.length; index += 1) {
    const before = sorted[index - 1]!;
    const after = sorted[index]!;
    changes.push(compareOcrFrames(
      { ...before, regions: before.regions ?? [] },
      { ...after, regions: after.regions ?? [] },
    ));
  }
  return changes;
}

function asrKeywordHits(segments: VideoTranscriptSegment[], profile: ContentProfile) {
  const terms = profile.portrait.terminologyHints.flatMap((term) => [term.canonical, ...term.aliases]);
  return segments.flatMap((segment) => {
    if (!terms.some((term) => term && segment.text.toLocaleLowerCase().includes(term.toLocaleLowerCase()))) return [];
    return [{ id: segment.id, timestampMs: Math.round((segment.startMs + segment.endMs) / 2), score: segment.confidence ?? 0.75 }];
  });
}

export function createPartitionedEventPipeline(dependencies: {
  extractFrames?: ExtractFrames;
  runOcr?: (frames: ExtractedVisualFrame[]) => Promise<FrameOcrResult[]>;
  understandLocal?: LocalUnderstanding;
  understandGlobal?: GlobalUnderstanding;
} = {}) {
  const extractFrames = dependencies.extractFrames ?? createFfmpegVisualFrameExtractor();
  const runOcr = dependencies.runOcr;
  const understandLocal = dependencies.understandLocal ?? createLocalEventUnderstandingService();
  const understandGlobal = dependencies.understandGlobal ?? createGlobalUnderstandingService();

  return async (input: PartitionedEventPipelineInput) => {
    const boundaries: AnalysisPartitionBoundary[] = [];
    for (const signal of input.bundle.signals) {
      if (signal.kind === "sceneChange") boundaries.push({ timestampMs: signal.startMs, kind: "scene", score: signal.score });
      if (signal.kind === "silenceBreak") boundaries.push({ timestampMs: signal.startMs, kind: "silence", score: signal.score });
    }
    const partitions = buildAnalysisPartitions({
      durationMs: input.durationMs,
      targetDurationMs: input.policy.targetPartitionMs,
      maxDurationMs: input.policy.maxPartitionMs,
      overlapMs: input.policy.partitionOverlapMs,
      boundaries,
    });
    const profile = resolveContentProfile(input.bundle.classification.contentType) ?? fallbackProfile();
    const allCandidates = [] as ReturnType<typeof fuseEventCandidates>;
    const allLocalEvents = [] as Awaited<ReturnType<LocalUnderstanding>>["observations"];
    const warnings: string[] = [];
    let provider: string | undefined;
    let providerVersion: string | undefined;

    for (const partition of partitions) {
      const resumedPartition = input.resume?.partitions.find((candidate) =>
        candidate.id === partition.id &&
        candidate.startMs === partition.startMs &&
        candidate.endMs === partition.endMs &&
        candidate.status === "completed"
      );
      if (resumedPartition) {
        partition.status = "completed";
        allCandidates.push(...(input.resume?.eventCandidates.filter((candidate) => candidate.partitionId === partition.id) ?? []));
        allLocalEvents.push(...(input.resume?.localEventObservations.filter((event) => event.partitionId === partition.id) ?? []));
        continue;
      }
      partition.status = "running";
      try {
        const timestampsMs = uniformTimestamps(partition, input.policy.uniformSampleIntervalMs);
        const frames = await extractFrames({ videoPath: input.videoPath, timestampsMs });
        const ocr = runOcr ? await runOcr(frames) : [];
        const frameCandidates = buildFrameCandidates({
          partition,
          uniformTimestampsMs: timestampsMs,
          frames,
          ocrChanges: ocrChanges(ocr),
          signals: input.bundle.signals,
          asrKeywordHits: asrKeywordHits(input.bundle.transcriptSegments ?? [], profile),
        });
        const fusedCandidates = fuseEventCandidates({
          partition,
          mediaDurationMs: input.durationMs,
          frameCandidates,
          profile,
          maxEvents: input.policy.maxEventsPerPartition,
        });
        const semanticCandidates = fusedCandidates.filter((candidate) =>
          candidate.reasons.some((reason) => reason !== "uniform")
        );
        const eventCandidates = semanticCandidates.length > 0
          ? semanticCandidates
          : fusedCandidates.slice(0, Math.min(2, input.policy.maxEventsPerPartition));
        const events = [];
        for (const candidate of eventCandidates) {
          events.push({
            candidate,
            frameGroup: await createEventFrameGroup({
              candidate,
              videoPath: input.videoPath,
              availableFrames: frames,
              extractFrames,
            }),
          });
        }
        const local = await understandLocal({ events, transcriptSegments: input.bundle.transcriptSegments ?? [] });
        allCandidates.push(...eventCandidates);
        allLocalEvents.push(...local.observations);
        warnings.push(...local.warnings);
        provider = local.provider ?? provider;
        providerVersion = local.providerVersion ?? providerVersion;
        partition.status = "completed";
      } catch (error) {
        partition.status = "failed";
        warnings.push(`${partition.id}: ${error instanceof Error ? error.message : "partition_failed"}`);
      }
      await input.onCheckpoint?.({
        partitions: structuredClone(partitions),
        eventCandidates: structuredClone(allCandidates),
        localEventObservations: structuredClone(allLocalEvents),
      });
    }

    const mergedEvents = mergeLocalEventObservations(allLocalEvents);
    const global = await understandGlobal({
      events: mergedEvents,
      transcriptExcerpts: input.bundle.transcriptSegments ?? [],
      supportingContext: input.supportingContext,
    });
    return {
      partitions,
      eventCandidates: allCandidates,
      localEventObservations: mergedEvents,
      globalUnderstanding: global.understanding,
      warnings: [...warnings, ...global.warnings],
      provider: global.provider ?? provider,
      providerVersion: global.providerVersion ?? providerVersion,
    };
  };
}

export function createConfiguredPartitionedEventPipeline() {
  const connection = resolveVideoOpsLlmConnection();
  if (!connection) return undefined;
  const tesseractPath = process.env.SKILLHARBOR_TESSERACT_PATH?.trim();
  return createPartitionedEventPipeline({
    runOcr: tesseractPath ? createTesseractFrameOcr({ executablePath: tesseractPath }) : undefined,
    understandLocal: createLocalEventUnderstandingService({ resolveConnection: () => connection }),
    understandGlobal: createGlobalUnderstandingService({ resolveConnection: () => connection }),
  });
}
