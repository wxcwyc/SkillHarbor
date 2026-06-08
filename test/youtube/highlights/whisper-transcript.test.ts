import { describe, expect, it } from "vitest";
import { resolveTranscriptWithWhisperFallback } from "../../../src/youtube/highlights/signals/whisper-transcript";
import type { WhisperTranscriber } from "../../../src/youtube/highlights/signals/whisper-transcript";
import type { YoutubeSentenceTranscriptSegment } from "../../../src/youtube/types";

function makeSegment(index: number, text: string, startMs: number, durationMs: number): YoutubeSentenceTranscriptSegment {
  return { index, text, startMs, durationMs, endMs: startMs + durationMs };
}

function makeTranscriber(segments: { text: string; startMs: number; endMs: number }[]): WhisperTranscriber {
  return { transcribe: async () => segments };
}

describe("whisper transcript resolver", () => {
  it("uses YouTube transcript when present and forceWhisper is not set", async () => {
    const existing = [makeSegment(0, "Hello world", 0, 3000)];
    const result = await resolveTranscriptWithWhisperFallback("vid1", existing);

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.source).toBe("youtube");
    expect(result.segments).toEqual(existing);
  });

  it("calls injected Whisper transcriber when transcript is missing", async () => {
    const transcriber = makeTranscriber([
      { text: "Whisper segment", startMs: 0, endMs: 4000 }
    ]);
    const result = await resolveTranscriptWithWhisperFallback("vid1", null, { transcriber });

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.source).toBe("whisper");
    expect(result.segments[0].text).toBe("Whisper segment");
  });

  it("calls Whisper when forceWhisper is true even if YouTube transcript exists", async () => {
    const existing = [makeSegment(0, "YouTube segment", 0, 3000)];
    const transcriber = makeTranscriber([
      { text: "Whisper override", startMs: 0, endMs: 3000 }
    ]);
    const result = await resolveTranscriptWithWhisperFallback("vid1", existing, {
      transcriber,
      forceWhisper: true
    });

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.source).toBe("whisper");
    expect(result.segments[0].text).toBe("Whisper override");
  });

  it("returns unavailable when transcript is missing and no transcriber configured", async () => {
    const result = await resolveTranscriptWithWhisperFallback("vid1", null);
    expect(result.available).toBe(false);
  });

  it("returns YouTube transcript when no transcriber but segments exist", async () => {
    const existing = [makeSegment(0, "Existing segment", 0, 5000)];
    const result = await resolveTranscriptWithWhisperFallback("vid1", existing, {});

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.source).toBe("youtube");
  });
});
