import type {
  VideoAnalysisBundle,
  StoredVideoAnalysisBundle,
  VideoClassification,
} from "./types";
import { attachVideoOpsJobRecords } from "./job-store";
import {
  readJsonRecordFile,
  removeJsonRecordFile,
  videoOpsStorePath,
  writeJsonRecordFile,
} from "./persistence";
import type {
  VideoAnalysisPartition,
  VideoAnalysisQuality,
  VideoAnalysisStageCosts,
  VideoEventCandidate,
  VideoEventFrameReference,
  VideoGlobalUnderstanding,
  VideoLocalEventObservation,
  VideoSemanticSegment,
  VideoTranscriptQuality,
  VideoTranscriptSegment,
} from "./analysis-types";
import { recordVideoAuditEventSafe } from "./audit/store";

const bundles = new Map<string, StoredVideoAnalysisBundle>();
const STORE_PATH = videoOpsStorePath("analysis-bundles.json");
const DEFAULT_PIPELINE_VERSION = "videoops.analysis.v1";
const DEFAULT_POLICY_VERSION = "videoops.analysis-policy.v1";
let loaded = false;

function nowIso() {
  return new Date().toISOString();
}

function makeId() {
  return `video_analysis_${Math.random().toString(36).slice(2, 10)}`;
}

function cloneBundle(bundle: StoredVideoAnalysisBundle): StoredVideoAnalysisBundle {
  return structuredClone(bundle);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isNonEmptyStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isNonEmptyString);
}

function isBoundedScore(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

function hasValidEventRange(value: Record<string, unknown>) {
  return (
    isFiniteNumber(value.startMs) &&
    isFiniteNumber(value.peakMs) &&
    isFiniteNumber(value.endMs) &&
    value.startMs < value.endMs &&
    value.startMs <= value.peakMs &&
    value.peakMs <= value.endMs
  );
}

function isVideoAnalysisPartition(value: unknown): value is VideoAnalysisPartition {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isFiniteNumber(value.startMs) &&
    isFiniteNumber(value.endMs) &&
    value.startMs < value.endMs &&
    isFiniteNumber(value.overlapBeforeMs) &&
    value.overlapBeforeMs >= 0 &&
    isFiniteNumber(value.overlapAfterMs) &&
    value.overlapAfterMs >= 0 &&
    (value.status === "pending" ||
      value.status === "running" ||
      value.status === "completed" ||
      value.status === "failed")
  );
}

function isVideoFrameCandidateReason(value: unknown) {
  return (
    value === "uniform" ||
    value === "scene" ||
    value === "motion" ||
    value === "ocr" ||
    value === "audio" ||
    value === "asr_keyword"
  );
}

function isVideoFrameCandidateScores(value: unknown) {
  return (
    isRecord(value) &&
    Object.values(value).every(isBoundedScore) &&
    Object.keys(value).every(
      (key) =>
        key === "scene" ||
        key === "perceptualChange" ||
        key === "motion" ||
        key === "ocrChange" ||
        key === "audio" ||
        key === "quality",
    )
  );
}

function isVideoEventCandidate(value: unknown): value is VideoEventCandidate {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.partitionId) &&
    hasValidEventRange(value) &&
    isBoundedScore(value.score) &&
    isVideoFrameCandidateScores(value.signalScores) &&
    Array.isArray(value.reasons) &&
    value.reasons.every(isVideoFrameCandidateReason) &&
    isNonEmptyStringArray(value.evidenceIds) &&
    value.evidenceIds.length > 0
  );
}

function isVideoEventFrameReference(value: unknown): value is VideoEventFrameReference {
  return (
    isRecord(value) &&
    isFiniteNumber(value.timestampMs) &&
    (value.role === "before" ||
      value.role === "start" ||
      value.role === "peak" ||
      value.role === "after" ||
      value.role === "confirmation") &&
    isNonEmptyStringArray(value.evidenceIds) &&
    value.evidenceIds.length > 0 &&
    (value.frameHash === undefined || isNonEmptyString(value.frameHash)) &&
    (value.cacheKey === undefined || isNonEmptyString(value.cacheKey))
  );
}

