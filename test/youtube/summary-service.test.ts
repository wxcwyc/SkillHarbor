import path from "node:path";
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { DiscoveryCard } from "../../src/discovery/types";
import type { YoutubeTranscriptRecord, YoutubeVideoRecord } from "../../src/youtube/types";

const {
  spawnMock,
  generateChineseSummaryMock,
  requestProviderStructuredJsonMock,
  getYoutubeVideoRecordMock,
  getStoredYoutubeTranscriptMock,
  upsertYoutubeVideoRecordMock,
  summarizeWithInferenceMock
} = vi.hoisted(() => ({
  spawnMock: vi.fn(),
  generateChineseSummaryMock: vi.fn(async () => ({
    summary: "这是 LLM 生成的短概要。",
    useCases: ["快速判断是否值得继续看"],
    recommendationReason: "标题和描述显示它值得先看。",
    prompt: "provider:test"
  })),
  requestProviderStructuredJsonMock: vi.fn(async () => ({
    ok: false,
    connectionState: "missing" as const,
    error: "No LLM connection is available"
  })),
  getYoutubeVideoRecordMock: vi.fn<() => Promise<YoutubeVideoRecord | null>>(async () => null),
  getStoredYoutubeTranscriptMock: vi.fn<() => Promise<YoutubeTranscriptRecord | null>>(async () => null),
  upsertYoutubeVideoRecordMock: vi.fn(async (record: YoutubeVideoRecord) => record),
  summarizeWithInferenceMock: vi.fn(async (): Promise<any> => null)
}));

vi.mock("node:child_process", () => ({
  spawn: spawnMock,
  default: {
    spawn: spawnMock
  }
}));

vi.mock("../../src/llm/provider", () => ({
  generateChineseSummary: generateChineseSummaryMock,
  requestProviderStructuredJson: requestProviderStructuredJsonMock
}));

vi.mock("../../src/youtube/inference", () => ({
  createYoutubeInferenceRuntime: () => ({
    summarize: summarizeWithInferenceMock,
    translate: vi.fn(async () => null),
    generateHighlights: vi.fn(async () => null),
    generateHighlightsFromMetadata: vi.fn(async () => null)
  })
}));

vi.mock("../../src/youtube/store", () => ({
  getYoutubeVideoRecord: getYoutubeVideoRecordMock,
  getYoutubeTranscript: getStoredYoutubeTranscriptMock,
  upsertYoutubeVideoRecord: upsertYoutubeVideoRecordMock
}));

function createSpawnedChild(args: string[]) {
  const stdout = new EventEmitter() as EventEmitter & {
    setEncoding: (encoding: string) => void;
  };
  const stderr = new EventEmitter() as EventEmitter & {
    setEncoding: (encoding: string) => void;
  };
  stdout.setEncoding = vi.fn();
  stderr.setEncoding = vi.fn();

  const child = new EventEmitter() as EventEmitter & {
    stdout: typeof stdout;
    stderr: typeof stderr;
    kill: (signal?: NodeJS.Signals | number) => boolean;
  };
  child.stdout = stdout;
  child.stderr = stderr;
  child.kill = vi.fn(() => true);

  queueMicrotask(() => {
    if (args.includes("--help")) {
      child.emit("close", 0);
      return;
    }

    stdout.emit(
      "data",
      "结论：先看这条，快速判断是否值得深入。\n来源：https://www.youtube.com/watch?v=abc123\n"
    );
    child.emit("close", 0);
  });

  return child;
}

afterEach(() => {
  delete process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE;
  delete process.env.SKILLHARBOR_SUMMARIZE_BIN;
  delete process.env.SKILLHARBOR_TEST_ENABLE_YOUTUBE_SUMMARIZE;
  spawnMock.mockReset();
  generateChineseSummaryMock.mockClear();
  requestProviderStructuredJsonMock.mockClear();
  getYoutubeVideoRecordMock.mockReset();
  getStoredYoutubeTranscriptMock.mockReset();
  upsertYoutubeVideoRecordMock.mockClear();
  summarizeWithInferenceMock.mockReset();
  vi.restoreAllMocks();
});

beforeEach(() => {
  process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE = "auto";
  process.env.SKILLHARBOR_SUMMARIZE_BIN = "summarize";
  process.env.SKILLHARBOR_TEST_ENABLE_YOUTUBE_SUMMARIZE = "1";
  spawnMock.mockImplementation((command: string, args: string[]) => {
    expect(command).toBe("summarize");
    return createSpawnedChild(args);
  });
  getYoutubeVideoRecordMock.mockResolvedValue(null);
  getStoredYoutubeTranscriptMock.mockResolvedValue(null);
  summarizeWithInferenceMock.mockResolvedValue(null);
});

