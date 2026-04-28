import type { YoutubeTranscriptRecord } from "./types";

function normalizeTranscriptText(raw: string) {
  return raw.replace(/\s+/g, " ").trim();
}

function selectTranscriptHighlights(transcript: YoutubeTranscriptRecord) {
  const uniqueSegments: string[] = [];
  const seen = new Set<string>();

  for (const segment of transcript.segments) {
    const cleaned = normalizeTranscriptText(segment.text);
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

export function buildLocalYoutubeTranscriptSummary(input: {
  url: string;
  transcript: YoutubeTranscriptRecord;
  maxChars: number;
}) {
  const highlights = selectTranscriptHighlights(input.transcript);
  if (highlights.length === 0) {
    return null;
  }

  const body = [
    "结论：这条视频已有可用字幕，可先看这些代表片段再决定是否继续。",
    `关键信息：字幕语言：${input.transcript.lang}；字幕段数：${input.transcript.segmentCount}。`,
    `字幕要点：${highlights.map((segment, index) => `${index + 1}. ${segment}`).join(" / ")}`
  ].join(" ");

  const clipped =
    body.length <= input.maxChars ? body : `${body.slice(0, input.maxChars).trimEnd()}...`;
  return `${clipped} 来源：${input.url}`;
}
