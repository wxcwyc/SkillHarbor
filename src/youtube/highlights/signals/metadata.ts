import type { HighlightSignal } from "./types";

export type VideoMetadataInput = {
  durationMs: number;
  title?: string;
  channelTitle?: string;
  keywords?: string[];
};

export type MetadataExtractorOptions = {
  titleKeywords?: string[];
  descriptionKeywords?: string[];
};

function normalize(score: number) {
  return Math.min(1, Math.max(0, score));
}

export function extractMetadataSignals(
  metadata: VideoMetadataInput,
  options: MetadataExtractorOptions
): HighlightSignal[] {
  if (metadata.durationMs <= 0) {
    return [];
  }

  const matchedLabels: string[] = [];
  const titleKeywords = options.titleKeywords ?? [];
  const descKeywords = options.descriptionKeywords ?? [];

  const title = (metadata.title ?? "").toLowerCase();
  for (const kw of titleKeywords) {
    if (title.includes(kw.toLowerCase())) {
      matchedLabels.push(kw);
    }
  }

  for (const kw of descKeywords) {
    for (const metaKw of metadata.keywords ?? []) {
      if (metaKw.toLowerCase().includes(kw.toLowerCase())) {
        matchedLabels.push(kw);
        break;
      }
    }
  }

  if (matchedLabels.length === 0) {
    return [];
  }

  const totalKeywords = titleKeywords.length + descKeywords.length;
  const score = normalize(matchedLabels.length / Math.max(1, totalKeywords));

  return [
    {
      kind: "metadata",
      startMs: 0,
      endMs: metadata.durationMs,
      score,
      labels: matchedLabels,
      evidence: {
        title: metadata.title,
        channelTitle: metadata.channelTitle
      }
    }
  ];
}
