import { getVideoAsset } from "./asset-store";
import { classifyVideoContent } from "./classifier";
import type { VideoAnalysisBundle } from "./types";

type AnalyzeOptions = {
  transcriptText?: string;
  ocrText?: string[];
  visualSummary?: string;
};

export async function analyzeVideoAsset(
  assetId: string,
  options: AnalyzeOptions = {}
): Promise<VideoAnalysisBundle> {
  const asset = getVideoAsset(assetId);
  if (!asset) {
    throw new Error("Missing video asset");
  }

  const classification = classifyVideoContent({
    title: asset.title,
    description: asset.description,
    transcriptText: options.transcriptText,
    ocrText: options.ocrText,
  });

  return {
    assetId,
    metadata: {
      title: asset.title,
      description: asset.description,
      durationMs: asset.durationMs,
      source: asset.source,
    },
    transcriptText: options.transcriptText,
    ocrText: options.ocrText,
    visualSummary: options.visualSummary,
    signals: [],
    classification,
    riskSignals: [],
    createdAt: new Date().toISOString(),
  };
}
