import type { YoutubeSentenceTranscriptSegment } from "../../types";

export type WhisperSegment = {
  text: string;
  startMs: number;
  endMs: number;
};

export type WhisperTranscriber = {
  transcribe(videoId: string): Promise<WhisperSegment[]>;
};

export type WhisperTranscriptOptions = {
  transcriber?: WhisperTranscriber;
  forceWhisper?: boolean;
};

export type WhisperTranscriptResult =
  | { available: false }
  | { available: true; source: "youtube" | "whisper"; segments: YoutubeSentenceTranscriptSegment[] };

function toSentenceSegments(whisperSegments: WhisperSegment[]): YoutubeSentenceTranscriptSegment[] {
  return whisperSegments.map((seg, index) => ({
    index,
    text: seg.text,
    startMs: seg.startMs,
    durationMs: seg.endMs - seg.startMs,
    endMs: seg.endMs
  }));
}

export async function resolveTranscriptWithWhisperFallback(
  videoId: string,
  existingSegments: YoutubeSentenceTranscriptSegment[] | null,
  options: WhisperTranscriptOptions = {}
): Promise<WhisperTranscriptResult> {
  if (!options.forceWhisper && existingSegments && existingSegments.length > 0) {
    return { available: true, source: "youtube", segments: existingSegments };
  }

  if (!options.transcriber) {
    if (existingSegments && existingSegments.length > 0) {
      return { available: true, source: "youtube", segments: existingSegments };
    }
    return { available: false };
  }

  const whisperSegments = await options.transcriber.transcribe(videoId);
  return {
    available: true,
    source: "whisper",
    segments: toSentenceSegments(whisperSegments)
  };
}
