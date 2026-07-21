import { beforeEach, describe, expect, test, vi } from "vitest";

import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import {
  __resetAsrCacheForTests,
  createGapAsrService,
  createOpenAiWhisperTranscriber,
} from "../../src/video/analysis/asr";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetAsrCacheForTests();
});

describe("gap ASR", () => {
  test("sends audio to the transcription endpoint and preserves segment timestamps", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = init?.body as FormData;
      expect(body.get("model")).toBe("whisper-1");
      expect(body.get("response_format")).toBe("verbose_json");
      expect(body.getAll("timestamp_granularities[]")).toEqual(["segment"]);
      return new Response(JSON.stringify({
        text: "hello world",
        language: "en",
        segments: [{ id: 0, start: 0.25, end: 1.75, text: "hello world" }],
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    const transcribe = createOpenAiWhisperTranscriber({
      apiKey: "test-key",
      fetchImpl: fetchImpl as typeof fetch,
    });

    const result = await transcribe(new Blob(["audio"], { type: "audio/mpeg" }));

    expect(result.text).toBe("hello world");
    expect(result.language).toBe("en");
    expect(result.segments).toEqual([{ text: "hello world", startMs: 250, endMs: 1_750 }]);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.openai.com/v1/audio/transcriptions",
      expect.objectContaining({ method: "POST", headers: { Authorization: "Bearer test-key" } }),
    );
  });

  test("extracts and transcribes only requested gaps, offsets timestamps, and caches reruns", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      storagePath: "/tmp/demo.mp4",
      durationMs: 60_000,
    });
    const extractAudio = vi.fn(async (
      _path: string,
      _range: { startMs: number; endMs: number; reason?: string },
    ) => new Blob(["gap"], { type: "audio/mpeg" }));
    const transcribe = vi.fn(async () => ({
      text: "gap speech",
      language: "en",
      segments: [{ text: "gap speech", startMs: 500, endMs: 2_500 }],
    }));
    const service = createGapAsrService({ extractAudio, transcribe, model: "whisper-1" });
    const input = {
      assetId: asset.id,
      gapRanges: [{ startMs: 20_000, endMs: 30_000, reason: "missing_subtitles" }],
      policy: {} as never,
    };

    const first = await service(input);
    const cached = await service(input);

    expect(extractAudio).toHaveBeenCalledTimes(1);
    expect(extractAudio).toHaveBeenCalledWith(
      "/tmp/demo.mp4",
      expect.objectContaining({ startMs: 20_000, endMs: 30_000 }),
    );
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(first.transcriptSegments).toEqual([
      expect.objectContaining({ startMs: 20_500, endMs: 22_500, text: "gap speech", source: "asr" }),
    ]);
    expect(first.transcriptQuality).toMatchObject({ provider: "openai-whisper", trackKind: "asr" });
    expect(first.metrics).toMatchObject({ cacheHit: false, inputSize: 10_000 });
    expect(cached.metrics).toMatchObject({ cacheHit: true, costUnits: 0 });
  });

  test("splits long gaps into bounded audio requests", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      storagePath: "/tmp/long.mp4",
      durationMs: 1_500_000,
    });
    const extractAudio = vi.fn(async (
      _path: string,
      _range: { startMs: number; endMs: number; reason?: string },
    ) => new Blob(["gap"], { type: "audio/mpeg" }));
    const service = createGapAsrService({
      extractAudio,
      transcribe: async () => ({ text: "", segments: [] }),
    });

    await service({
      assetId: asset.id,
      gapRanges: [{ startMs: 0, endMs: 1_500_000 }],
      policy: {} as never,
    });

    expect(extractAudio).toHaveBeenCalledTimes(3);
    expect(extractAudio.mock.calls.map((call) => call[1])).toEqual([
      { startMs: 0, endMs: 600_000 },
      { startMs: 600_000, endMs: 1_200_000 },
      { startMs: 1_200_000, endMs: 1_500_000 },
    ]);
  });
});
