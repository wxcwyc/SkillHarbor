import type { OutputPlan, OutputSubtitle } from "./types";

type CaptionTimeline = Pick<OutputPlan["timeline"], "narration" | "subtitles" | "subtitleStyle">;

const MAX_CAPTION_CHARACTERS = 40;
const MIN_CLAUSE_CHARACTERS = 18;
const SENTENCE_END = /[。！？!?；;]/;
const CLAUSE_BREAK = /[，、,：:]/;

function splitLongSentence(characters: string[]): string[] {
  const chunks: string[] = [];
  let offset = 0;
  while (characters.length - offset > MAX_CAPTION_CHARACTERS) {
    let splitAt = -1;
    for (
      let index = offset + MAX_CAPTION_CHARACTERS - 1;
      index >= offset + MIN_CLAUSE_CHARACTERS - 1;
      index -= 1
    ) {
      if (CLAUSE_BREAK.test(characters[index]) || characters[index] === " ") {
        splitAt = index + 1;
        break;
      }
    }
    const end = splitAt > offset ? splitAt : offset + MAX_CAPTION_CHARACTERS;
    chunks.push(characters.slice(offset, end).join(""));
    offset = end;
  }
  if (offset < characters.length) chunks.push(characters.slice(offset).join(""));
  return chunks;
}

function splitCaptionText(text: string): string[] {
  const characters = Array.from(text);
  if (characters.length <= MAX_CAPTION_CHARACTERS) return [text];

  const sentences: string[][] = [];
  let sentence: string[] = [];
  for (const character of characters) {
    sentence.push(character);
    if (SENTENCE_END.test(character)) {
      sentences.push(sentence);
      sentence = [];
    }
  }
  if (sentence.length) sentences.push(sentence);

  const chunks: string[] = [];
  let current = "";
  for (const sentenceCharacters of sentences.flatMap(splitLongSentence)) {
    if (
      current
      && Array.from(current).length + Array.from(sentenceCharacters).length > MAX_CAPTION_CHARACTERS
    ) {
      chunks.push(current);
      current = "";
    }
    current += sentenceCharacters;
  }
  if (current) chunks.push(current);
  return chunks;
}

function compactCaptionCues(subtitles: OutputSubtitle[]): OutputSubtitle[] {
  return subtitles.flatMap((subtitle) => {
    const chunks = splitCaptionText(subtitle.text);
    if (chunks.length === 1) return [subtitle];

    const durationMs = Math.max(1, subtitle.endMs - subtitle.startMs);
    const totalCharacters = chunks.reduce((total, chunk) => total + Array.from(chunk).length, 0);
    let elapsedCharacters = 0;
    return chunks.map((text, index) => {
      const startMs = Math.round(
        subtitle.startMs + (elapsedCharacters / totalCharacters) * durationMs,
      );
      elapsedCharacters += Array.from(text).length;
      const endMs = index === chunks.length - 1
        ? subtitle.endMs
        : Math.round(subtitle.startMs + (elapsedCharacters / totalCharacters) * durationMs);
      return {
        ...subtitle,
        id: `${subtitle.id}_${index + 1}`,
        startMs,
        endMs,
        text,
      };
    });
  });
}

export function narrationCaptions(plan: { timeline: CaptionTimeline }): OutputSubtitle[] {
  if (plan.timeline.subtitles.length) {
    const subtitles = structuredClone(plan.timeline.subtitles);
    const narration = plan.timeline.narration.length === 1 ? plan.timeline.narration[0] : null;
    const voiceover = narration?.voiceover;
    if (
      narration
      && voiceover?.status === "ready"
      && voiceover.durationMs
      && voiceover.playbackRate
      && subtitles.length
    ) {
      const sourceStartMs = Math.min(...subtitles.map((item) => item.startMs));
      const sourceEndMs = Math.max(...subtitles.map((item) => item.endMs));
      const sourceDurationMs = Math.max(1, sourceEndMs - sourceStartMs);
      const targetStartMs = narration.startMs + (voiceover.startOffsetMs ?? 0);
      const targetEndMs = Math.min(
        narration.endMs,
        targetStartMs + voiceover.durationMs / voiceover.playbackRate,
      );
      const targetDurationMs = Math.max(1, targetEndMs - targetStartMs);
      return compactCaptionCues(subtitles.map((item) => ({
        ...item,
        startMs: Math.round(targetStartMs + ((item.startMs - sourceStartMs) / sourceDurationMs) * targetDurationMs),
        endMs: Math.round(targetStartMs + ((item.endMs - sourceStartMs) / sourceDurationMs) * targetDurationMs),
      })));
    }
    return compactCaptionCues(subtitles);
  }
  if (!plan.timeline.narration.length) return [];
  const stylePreset = plan.timeline.subtitleStyle?.preset ?? "clean";
  return compactCaptionCues(plan.timeline.narration.map((item) => ({
    id: `caption_${item.id}`,
    clipId: item.clipId,
    startMs: item.startMs,
    endMs: item.endMs,
    text: item.text,
    stylePreset,
  })));
}
