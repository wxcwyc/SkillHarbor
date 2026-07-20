import type { VideoAnalysisBundle } from "../types";
import type { VideoPortrait, VideoPortraitValue } from "./types";

function portraitId() {
  return `video_portrait_${Math.random().toString(36).slice(2, 10)}`;
}

function valuesForSignal(kind: VideoAnalysisBundle["signals"][number]["kind"]): VideoPortraitValue[] {
  if (kind === "transcript" || kind === "frameOcr") return ["knowledge", "practical"];
  if (kind === "audioPeak" || kind === "emotion") return ["emotion", "entertainment"];
  return ["entertainment"];
}

const SEMANTIC_SIGNAL_KINDS = new Set(["transcript", "frameOcr", "metadata", "emotion", "commentsHeat", "manualMarker"]);

export function buildVideoPortrait(input: {
  jobId: string;
  version: number;
  bundle: VideoAnalysisBundle;
  userContext?: { entityLabel?: string; backgroundText?: string; trustedText?: string };
}): VideoPortrait {
  const { bundle } = input;
  const contextEvidenceIds = [
    bundle.transcriptText?.trim() ? `${bundle.assetId}:transcriptText` : null,
    bundle.ocrText?.some((text) => text.trim()) ? `${bundle.assetId}:ocrText` : null,
    bundle.visualSummary?.trim() ? `${bundle.assetId}:visualSummary` : null,
  ].filter((id): id is string => Boolean(id));
  const timelineUnits = bundle.signals.flatMap((signal, index) => {
    const directSemanticEvidence = SEMANTIC_SIGNAL_KINDS.has(signal.kind) && Boolean(signal.text?.trim() || signal.labels?.length);
    const contextBackedWindow = contextEvidenceIds.length > 0 && Boolean(signal.text?.trim());
    if (!directSemanticEvidence && !contextBackedWindow) return [];
    const evidenceId = `${bundle.assetId}:signal:${index}`;
    return [{
      id: `${bundle.assetId}:unit:${index}`,
      sourceAssetId: bundle.assetId,
      startMs: signal.startMs,
      endMs: signal.endMs,
      role: signal.kind,
      summary: signal.text?.trim() || signal.labels?.join(" / ") || `${signal.kind} 信号`,
      valueSignals: valuesForSignal(signal.kind),
      riskSignals: [],
      evidenceIds: [evidenceId, ...contextEvidenceIds],
    }];
  });
  const evidenceIds = timelineUnits.flatMap((unit) => unit.evidenceIds);
  const degradedReasons = timelineUnits.length === 0
    ? (["needs_review", "no_semantic_evidence", "no_timeline_evidence"] as const)
    : [];
  const valueMap = { knowledge: 0, emotion: 0, entertainment: 0, practical: 0, commercial: 0 };
  for (const unit of timelineUnits) {
    for (const value of unit.valueSignals) valueMap[value] = Math.min(1, valueMap[value] + 0.25);
  }
  return {
    id: portraitId(),
    jobId: input.jobId,
    version: input.version,
    status: "needs_confirmation",
    sourceAssetIds: [bundle.assetId],
    analysisBundleIds: [bundle.assetId],
    evidenceIds,
    contentType: bundle.classification.contentType,
    summary: input.userContext?.backgroundText?.trim()
      || bundle.visualSummary?.trim()
      || bundle.transcriptText?.trim().slice(0, 240)
      || bundle.metadata.title
      || "待用户补充视频摘要",
    timelineUnits,
    valueMap,
    clipOpportunities: timelineUnits
      .map((unit) => {
        const signalIndex = Number(unit.id.slice(unit.id.lastIndexOf(":") + 1));
        return {
        timelineUnitId: unit.id,
        reason: unit.summary,
        score: bundle.signals[signalIndex]?.score ?? 0,
        evidenceIds: unit.evidenceIds,
        };
      })
      .filter((opportunity) => opportunity.score >= 0.65),
    integrityConstraints: bundle.transcriptText ? ["保留语义完整的对白或句子"] : [],
    riskBoundaries: [...bundle.riskSignals],
    quality: timelineUnits.length ? Math.min(1, 0.5 + bundle.classification.confidence * 0.4) : 0.25,
    degradedReasons: [...degradedReasons],
    missingContext: timelineUnits.length ? [] : ["缺少可定位的字幕、OCR、视觉摘要或用户确认语义证据"],
    createdAt: new Date().toISOString(),
  };
}