function isVideoLocalEventObservation(value: unknown): value is VideoLocalEventObservation {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.eventCandidateId) &&
    isNonEmptyString(value.partitionId) &&
    hasValidEventRange(value) &&
    typeof value.subject === "string" &&
    typeof value.action === "string" &&
    typeof value.result === "string" &&
    isNonEmptyStringArray(value.evidenceIds) &&
    value.evidenceIds.length > 0 &&
    Array.isArray(value.frameReferences) &&
    value.frameReferences.every(isVideoEventFrameReference) &&
    isBoundedScore(value.confidence) &&
    isStringArray(value.uncertainty) &&
    (value.eventType === undefined || typeof value.eventType === "string") &&
    (value.valueDimensions === undefined || isStringArray(value.valueDimensions)) &&
    (value.recommendedUses === undefined || isSemanticRecommendedUses(value.recommendedUses)) &&
    (value.avoidReasons === undefined || isStringArray(value.avoidReasons)) &&
    isOptionalSegmentIntelligence(value)
  );
}

function isVideoGlobalUnderstanding(value: unknown): value is VideoGlobalUnderstanding {
  return (
    isRecord(value) &&
    (value.status === "completed" || value.status === "needs_review") &&
    typeof value.theme === "string" &&
    isStringArray(value.contentStructure) &&
    isStringArray(value.entities) &&
    isNonEmptyStringArray(value.keyEventIds) &&
    value.keyEventIds.length > 0 &&
    (value.climaxEventId === undefined || isNonEmptyString(value.climaxEventId)) &&
    (value.ending === undefined || typeof value.ending === "string") &&
    isStringArray(value.valueOpportunities) &&
    isStringArray(value.missingContext) &&
    isStringArray(value.risks) &&
    isNonEmptyStringArray(value.evidenceIds) &&
    value.evidenceIds.length > 0 &&
    isBoundedScore(value.confidence)
  );
}

function hasValidEventAnalysisFields(value: VideoAnalysisBundle) {
  return (
    (value.analysisPartitions === undefined || value.analysisPartitions.every(isVideoAnalysisPartition)) &&
    (value.eventCandidates === undefined || value.eventCandidates.every(isVideoEventCandidate)) &&
    (value.localEventObservations === undefined ||
      value.localEventObservations.every(isVideoLocalEventObservation)) &&
    (value.globalUnderstanding === undefined || isVideoGlobalUnderstanding(value.globalUnderstanding))
  );
}

function isSemanticRecommendedUses(value: unknown) {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item === "hook" ||
        item === "context" ||
        item === "proof" ||
        item === "payoff" ||
        item === "transition",
    )
  );
}

function isSemanticEvidenceKinds(value: unknown) {
  return (
    Array.isArray(value) &&
    value.every(
      (item) => item === "transcript" || item === "asr" || item === "frameOcr" || item === "visual",
    )
  );
}

function isUseScores(value: unknown) {
  if (!isRecord(value)) return false;
  return ["highlight", "hook", "proof", "payoff", "conversion", "context"]
    .every((key) => isBoundedScore(value[key]));
}

function isOptionalSegmentIntelligence(value: Record<string, unknown>) {
  return (
    (value.contentTags === undefined || isStringArray(value.contentTags)) &&
    (value.eventTags === undefined || isStringArray(value.eventTags)) &&
    (value.emotionTags === undefined || isStringArray(value.emotionTags)) &&
    (value.operationalTags === undefined || isStringArray(value.operationalTags)) &&
    (value.useScores === undefined || isUseScores(value.useScores)) &&
    (value.bestUse === undefined || typeof value.bestUse === "string") &&
    (value.notGoodFor === undefined || isStringArray(value.notGoodFor)) &&
    (value.editHint === undefined || typeof value.editHint === "string")
  );
}

