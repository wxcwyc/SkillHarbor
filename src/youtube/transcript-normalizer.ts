import type { YoutubeCaptionTrackKind, YoutubeSentenceTranscriptSegment } from "./types";

export type YoutubeTranscriptFragmentLike = {
  text: string;
  startMs?: number;
  durationMs?: number;
  startSeconds?: number;
  durationSeconds?: number;
  start?: number;
  duration?: number;
  lang?: string;
  trackKind?: YoutubeCaptionTrackKind;
};

export type NormalizeTranscriptSegmentsOptions = {
  maxCharacters?: number;
  maxDurationMs?: number;
};

const DEFAULT_MAX_CHARACTERS = 160;
const DEFAULT_MAX_DURATION_MS = 12_000;
const SENTENCE_BOUNDARY_RE = /[.!?。！？…]+(?:["'”’)\]）】」』»]+)?$/;

function resolveStartMs(fragment: YoutubeTranscriptFragmentLike) {
  if (typeof fragment.startMs === "number") {
    return Math.round(fragment.startMs);
  }

  if (typeof fragment.startSeconds === "number") {
    return Math.round(fragment.startSeconds * 1000);
  }

  if (typeof fragment.start === "number") {
    return Math.round(fragment.start * 1000);
  }

  return 0;
}

function resolveDurationMs(fragment: YoutubeTranscriptFragmentLike) {
  if (typeof fragment.durationMs === "number") {
    return Math.round(fragment.durationMs);
  }

  if (typeof fragment.durationSeconds === "number") {
    return Math.round(fragment.durationSeconds * 1000);
  }

  if (typeof fragment.duration === "number") {
    return Math.round(fragment.duration * 1000);
  }

  return 0;
}

function buildSentenceSegment(index: number, startMs: number, endMs: number, text: string): YoutubeSentenceTranscriptSegment {
  return {
    index,
    text,
    startMs,
    durationMs: Math.max(0, endMs - startMs),
    endMs
  };
}

function isSentenceBoundary(text: string) {
  return SENTENCE_BOUNDARY_RE.test(text.trim());
}

function splitTextByCharacterCount(text: string, maxCharacters: number) {
  const chunks: string[] = [];

  for (let characterIndex = 0; characterIndex < text.length; characterIndex += maxCharacters) {
    chunks.push(text.slice(characterIndex, characterIndex + maxCharacters));
  }

  return chunks;
}

function splitTextIntoBalancedChunks(text: string, chunkCount: number, options?: { trim?: boolean }) {
  const chunks: string[] = [];
  const safeChunkCount = Math.min(Math.max(1, chunkCount), Math.max(1, text.length));
  const baseCharactersPerChunk = Math.floor(text.length / safeChunkCount);
  const extraCharacters = text.length % safeChunkCount;
  let characterCursor = 0;

  for (let chunkIndex = 0; chunkIndex < safeChunkCount; chunkIndex += 1) {
    const charactersInChunk = baseCharactersPerChunk + (chunkIndex < extraCharacters ? 1 : 0);
    const rawChunkText = text.slice(characterCursor, characterCursor + charactersInChunk);
    const chunkText = options?.trim === false ? rawChunkText : rawChunkText.trim();

    if (chunkText) {
      chunks.push(chunkText);
    }

    characterCursor += charactersInChunk;
  }

  return chunks;
}

function splitOversizedFragment(
  fragment: YoutubeTranscriptFragmentLike,
  maxCharacters: number,
  maxDurationMs: number
): YoutubeSentenceTranscriptSegment[] {
  const text = fragment.text.trim();
  const compactText = text.replace(/\s+/g, "");
  const startMs = resolveStartMs(fragment);
  const durationMs = resolveDurationMs(fragment);
  const words = text.split(/\s+/).filter(Boolean);
  const requiredChunks = Math.max(
    Math.ceil(text.length / maxCharacters),
    Math.ceil(durationMs / maxDurationMs)
  );
  const chunkCount = Math.max(1, requiredChunks);

  if (chunkCount > Math.max(1, compactText.length)) {
    throw new Error("Cannot split transcript fragment within the configured budgets");
  }

  if (chunkCount <= 1) {
    return [buildSentenceSegment(0, startMs, startMs + durationMs, text)];
  }

  if (words.length <= 1) {
    const baseCharactersPerChunk = Math.floor(compactText.length / chunkCount);
    const extraCharacters = compactText.length % chunkCount;
    const baseDurationMs = Math.floor(durationMs / chunkCount);
    const extraDurationMs = durationMs % chunkCount;

    const chunks: YoutubeSentenceTranscriptSegment[] = [];
    let characterCursor = 0;
    let chunkStartMs = startMs;

    for (let chunkIndex = 0; chunkIndex < chunkCount; chunkIndex += 1) {
      const charactersInChunk = baseCharactersPerChunk + (chunkIndex < extraCharacters ? 1 : 0);
      const chunkDurationMs = baseDurationMs + (chunkIndex < extraDurationMs ? 1 : 0);
      const chunkText = compactText.slice(characterCursor, characterCursor + charactersInChunk);
      const chunkEndMs = chunkStartMs + chunkDurationMs;

      chunks.push(buildSentenceSegment(chunkIndex, chunkStartMs, chunkEndMs, chunkText));
      characterCursor += charactersInChunk;
      chunkStartMs = chunkEndMs;
    }

    return chunks;
  }

  const chunkTexts: string[] = [];
  let wordCursor = 0;

  chunkLoop: while (wordCursor < words.length) {
    const remainingWords = words.length - wordCursor;
    const remainingChunks = Math.max(1, chunkCount - chunkTexts.length);
    const targetWordsInChunk = Math.max(1, Math.ceil(remainingWords / remainingChunks));
    const chunkWords: string[] = [];

    while (wordCursor < words.length) {
      const word = words[wordCursor];

      if (word.length > maxCharacters) {
        if (chunkWords.length > 0) {
          break;
        }

        chunkTexts.push(...splitTextByCharacterCount(word, maxCharacters));
        wordCursor += 1;
        continue chunkLoop;
      }

      const candidateText = chunkWords.length > 0 ? `${chunkWords.join(" ")} ${word}` : word;
      if (chunkWords.length > 0 && candidateText.length > maxCharacters) {
        break;
      }

      chunkWords.push(word);
      wordCursor += 1;

      if (chunkWords.length >= targetWordsInChunk) {
        break;
      }
    }

    if (chunkWords.length > 0) {
      chunkTexts.push(chunkWords.join(" "));
    }
  }

  while (chunkTexts.length < chunkCount) {
    let splitIndex = -1;

    for (let index = 0; index < chunkTexts.length; index += 1) {
      if (chunkTexts[index].length <= 1) {
        continue;
      }

      if (splitIndex === -1 || chunkTexts[index].length > chunkTexts[splitIndex].length) {
        splitIndex = index;
      }
    }

    if (splitIndex === -1) {
      break;
    }

    const splitChunks = splitTextIntoBalancedChunks(chunkTexts[splitIndex], 2);
    if (splitChunks.length <= 1) {
      break;
    }

    chunkTexts.splice(splitIndex, 1, ...splitChunks);
  }

  if (chunkTexts.length < chunkCount) {
    const fallbackChunkTexts = splitTextIntoBalancedChunks(compactText, chunkCount);
    if (fallbackChunkTexts.length >= chunkTexts.length) {
      chunkTexts.splice(0, chunkTexts.length, ...fallbackChunkTexts);
    }
  }

  const baseDurationMs = Math.floor(durationMs / chunkTexts.length);
  const extraDurationMs = durationMs % chunkTexts.length;

  const chunks: YoutubeSentenceTranscriptSegment[] = [];
  let chunkStartMs = startMs;

  for (let chunkIndex = 0; chunkIndex < chunkTexts.length; chunkIndex += 1) {
    const chunkDurationMs = baseDurationMs + (chunkIndex < extraDurationMs ? 1 : 0);
    const chunkEndMs = chunkStartMs + chunkDurationMs;

    chunks.push(buildSentenceSegment(chunkIndex, chunkStartMs, chunkEndMs, chunkTexts[chunkIndex]));
    chunkStartMs = chunkEndMs;
  }

  return chunks;
}

export function normalizeTranscriptSegments(
  fragments: YoutubeTranscriptFragmentLike[],
  options?: NormalizeTranscriptSegmentsOptions
): YoutubeSentenceTranscriptSegment[] {
  const maxCharacters = options?.maxCharacters ?? DEFAULT_MAX_CHARACTERS;
  const maxDurationMs = options?.maxDurationMs ?? DEFAULT_MAX_DURATION_MS;

  if (maxCharacters <= 0) {
    throw new Error("maxCharacters must be greater than 0");
  }

  if (maxDurationMs <= 0) {
    throw new Error("maxDurationMs must be greater than 0");
  }

  const segments: YoutubeSentenceTranscriptSegment[] = [];

  let bufferText = "";
  let bufferStartMs = 0;
  let bufferEndMs = 0;

  const flush = () => {
    const text = bufferText.trim();
    if (!text) {
      bufferText = "";
      bufferStartMs = 0;
      bufferEndMs = 0;
      return;
    }

    segments.push(buildSentenceSegment(segments.length, bufferStartMs, bufferEndMs, text));
    bufferText = "";
    bufferStartMs = 0;
    bufferEndMs = 0;
  };

  for (const fragment of fragments) {
    const text = fragment.text.trim();
    if (!text) {
      continue;
    }

    const startMs = resolveStartMs(fragment);
    const durationMs = resolveDurationMs(fragment);
    const endMs = startMs + durationMs;

    if (text.length > maxCharacters || durationMs > maxDurationMs) {
      if (bufferText) {
        flush();
      }

      const oversizedSegments = splitOversizedFragment(fragment, maxCharacters, maxDurationMs);
      for (const oversizedSegment of oversizedSegments) {
        segments.push({
          ...oversizedSegment,
          index: segments.length
        });
      }
      continue;
    }

    const candidateText = bufferText ? `${bufferText} ${text}`.replace(/\s+/g, " ").trim() : text;
    const candidateDurationMs = bufferText ? Math.max(bufferEndMs, endMs) - bufferStartMs : durationMs;

    if (bufferText && (candidateText.length > maxCharacters || candidateDurationMs > maxDurationMs)) {
      flush();
    }

    if (!bufferText) {
      bufferStartMs = startMs;
    }

    bufferText = bufferText ? `${bufferText} ${text}`.replace(/\s+/g, " ").trim() : text;
    bufferEndMs = bufferText === text ? endMs : Math.max(bufferEndMs, endMs);

    if (isSentenceBoundary(text)) {
      flush();
    }
  }

  flush();
  return segments;
}
