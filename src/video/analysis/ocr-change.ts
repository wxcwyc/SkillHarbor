export type OcrRegion = { x: number; y: number; width: number; height: number };

export type OcrFrameObservation = {
  timestampMs: number;
  text: string;
  confidence: number;
  regions: OcrRegion[];
};

export type OcrFrameChange = {
  startMs: number;
  endMs: number;
  score: number;
  textChanged: boolean;
  regionChanged: boolean;
  beforeText: string;
  afterText: string;
};

function normalizedText(text: string) {
  return text.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

function regionArea(regions: OcrRegion[]) {
  return Math.min(1, regions.reduce((total, region) =>
    total + Math.max(0, region.width) * Math.max(0, region.height), 0));
}

export function compareOcrFrames(before: OcrFrameObservation, after: OcrFrameObservation): OcrFrameChange {
  if (!Number.isFinite(before.timestampMs) || !Number.isFinite(after.timestampMs) || after.timestampMs <= before.timestampMs) {
    throw new RangeError("OCR observations must have increasing finite timestamps");
  }
  const beforeText = normalizedText(before.text);
  const afterText = normalizedText(after.text);
  const textChanged = beforeText !== afterText;
  const areaDifference = Math.abs(regionArea(before.regions) - regionArea(after.regions));
  const regionChanged = areaDifference >= 0.05;
  const confidence = Math.min(1, Math.max(0, Math.min(before.confidence, after.confidence)));
  return {
    startMs: before.timestampMs,
    endMs: after.timestampMs,
    score: Math.min(1, (textChanged ? 0.7 : 0) + (regionChanged ? 0.3 : 0)) * confidence,
    textChanged,
    regionChanged,
    beforeText: before.text.trim(),
    afterText: after.text.trim(),
  };
}