function isVideoTranscriptSegment(value: unknown): value is VideoTranscriptSegment {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    isFiniteNumber(value.startMs) &&
    isFiniteNumber(value.endMs) &&
    typeof value.text === "string" &&
    (value.speaker === undefined || typeof value.speaker === "string") &&
    (value.confidence === undefined || isFiniteNumber(value.confidence)) &&
    (value.source === undefined || value.source === "transcript" || value.source === "asr" || value.source === "ocr" || value.source === "derived")
  );
}

function isVideoTranscriptQuality(value: unknown): value is VideoTranscriptQuality {
  return (
    isRecord(value) &&
    isFiniteNumber(value.score) &&
    typeof value.label === "string" &&
    isFiniteNumber(value.subtitleCoverage) &&
    isStringArray(value.issueFlags) &&
    (value.provider === undefined || typeof value.provider === "string") &&
    (value.trackKind === undefined ||
      value.trackKind === "manual" ||
      value.trackKind === "auto" ||
      value.trackKind === "asr") &&
    (value.language === undefined || typeof value.language === "string") &&
    (value.coverageRatio === undefined || isFiniteNumber(value.coverageRatio)) &&
    (value.timestampPrecision === undefined ||
      value.timestampPrecision === "none" ||
      value.timestampPrecision === "segment" ||
      value.timestampPrecision === "word" ||
      value.timestampPrecision === "frame") &&
    (value.gapRanges === undefined ||
      (Array.isArray(value.gapRanges) &&
        value.gapRanges.every(
          (range) =>
            isRecord(range) &&
            isFiniteNumber(range.startMs) &&
            isFiniteNumber(range.endMs) &&
            (range.reason === undefined || typeof range.reason === "string"),
        )))
  );
}

function isVideoSemanticSegment(value: unknown): value is VideoSemanticSegment {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    isFiniteNumber(value.startMs) &&
    isFiniteNumber(value.endMs) &&
    typeof value.summary === "string" &&
    isStringArray(value.evidenceIds) &&
    (value.label === undefined || typeof value.label === "string") &&
    (value.eventType === undefined || typeof value.eventType === "string") &&
    (value.entities === undefined || isStringArray(value.entities)) &&
    (value.outcome === undefined || typeof value.outcome === "string") &&
    (value.valueDimensions === undefined || isStringArray(value.valueDimensions)) &&
    (value.recommendedUses === undefined || isSemanticRecommendedUses(value.recommendedUses)) &&
    (value.avoidReasons === undefined || isStringArray(value.avoidReasons)) &&
    (value.confidence === undefined ||
      (isFiniteNumber(value.confidence) && value.confidence >= 0 && value.confidence <= 1)) &&
    (value.evidenceKinds === undefined || isSemanticEvidenceKinds(value.evidenceKinds)) &&
    isOptionalSegmentIntelligence(value)
  );
}

function isVideoAnalysisQuality(value: unknown): value is VideoAnalysisQuality {
  return (
    isRecord(value) &&
    isFiniteNumber(value.score) &&
    isFiniteNumber(value.confidence) &&
    typeof value.label === "string"
  );
}

function isStageMetrics(value: unknown) {
  return (
    isRecord(value) &&
    (value.status === "pending" ||
      value.status === "running" ||
      value.status === "completed" ||
      value.status === "skipped" ||
      value.status === "degraded" ||
      value.status === "failed") &&
    isFiniteNumber(value.inputSize) &&
    typeof value.cacheHit === "boolean" &&
    isFiniteNumber(value.costUnits) &&
    (value.reason === undefined || typeof value.reason === "string") &&
    (value.provider === undefined || typeof value.provider === "string") &&
    (value.providerVersion === undefined || typeof value.providerVersion === "string")
  );
}

