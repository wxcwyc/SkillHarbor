import { getVideoAsset } from "./asset-store";
import { classifyVideoContent } from "./classifier";
import { resolveContentProfile } from "./content-profiles";
import { extractAudioSignals, type AudioAnalyzer } from "../youtube/highlights/signals/audio";
import { extractSceneChangeSignals, type SceneDetector } from "../youtube/highlights/signals/scene-change";
import {
  analyzeFfprobeMetadata,
  createFfmpegSceneDetector,
} from "../youtube/highlights/signals/ffmpeg";
import type { HighlightSignal } from "../youtube/highlights/signals/types";
import type { VideoAnalysisBundle } from "./types";
import { extractWindowedAudioSignals } from "./analysis/audio-timeline";

type AnalyzeOptions = {
  transcriptText?: string;
  ocrText?: string[];
  visualSummary?: string;
  audioAnalyzer?: AudioAnalyzer;
  sceneDetector?: SceneDetector;
};

async function collectLocalMediaSignals(params: {
  storagePath?: string;
  audioAnalyzer?: AudioAnalyzer;
  sceneDetector?: SceneDetector;
  durationMs?: number;
}) {
  const signals: HighlightSignal[] = [];
  const sceneDetector = params.sceneDetector ?? (params.storagePath ? createFfmpegSceneDetector(params.storagePath) : undefined);

  const [audio, scenes] = await Promise.all([
    (params.audioAnalyzer
      ? extractAudioSignals({ analyzer: params.audioAnalyzer })
      : params.storagePath
        ? extractWindowedAudioSignals(params.storagePath, params.durationMs)
        : extractAudioSignals()
    ).catch(() => ({ available: false as const })),
    extractSceneChangeSignals({ detector: sceneDetector }).catch(() => ({ available: false as const })),
  ]);

  if (audio.available) {
    signals.push(...audio.signals);
  }
  if (scenes.available) {
    signals.push(...scenes.signals);
  }

  return signals;
}

function collectTextSignals(params: {
  durationMs: number;
  transcriptText?: string;
  ocrText?: string[];
  visualSummary?: string;
}) {
  const signals: HighlightSignal[] = [];
  const durationMs = Math.max(1_000, params.durationMs);

  if (params.transcriptText?.trim()) {
    signals.push({
      kind: "transcript",
      startMs: 0,
      endMs: durationMs,
      score: 0.7,
      text: params.transcriptText.trim(),
      labels: params.transcriptText.split(/[，,、\s]+/).map((term) => term.trim()).filter(Boolean).slice(0, 16),
      evidence: { source: "transcriptText" },
    });
  }

  const ocrItems = params.ocrText?.map((text) => text.trim()).filter(Boolean) ?? [];
  const stepMs = ocrItems.length > 0 ? Math.floor(durationMs / (ocrItems.length + 1)) : 0;
  for (const [index, text] of ocrItems.entries()) {
    const timestampMs = Math.max(0, stepMs * (index + 1));
    signals.push({
      kind: "frameOcr",
      startMs: timestampMs,
      endMs: Math.min(durationMs, timestampMs + 2_000),
      score: 0.72,
      text,
      labels: text.split(/[，,、\s]+/).map((term) => term.trim()).filter(Boolean).slice(0, 12),
      evidence: { source: "ocrText", index },
    });
  }

  if (params.visualSummary?.trim()) {
    signals.push({
      kind: "metadata",
      startMs: 0,
      endMs: durationMs,
      score: 0.62,
      text: params.visualSummary.trim(),
      labels: params.visualSummary.split(/[，,、\s]+/).map((term) => term.trim()).filter(Boolean).slice(0, 16),
      evidence: { source: "visualSummary" },
    });
  }

  return signals;
}

export async function analyzeVideoAsset(
  assetId: string,
  options: AnalyzeOptions = {}
): Promise<VideoAnalysisBundle> {
  const asset = getVideoAsset(assetId);
  if (!asset) {
    throw new Error("Missing video asset");
  }

  const detectedClassification = classifyVideoContent({
    title: asset.title,
    description: asset.description,
    transcriptText: options.transcriptText,
    ocrText: options.ocrText,
  });
  const selectedProfile = asset.contentType ? resolveContentProfile(asset.contentType) : undefined;
  const classification = asset.contentType
    ? {
        ...detectedClassification,
        contentType: asset.contentType,
        confidence: Math.max(detectedClassification.confidence, 0.85),
        selectedProfileId: selectedProfile?.id ?? detectedClassification.selectedProfileId,
        reasons: [`user selected content type: ${asset.contentType}`, ...detectedClassification.reasons],
      }
    : detectedClassification;
  const ffprobe = asset.storagePath
    ? await analyzeFfprobeMetadata(asset.storagePath).catch(() => null)
    : null;
  const mediaSignals =
    asset.storagePath || options.audioAnalyzer || options.sceneDetector
      ? await collectLocalMediaSignals({
          storagePath: asset.storagePath,
          audioAnalyzer: options.audioAnalyzer,
          sceneDetector: options.sceneDetector,
          durationMs: ffprobe?.available ? ffprobe.metadata.durationMs : asset.durationMs,
        })
      : [];
  const durationMs = ffprobe?.available ? ffprobe.metadata.durationMs : (asset.durationMs ?? 60_000);
  const textSignals = collectTextSignals({
    durationMs,
    transcriptText: options.transcriptText,
    ocrText: options.ocrText,
    visualSummary: options.visualSummary,
  });

  return {
    assetId,
    metadata: {
      title: asset.title,
      description: asset.description,
      durationMs,
      source: asset.source,
    },
    transcriptText: options.transcriptText,
    ocrText: options.ocrText,
    visualSummary: options.visualSummary,
    signals: [...mediaSignals, ...textSignals],
    classification,
    riskSignals: [],
    createdAt: new Date().toISOString(),
  };
}
