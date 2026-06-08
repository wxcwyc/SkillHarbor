import type { YoutubeTranscriptRecord } from "./types";

function normalizeTranscriptText(raw: string) {
  return raw.replace(/\s+/g, " ").trim();
}

function cleanHighlightText(raw: string) {
  return normalizeTranscriptText(raw)
    .replace(
      /^(?:and|but|so|well|now|then|okay|ok|right|actually|basically|look|you know)\b[\s,.-]*/i,
      ""
    )
    .replace(/[.?!;,:/\\\-–—\s]+$/g, "")
    .trim();
}

function selectTranscriptHighlights(transcript: YoutubeTranscriptRecord) {
  const uniqueSegments: string[] = [];
  const seen = new Set<string>();

  for (const segment of transcript.segments) {
    const cleaned = cleanHighlightText(segment.text);
    if (!cleaned) {
      continue;
    }

    const dedupeKey = cleaned.toLowerCase();
    if (seen.has(dedupeKey)) {
      continue;
    }

    seen.add(dedupeKey);
    uniqueSegments.push(cleaned);
  }

  const longEnough = uniqueSegments.filter((segment) => segment.length >= 24);
  return (longEnough.length > 0 ? longEnough : uniqueSegments).slice(0, 3);
}

function buildNaturalSummaryFromHighlights(highlights: string[]) {
  if (highlights.length === 0) {
    return null;
  }

  if (highlights.length === 1) {
    return `这段视频主要讲${highlights[0]}。`;
  }

  const [first, second, third] = highlights;
  const sentences = [`这段视频主要讲${first}。`, `还提到${second}。`];

  if (third) {
    sentences.push(`最后强调${third}。`);
  }

  return sentences.join("");
}

export function buildLocalYoutubeTranscriptSummary(input: {
  url: string;
  transcript: YoutubeTranscriptRecord;
  maxChars: number;
}) {
  const highlights = selectTranscriptHighlights(input.transcript);
  const body = buildNaturalSummaryFromHighlights(highlights);
  if (!body) {
    return null;
  }

  const clipped =
    body.length <= input.maxChars ? body : `${body.slice(0, input.maxChars).trimEnd()}...`;
  return clipped;
}