function isStoredVideoAnalysisBundle(value: unknown): value is StoredVideoAnalysisBundle {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.assetId === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.pipelineVersion === "string" &&
    typeof value.analysisPolicyVersion === "string" &&
    isFiniteNumber(value.version) &&
    isRecord(value.metadata) &&
    Array.isArray(value.signals) &&
    isRecord(value.classification) &&
    typeof value.classification.contentType === "string" &&
    isFiniteNumber(value.classification.confidence) &&
    isStringArray(value.classification.reasons) &&
    isStringArray(value.riskSignals) &&
    isRecord(value.providerVersions) &&
    Object.values(value.providerVersions).every((item) => typeof item === "string") &&
    isRecord(value.technicalMetadata) &&
    Array.isArray(value.transcriptSegments) &&
    value.transcriptSegments.every(isVideoTranscriptSegment) &&
    isVideoTranscriptQuality(value.transcriptQuality) &&
    Array.isArray(value.semanticSegments) &&
    value.semanticSegments.every(isVideoSemanticSegment) &&
    Array.isArray(value.classificationCandidates) &&
    value.classificationCandidates.every(
      (candidate) =>
        isRecord(candidate) &&
        typeof candidate.contentType === "string" &&
        isFiniteNumber(candidate.confidence) &&
        isStringArray(candidate.reasons) &&
        (candidate.objective === undefined || typeof candidate.objective === "string") &&
        (candidate.selectedProfileId === undefined || typeof candidate.selectedProfileId === "string"),
    ) &&
    Array.isArray(value.entityCandidates) &&
    value.entityCandidates.every(
      (candidate) =>
        isRecord(candidate) &&
        typeof candidate.id === "string" &&
        typeof candidate.label === "string" &&
        typeof candidate.entityType === "string" &&
        isFiniteNumber(candidate.confidence) &&
        isStringArray(candidate.mentions),
    ) &&
    isStringArray(value.evidenceIds) &&
    (value.analysisPartitions === undefined ||
      (Array.isArray(value.analysisPartitions) && value.analysisPartitions.every(isVideoAnalysisPartition))) &&
    (value.eventCandidates === undefined ||
      (Array.isArray(value.eventCandidates) && value.eventCandidates.every(isVideoEventCandidate))) &&
    (value.localEventObservations === undefined ||
      (Array.isArray(value.localEventObservations) &&
        value.localEventObservations.every(isVideoLocalEventObservation))) &&
    (value.globalUnderstanding === undefined || isVideoGlobalUnderstanding(value.globalUnderstanding)) &&
    isVideoAnalysisQuality(value.quality) &&
    isStringArray(value.degradedReasons) &&
    isRecord(value.stageCosts) &&
    Object.values(value.stageCosts).every(isStageMetrics) &&
    isFiniteNumber(value.totalCostUnits) &&
    (value.transcriptText === undefined || typeof value.transcriptText === "string") &&
    (value.ocrText === undefined || isStringArray(value.ocrText)) &&
    (value.visualSummary === undefined || typeof value.visualSummary === "string")
  );
}

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  const records = readJsonRecordFile<unknown>(STORE_PATH);
  for (const bundle of Object.values(records)) {
    if (!isStoredVideoAnalysisBundle(bundle)) {
      continue;
    }
    bundles.set(bundle.id, cloneBundle(bundle));
  }
}

function persist() {
  writeJsonRecordFile(STORE_PATH, Object.fromEntries([...bundles.entries()].map(([id, bundle]) => [id, cloneBundle(bundle)])));
}

function makeUniqueId(preferredId?: string) {
  const trimmed = preferredId?.trim();
  const initial = trimmed && !bundles.has(trimmed) ? trimmed : makeId();
  let candidate = initial;
  while (bundles.has(candidate)) {
    candidate = makeId();
  }
  return candidate;
}

function getNextVersion(assetId: string) {
  const versions = [...bundles.values()]
    .filter((bundle) => bundle.assetId === assetId)
    .map((bundle) => bundle.version);
  return (versions.length > 0 ? Math.max(...versions) : 0) + 1;
}

function countTextUnits(value?: string) {
  return value?.trim().length ?? 0;
}