describe("youtube summary service", () => {
  test("prefers the project-local summarize bin when installed", async () => {
    delete process.env.SKILLHARBOR_SUMMARIZE_BIN;

    const expectedCommand = path.join(process.cwd(), "node_modules", ".bin", "summarize");
    spawnMock.mockImplementation((command: string, args: string[]) => {
      expect(command).toBe(expectedCommand);
      return createSpawnedChild(args);
    });

    const { getYoutubeSummary, __resetYoutubeSummaryServiceStateForTests } = await import(
      "../../src/youtube/summary-service"
    );

    __resetYoutubeSummaryServiceStateForTests();

    const summary = await getYoutubeSummary({
      url: "https://www.youtube.com/watch?v=localbin123"
    });

    expect(summary).toContain("结论：先看这条");
    expect(spawnMock).toHaveBeenCalledTimes(2);
  });


  test("prefers a local transcript-based summary when transcript data is already available", async () => {
    getYoutubeVideoRecordMock.mockResolvedValueOnce({
      id: "youtube:demo123",
      videoId: "demo123",
      url: "https://www.youtube.com/watch?v=demo123",
      transcriptStatus: "ready",
      sourceLang: "en",
      transcriptVersion: "v2-demo",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });
    getStoredYoutubeTranscriptMock.mockResolvedValueOnce({
      id: "youtube:demo123:en:v2-demo",
      videoId: "demo123",
      lang: "en",
      version: "v2-demo",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "What the hell are AI agents and why do they matter?", startMs: 0, durationMs: 1_000, endMs: 1_000 },
        { index: 1, text: "This roadmap breaks the topic into tools, memory, planning, and execution.", startMs: 1_000, durationMs: 1_000, endMs: 2_000 },
        { index: 2, text: "Start with one workflow, then iterate after you can run it locally.", startMs: 2_000, durationMs: 1_000, endMs: 3_000 }
      ],
      segmentCount: 3,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });

    const { getYoutubeSummary, __resetYoutubeSummaryServiceStateForTests } = await import(
      "../../src/youtube/summary-service"
    );

    __resetYoutubeSummaryServiceStateForTests();

    const summary = await getYoutubeSummary({
      url: "https://www.youtube.com/watch?v=demo123",
      title: "What the HELL are AI AGENTS?",
      description: "Detailed roadmap in Telugu"
    });

    expect(summary).toContain("这段视频主要讲What the hell are AI agents and why do they matter");
    expect(summary).toContain("还提到This roadmap breaks the topic into tools, memory, planning, and execution");
    expect(summary).toContain("最后强调Start with one workflow, then iterate after you can run it locally");
    expect(summary).not.toContain("结论：");
    expect(summary).not.toContain("字幕语言：");
    expect(summary).not.toContain("来源：");
    expect(spawnMock).not.toHaveBeenCalled();
    expect(generateChineseSummaryMock).not.toHaveBeenCalled();
  });

  test("falls back to provider summary when summarize binary is unavailable and card context exists", async () => {
    spawnMock.mockImplementationOnce((command: string, args: string[]) => {
      expect(command).toBe("summarize");
      expect(args).toEqual(["--help"]);
      const child = new EventEmitter() as EventEmitter & {
        stdout: EventEmitter & { setEncoding: (encoding: string) => void };
        stderr: EventEmitter & { setEncoding: (encoding: string) => void };
        kill: (signal?: NodeJS.Signals | number) => boolean;
      };
      child.stdout = new EventEmitter() as EventEmitter & { setEncoding: (encoding: string) => void };
      child.stderr = new EventEmitter() as EventEmitter & { setEncoding: (encoding: string) => void };
      child.stdout.setEncoding = vi.fn();
      child.stderr.setEncoding = vi.fn();
      child.kill = vi.fn(() => true);
      queueMicrotask(() => {
        child.emit("close", 1);
      });
      return child;
    });

    const { getYoutubeSummary, __resetYoutubeSummaryServiceStateForTests } = await import(
      "../../src/youtube/summary-service"
    );

    __resetYoutubeSummaryServiceStateForTests();

    const summary = await getYoutubeSummary({
      url: "https://www.youtube.com/watch?v=shiv123",
      title: "Adiyogi Shiv | The First Yogi",
      description: "Enjoy the videos and music you love..."
    });

    expect(summary).toContain("这是 LLM 生成的短概要");
    expect(summary).toContain("来源：https://www.youtube.com/watch?v=shiv123");
    expect(generateChineseSummaryMock).toHaveBeenCalledWith({
      title: "Adiyogi Shiv | The First Yogi",
      source: "youtube",
      description: "Enjoy the videos and music you love..."
    });
  });

  test("prefers the unified inference runtime summary before summarize-cli fallback", async () => {
    getYoutubeVideoRecordMock.mockResolvedValueOnce({
      id: "youtube:inference123",
      videoId: "inference123",
      url: "https://www.youtube.com/watch?v=inference123",
      transcriptStatus: "ready",
      sourceLang: "en",
      transcriptVersion: "v1-inference",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });
    summarizeWithInferenceMock.mockResolvedValueOnce({
      text: "统一 runtime 摘要。",
      backend: "vllm",
      model: "qwen2.5"
    });

    const { getYoutubeSummary, __resetYoutubeSummaryServiceStateForTests } = await import(
      "../../src/youtube/summary-service"
    );

    __resetYoutubeSummaryServiceStateForTests();

    const summary = await getYoutubeSummary({
      url: "https://www.youtube.com/watch?v=inference123",
      title: "Inference first"
    });

    expect(summary).toContain("统一 runtime 摘要。");
    expect(upsertYoutubeVideoRecordMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "youtube:inference123",
        summary: expect.objectContaining({
          text: expect.stringContaining("统一 runtime 摘要。"),
          provider: "inference",
          model: "qwen2.5",
          promptVersion: "youtube-summary-v1",
          transcriptVersion: "v1-inference"
        })
      })
    );
    expect(spawnMock).not.toHaveBeenCalled();
    expect(generateChineseSummaryMock).not.toHaveBeenCalled();
  });

  test("reuses discovery summary cache for detail-page requests", async () => {
    const card: DiscoveryCard = {
      id: "youtube:abc123",
      kind: "video",
      source: "youtube",
      title: "How to use Codex with GitHub",
      url: "https://www.youtube.com/watch?v=abc123",
      summary: "popular youtube video",
      recommendationReason: "testing",
      meta: ["SkillHarbor"],
      metrics: {
        publishedAt: "2026-04-01T00:00:00.000Z"
      }
    };

    const { enrichYoutubeCardSummaries } = await import(
      "../../src/discovery/youtube-summary-cli"
    );
    const {
      getYoutubeSummary,
      __resetYoutubeSummaryServiceStateForTests
    } = await import("../../src/youtube/summary-service");

    __resetYoutubeSummaryServiceStateForTests();

    const enriched = await enrichYoutubeCardSummaries([card], { context: "search" });
    const detailSummary = await getYoutubeSummary({
      url: "https://www.youtube.com/watch?v=abc123"
    });

    expect(detailSummary).toBe(enriched[0]?.summary);
    expect(spawnMock).toHaveBeenCalledTimes(2);
  });

  test("calls summarize CLI only when the summary is missing", async () => {
    const {
      getYoutubeSummary,
      __resetYoutubeSummaryServiceStateForTests
    } = await import("../../src/youtube/summary-service");

    __resetYoutubeSummaryServiceStateForTests();

    const first = await getYoutubeSummary({
      url: "https://www.youtube.com/watch?v=abc123"
    });
    const second = await getYoutubeSummary({
      url: "https://www.youtube.com/watch?v=abc123"
    });

    expect(first).toContain("结论：先看这条");
    expect(second).toBe(first);
    expect(spawnMock).toHaveBeenCalledTimes(2);
  });

  test("force refresh bypasses the in-memory summary cache", async () => {
    const {
      getYoutubeSummary,
      __resetYoutubeSummaryServiceStateForTests
    } = await import("../../src/youtube/summary-service");

    __resetYoutubeSummaryServiceStateForTests();

    const first = await getYoutubeSummary({
      url: "https://www.youtube.com/watch?v=force123"
    });
    const second = await getYoutubeSummary({
      url: "https://www.youtube.com/watch?v=force123",
      force: true
    });

    expect(first).toContain("结论：先看这条");
    expect(second).toContain("结论：先看这条");
    expect(spawnMock).toHaveBeenCalledTimes(3);
  });
});
