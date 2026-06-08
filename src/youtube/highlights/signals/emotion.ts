import type { YoutubeSentenceTranscriptSegment } from "../../types";
import type { HighlightSignal } from "./types";

const EXCITEMENT_KEYWORDS = [
  "wow", "amazing", "incredible", "unbelievable", "insane", "crazy", "no way",
  "oh my", "let's go", "let's gooo", "yesss", "omg", "holy", "clutch",
  "what", "whoa", "woah", "hype", "fire", "poggers"
];

const PUNCTUATION_BURST_PATTERN = /[!?]{2,}|!{1,}/g;

export type EmotionExtractorOptions = {
  keywords?: string[];
  audioIntensity?: { startMs: number; endMs: number; intensity: number }[];
};

function normalize(score: number) {
  return Math.min(1, Math.max(0, score));
}

function punctuationScore(text: string) {
  const matches = text.match(PUNCTUATION_BURST_PATTERN);
  if (!matches) return 0;
  return Math.min(matches.length * 0.2, 0.6);
}

export function extractEmotionSignals(
  segments: YoutubeSentenceTranscriptSegment[],
  options: EmotionExtractorOptions = {}
): HighlightSignal[] {
  const keywords = options.keywords ?? EXCITEMENT_KEYWORDS;
  const lowerKeywords = keywords.map((k) => k.toLowerCase());
  const signals: HighlightSignal[] = [];

  for (const segment of segments) {
    const lowerText = segment.text.toLowerCase();
    const matchedKeywords = lowerKeywords.filter((kw) => lowerText.includes(kw));
    const pScore = punctuationScore(segment.text);

    let score = matchedKeywords.length > 0 ? normalize(matchedKeywords.length * 0.3) : 0;
    score = normalize(score + pScore);

    if (options.audioIntensity) {
      const overlapping = options.audioIntensity.filter(
        (w) => w.startMs < segment.endMs && w.endMs > segment.startMs
      );
      if (overlapping.length > 0) {
        const avgIntensity =
          overlapping.reduce((s, w) => s + w.intensity, 0) / overlapping.length;
        score = normalize(score + avgIntensity * 0.3);
      }
    }

    if (score <= 0) {
      continue;
    }

    signals.push({
      kind: "emotion",
      startMs: segment.startMs,
      endMs: segment.endMs,
      score,
      text: segment.text,
      labels: matchedKeywords,
      evidence: { punctuationScore: pScore }
    });
  }

  return signals;
}