function countListUnits(value?: string[]) {
  return value?.reduce((total, item) => total + countTextUnits(item), 0) ?? 0;
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

function transcriptQualityFromBundle(bundle: VideoAnalysisBundle): VideoTranscriptQuality {
  if (!bundle.transcriptText?.trim()) {
    return {
      score: 0,
      label: "missing",
      subtitleCoverage: 0,
      coverageRatio: 0,
      timestampPrecision: "none",
      issueFlags: ["missing_transcript"],
    };
  }

  const hasTimedSegments = Array.isArray(bundle.transcriptSegments) && bundle.transcriptSegments.length > 0;
  const durationMs = bundle.metadata.durationMs ?? 0;
  const coveredDurationMs = hasTimedSegments
    ? bundle.transcriptSegments!.reduce((total, segment) => total + Math.max(0, segment.endMs - segment.startMs), 0)
    : 0;
  const coverageRatio = hasTimedSegments && durationMs > 0 ? clamp01(coveredDurationMs / durationMs) : 0;
  const transcriptLength = bundle.transcriptText.trim().length;
  const score = transcriptLength >= 120 ? 0.9 : transcriptLength >= 60 ? 0.78 : 0.64;
  return {
    score,
    label: hasTimedSegments ? (score >= 0.88 ? "excellent" : score >= 0.76 ? "good" : "fair") : "fair",
    subtitleCoverage: coverageRatio,
    coverageRatio,
    timestampPrecision: hasTimedSegments ? "segment" : "none",
    issueFlags: hasTimedSegments ? [] : ["missing_timestamps"],
  };
}

function qualityFromClassification(
  classification: VideoClassification,
  transcriptQuality: VideoTranscriptQuality,
  degradedReasons: string[],
): VideoAnalysisQuality {
  const baseScore = clamp01(classification.confidence * 0.7 + transcriptQuality.score * 0.3);
  const adjustedScore = degradedReasons.length > 0 ? Math.max(0, baseScore - degradedReasons.length * 0.08) : baseScore;

  return {
    score: adjustedScore,
    confidence: classification.confidence,
    label:
      adjustedScore >= 0.88 ? "excellent" : adjustedScore >= 0.72 ? "good" : adjustedScore >= 0.56 ? "fair" : "poor",
  };
}

function deriveDegradedReasons(bundle: VideoAnalysisBundle) {
  const reasons = [...(bundle.degradedReasons ?? [])];

  if (!bundle.transcriptText?.trim()) {
    reasons.push("missing_transcript");
  } else if (!bundle.transcriptSegments?.length) {
    reasons.push("missing_transcript_timestamps");
  }
  if (bundle.signals.length === 0) {
    reasons.push("missing_signals");
  }
  if (!bundle.visualSummary?.trim() && (!bundle.ocrText || bundle.ocrText.length === 0)) {
    reasons.push("limited_visual_context");
  }

  return [...new Set(reasons)];
}

function buildTranscriptSegments(bundle: VideoAnalysisBundle): VideoTranscriptSegment[] {
  if (bundle.transcriptSegments?.length) {
    return structuredClone(bundle.transcriptSegments);
  }
  return [];
}

function buildSemanticSegments(bundle: VideoAnalysisBundle): VideoSemanticSegment[] {
  if (bundle.semanticSegments?.length) {
    return structuredClone(bundle.semanticSegments);
  }
  return [];
}

function cloneNonEmptyStrings(values: [string, ...string[]]): [string, ...string[]] {
  return [values[0], ...values.slice(1)];
}

function normalizeFrameReference(frame: VideoEventFrameReference): VideoEventFrameReference {
  return {
    timestampMs: frame.timestampMs,
    role: frame.role,
    evidenceIds: cloneNonEmptyStrings(frame.evidenceIds),
    ...(frame.frameHash === undefined ? {} : { frameHash: frame.frameHash }),
    ...(frame.cacheKey === undefined ? {} : { cacheKey: frame.cacheKey }),
  };
}

function normalizeEventObservation(observation: VideoLocalEventObservation): VideoLocalEventObservation {
  return {
    id: observation.id,
    eventCandidateId: observation.eventCandidateId,
    partitionId: observation.partitionId,
    startMs: observation.startMs,
    peakMs: observation.peakMs,
    endMs: observation.endMs,
    subject: observation.subject,
    action: observation.action,
    result: observation.result,
    evidenceIds: cloneNonEmptyStrings(observation.evidenceIds),
    frameReferences: observation.frameReferences.map(normalizeFrameReference),
    confidence: observation.confidence,
    uncertainty: [...observation.uncertainty],
    ...(observation.eventType === undefined ? {} : { eventType: observation.eventType }),
    ...(observation.valueDimensions === undefined
      ? {}
      : { valueDimensions: [...observation.valueDimensions] }),
    ...(observation.recommendedUses === undefined
      ? {}
      : { recommendedUses: [...observation.recommendedUses] }),
    ...(observation.avoidReasons === undefined ? {} : { avoidReasons: [...observation.avoidReasons] }),
    ...(observation.contentTags === undefined ? {} : { contentTags: [...observation.contentTags] }),
    ...(observation.eventTags === undefined ? {} : { eventTags: [...observation.eventTags] }),
    ...(observation.emotionTags === undefined ? {} : { emotionTags: [...observation.emotionTags] }),
    ...(observation.operationalTags === undefined ? {} : { operationalTags: [...observation.operationalTags] }),
    ...(observation.useScores === undefined ? {} : { useScores: { ...observation.useScores } }),
    ...(observation.bestUse === undefined ? {} : { bestUse: observation.bestUse }),
    ...(observation.notGoodFor === undefined ? {} : { notGoodFor: [...observation.notGoodFor] }),
    ...(observation.editHint === undefined ? {} : { editHint: observation.editHint }),
  };
}

function normalizeGlobalUnderstanding(understanding: VideoGlobalUnderstanding): VideoGlobalUnderstanding {
  return {
    status: understanding.status,
    theme: understanding.theme,
    contentStructure: [...understanding.contentStructure],
    entities: [...understanding.entities],
    keyEventIds: cloneNonEmptyStrings(understanding.keyEventIds),
    ...(understanding.climaxEventId === undefined ? {} : { climaxEventId: understanding.climaxEventId }),
    ...(understanding.ending === undefined ? {} : { ending: understanding.ending }),
    valueOpportunities: [...understanding.valueOpportunities],
    missingContext: [...understanding.missingContext],
    risks: [...understanding.risks],
    evidenceIds: cloneNonEmptyStrings(understanding.evidenceIds),
    confidence: understanding.confidence,
  };
}

function buildStageCosts(bundle: VideoAnalysisBundle): VideoAnalysisStageCosts {
  const existing = structuredClone(bundle.stageCosts ?? {});

  return {
    ...existing,
    transcript: existing.transcript ?? {
      status: bundle.transcriptText?.trim() ? "completed" : "skipped",
      reason: bundle.transcriptText?.trim() ? undefined : "No transcript text was provided.",
      inputSize: countTextUnits(bundle.transcriptText),
      cacheHit: false,
      costUnits: 0,
    },
    ocr: existing.ocr ?? {
      status: bundle.ocrText?.length ? "completed" : "skipped",
      reason: bundle.ocrText?.length ? undefined : "No OCR text was provided.",
      inputSize: countListUnits(bundle.ocrText),
      cacheHit: false,
      costUnits: 0,
    },
    visual: existing.visual ?? {
      status: bundle.visualSummary?.trim() ? "completed" : "skipped",
      reason: bundle.visualSummary?.trim() ? undefined : "No visual summary was provided.",
      inputSize: countTextUnits(bundle.visualSummary),
      cacheHit: false,
      costUnits: 0,
    },
    signals: existing.signals ?? {
      status: bundle.signals.length > 0 ? "completed" : "skipped",
      reason: bundle.signals.length > 0 ? undefined : "No analysis signals were generated.",
      inputSize: bundle.signals.length,
      cacheHit: false,
      costUnits: 0,
    },
    classification: existing.classification ?? {
      status: "completed",
      inputSize:
        countTextUnits(bundle.metadata.title) +
        countTextUnits(bundle.metadata.description) +
        countTextUnits(bundle.transcriptText) +
        countListUnits(bundle.ocrText),
      cacheHit: false,
      costUnits: 0,
    },
    semantics: existing.semantics ?? {
      status: bundle.semanticSegments?.length ? "completed" : "skipped",
      reason: bundle.semanticSegments?.length ? undefined : "No semantic segments were provided.",
      inputSize: countTextUnits(bundle.visualSummary),
      cacheHit: false,
      costUnits: 0,
    },
    entities: existing.entities ?? {
      status: bundle.entityCandidates?.length ? "completed" : "skipped",
      reason: bundle.entityCandidates?.length ? undefined : "No entities were extracted.",
      inputSize: bundle.entityCandidates?.length ?? 0,
      cacheHit: false,
      costUnits: 0,
    },
    risk: existing.risk ?? {
      status: bundle.riskSignals.length > 0 ? "completed" : "skipped",
      reason: bundle.riskSignals.length > 0 ? undefined : "No risk signals were detected.",
      inputSize: bundle.riskSignals.length,
      cacheHit: false,
      costUnits: 0,
    },
  };
}

function normalizeBundle(
  input: VideoAnalysisBundle,
  identity?: Pick<StoredVideoAnalysisBundle, "id" | "version" | "createdAt">,
): StoredVideoAnalysisBundle {
  const id = identity?.id ?? makeUniqueId(input.id);
  const version = identity?.version ?? getNextVersion(input.assetId);
  const transcriptSegments = buildTranscriptSegments(input);
  const transcriptQuality = input.transcriptQuality
    ? structuredClone(input.transcriptQuality)
    : transcriptQualityFromBundle(input);
  const evidenceIds = input.evidenceIds ? [...input.evidenceIds] : [];
  const semanticSegments = buildSemanticSegments(input);
  const degradedReasons = deriveDegradedReasons(input);
  const quality = input.quality
    ? structuredClone(input.quality)
    : qualityFromClassification(input.classification, transcriptQuality, degradedReasons);
  const stageCosts = buildStageCosts(input);
  const totalCostUnits = input.totalCostUnits ?? Object.values(stageCosts).reduce((total, stage) => total + stage.costUnits, 0);

  return {
    ...structuredClone(input),
    id,
    version,
    pipelineVersion: input.pipelineVersion ?? DEFAULT_PIPELINE_VERSION,
    providerVersions: { ...(input.providerVersions ?? {}) },
    technicalMetadata: structuredClone(
      input.technicalMetadata ?? {
        transcriptSegmentCount: transcriptSegments.length,
        signalCount: input.signals.length,
        hasVisualSummary: Boolean(input.visualSummary?.trim()),
        hasOcrText: Boolean(input.ocrText?.length),
      },
    ),
    transcriptSegments,
    transcriptQuality,
    semanticSegments,
    analysisPartitions: input.analysisPartitions?.map((partition) => ({ ...partition })),
    eventCandidates: input.eventCandidates?.map((candidate) => ({
      ...candidate,
      signalScores: { ...candidate.signalScores },
      reasons: [...candidate.reasons],
      evidenceIds: cloneNonEmptyStrings(candidate.evidenceIds),
    })),
    localEventObservations: input.localEventObservations?.map(normalizeEventObservation),
    globalUnderstanding: input.globalUnderstanding
      ? normalizeGlobalUnderstanding(input.globalUnderstanding)
      : undefined,
    classificationCandidates:
      input.classificationCandidates?.map((candidate) => structuredClone(candidate)) ?? [structuredClone(input.classification)],
    entityCandidates: input.entityCandidates?.map((candidate) => structuredClone(candidate)) ?? [],
    evidenceIds,
    quality,
    degradedReasons,
    analysisPolicyVersion: input.analysisPolicyVersion ?? DEFAULT_POLICY_VERSION,
    stageCosts,
    totalCostUnits,
    createdAt: identity?.createdAt ?? (input.createdAt || nowIso()),
  };
}

export function saveVideoAnalysisCheckpoint(bundle: VideoAnalysisBundle, checkpointId?: string) {
  ensureLoaded();
  if (!hasValidEventAnalysisFields(bundle)) {
    throw new Error("Invalid video analysis bundle");
  }
  const existing = checkpointId ? bundles.get(checkpointId) : undefined;
  if (checkpointId && !existing) {
    throw new Error("Missing video analysis checkpoint");
  }
  if (existing && existing.assetId !== bundle.assetId) {
    throw new Error("Video analysis checkpoint asset mismatch");
  }
  const normalized = normalizeBundle(bundle, existing && {
    id: existing.id,
    version: existing.version,
    createdAt: existing.createdAt,
  });
  if (!isStoredVideoAnalysisBundle(normalized)) {
    throw new Error("Invalid video analysis bundle");
  }
  bundles.set(normalized.id, cloneBundle(normalized));
  persist();
  return cloneBundle(normalized);
}

export function saveVideoAnalysisBundle(
  bundle: VideoAnalysisBundle,
  options: { jobId?: string; checkpointId?: string } = {},
) {
  ensureLoaded();
  if (!hasValidEventAnalysisFields(bundle)) {
    throw new Error("Invalid video analysis bundle");
  }
  const checkpoint = options.checkpointId ? bundles.get(options.checkpointId) : undefined;
  if (options.checkpointId && !checkpoint) {
    throw new Error("Missing video analysis checkpoint");
  }
  if (checkpoint && checkpoint.assetId !== bundle.assetId) {
    throw new Error("Video analysis checkpoint asset mismatch");
  }
  const normalized = normalizeBundle(bundle, checkpoint && {
    id: makeUniqueId(bundle.id === checkpoint.id ? undefined : bundle.id),
    version: checkpoint.version,
    createdAt: bundle.createdAt || nowIso(),
  });
  if (!isStoredVideoAnalysisBundle(normalized)) {
    throw new Error("Invalid video analysis bundle");
  }
  if (checkpoint) bundles.delete(checkpoint.id);
  bundles.set(normalized.id, cloneBundle(normalized));
  persist();

  if (options.jobId) {
    attachVideoOpsJobRecords(options.jobId, {
      analysisBundleIds: [normalized.id],
      status: "analyzed",
    });
  }

  recordVideoAuditEventSafe({
    action: "analysis.completed",
    status: normalized.degradedReasons.length ? "degraded" : "succeeded",
    jobId: options.jobId,
    assetId: normalized.assetId,
    analysisId: normalized.id,
    provider: Object.values(normalized.providerVersions)[0],
    fallback: normalized.degradedReasons.length ? "partial_pipeline" : undefined,
    metadata: { quality: normalized.quality.label, costUnits: normalized.totalCostUnits, degradedReasons: normalized.degradedReasons },
  });

  return cloneBundle(normalized);
}

export function getStoredVideoAnalysisBundle(id: string) {
  ensureLoaded();
  const bundle = bundles.get(id);
  return bundle ? cloneBundle(bundle) : null;
}

export function getLatestVideoAnalysisBundleForAsset(assetId: string) {
  ensureLoaded();
  const latest = [...bundles.values()]
    .filter((bundle) => bundle.assetId === assetId)
    .sort((a, b) => b.version - a.version || b.createdAt.localeCompare(a.createdAt))[0];

  return latest ? cloneBundle(latest) : null;
}

export function listStoredVideoAnalysisBundles(filter: { assetId?: string } = {}) {
  ensureLoaded();
  return [...bundles.values()]
    .filter((bundle) => !filter.assetId || bundle.assetId === filter.assetId)
    .sort((a, b) => b.version - a.version || b.createdAt.localeCompare(a.createdAt))
    .map(cloneBundle);
}

export function __clearVideoAnalysisMemoryForTests() {
  bundles.clear();
  loaded = false;
}

export function __resetVideoAnalysisStoreForTests() {
  bundles.clear();
  loaded = true;
  removeJsonRecordFile(STORE_PATH);
}
