import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const getYoutubeDetailSummaryFromApiMock = vi.hoisted(() => vi.fn());
const getYoutubeAnalysisSnapshotFromApiMock = vi.hoisted(() => vi.fn());
const getYoutubeTranscriptStatusFromApiMock = vi.hoisted(() => vi.fn());
const getYoutubeTranscriptFromApiMock = vi.hoisted(() => vi.fn());
const ingestYoutubeUrlMock = vi.hoisted(() => vi.fn());
const getYoutubeWorkspaceTranscriptMock = vi.hoisted(() => vi.fn());
const getYoutubeHighlightsMock = vi.hoisted(() => vi.fn());
const translateYoutubeSegmentsMock = vi.hoisted(() => vi.fn());
const createYoutubeAnalysisJobMock = vi.hoisted(() => vi.fn());
const getYoutubeAnalysisJobMock = vi.hoisted(() => vi.fn());
const getYoutubeAnalysisSnapshotClientMock = vi.hoisted(() => vi.fn());
const searchYoutubeAnalysisMock = vi.hoisted(() => vi.fn());
const saveYoutubeCompositionPlanMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/youtube/api", () => ({
  getYoutubeDetailSummary: getYoutubeDetailSummaryFromApiMock,
  getYoutubeAnalysisSnapshot: getYoutubeAnalysisSnapshotFromApiMock,
  getYoutubeTranscriptStatus: getYoutubeTranscriptStatusFromApiMock,
  getYoutubeTranscript: getYoutubeTranscriptFromApiMock,
  ingestYoutubeUrl: ingestYoutubeUrlMock
}));

vi.mock("../../src/youtube/client", () => ({
  getYoutubeWorkspaceTranscript: getYoutubeWorkspaceTranscriptMock,
  getYoutubeHighlights: getYoutubeHighlightsMock,
  translateYoutubeSegments: translateYoutubeSegmentsMock,
  createYoutubeAnalysisJob: createYoutubeAnalysisJobMock,
  getYoutubeAnalysisJob: getYoutubeAnalysisJobMock,
  getYoutubeAnalysisSnapshot: getYoutubeAnalysisSnapshotClientMock,
  searchYoutubeAnalysis: searchYoutubeAnalysisMock,
  saveYoutubeCompositionPlan: saveYoutubeCompositionPlanMock
}));

beforeEach(() => {
  vi.clearAllMocks();
  getYoutubeAnalysisSnapshotFromApiMock.mockImplementation(async (videoId: string) => ({
    videoId,
    video: null,
    status: {
      videoId,
      transcriptStatus: "missing",
      transcriptReady: false,
      availableCaptionTracks: []
    },
    sourceTranscript: null,
    summary: null,
    translations: [],
    highlights: [],
    stages: {
      transcript: "missing",
      summary: "missing",
      translation: "missing",
      highlights: "missing"
    },
    stageDetails: {
      transcript: { status: "missing", canRefresh: true, canRetry: true },
      summary: { status: "missing", canRefresh: false, canRetry: false },
      translation: { status: "missing", canRefresh: false, canRetry: false },
      highlights: { status: "missing", canRefresh: false, canRetry: false }
    },
    diagnostics: {
      transcriptSegmentCount: 0,
      translationCoveragePercent: 0,
      highlightCount: 0
    }
  }));
});

afterEach(() => {
  cleanup();
});

describe("youtube video page", () => {
  test("shows summary, fetches transcript status, renders source transcript, loads translated transcript on demand, and does not auto-generate highlights", async () => {
    getYoutubeDetailSummaryFromApiMock.mockResolvedValueOnce("这是视频摘要。");
    getYoutubeTranscriptStatusFromApiMock.mockResolvedValueOnce({
      videoId: "demo123",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [{ lang: "en", kind: "manual", source: "youtube" }],
      sourceLang: "en",
      transcriptVersion: "v1-demo"
    });
    getYoutubeTranscriptFromApiMock.mockResolvedValueOnce({
      id: "youtube:demo123:en:v1-demo",
      videoId: "demo123",
      lang: "en",
      version: "v1-demo",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "Hello world.", startMs: 0, durationMs: 1_000, endMs: 1_000 }
      ],
      segmentCount: 1,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });
    getYoutubeAnalysisSnapshotFromApiMock.mockResolvedValueOnce({
      videoId: "demo123",
      video: null,
      status: {
        videoId: "demo123",
        transcriptStatus: "ready",
        transcriptReady: true,
        availableCaptionTracks: [{ lang: "en", kind: "manual", source: "youtube" }],
        sourceLang: "en",
        transcriptVersion: "v1-demo"
      },
      sourceTranscript: null,
      summary: {
        text: "这是视频摘要。",
        provider: "inference",
        promptVersion: "youtube-summary-v1",
        transcriptVersion: "v1-demo",
        createdAt: "2026-04-23T00:00:00.000Z",
        updatedAt: "2026-04-23T00:00:00.000Z"
      },
      translations: [],
      highlights: [],
      stages: {
        transcript: "ready",
        summary: "ready",
        translation: "missing",
        highlights: "missing"
      },
      stageDetails: {
        transcript: { status: "ready", count: 1, provider: "youtube-watch", canRefresh: true, canRetry: false },
        summary: { status: "ready", provider: "inference", canRefresh: true, canRetry: false },
        translation: { status: "missing", canRefresh: true, canRetry: true },
        highlights: { status: "missing", canRefresh: true, canRetry: true }
      },
      diagnostics: {
        transcriptSegmentCount: 1,
        translationCoveragePercent: 0,
        highlightCount: 0,
        summaryProvider: "inference",
        summaryModel: "gpt-5.4"
      }
    });
    getYoutubeHighlightsMock.mockResolvedValueOnce({
      id: "youtube:demo123:en:v1-demo:prompt:model",
      videoId: "demo123",
      sourceLang: "en",
      transcriptVersion: "v1-demo",
      promptVersion: "prompt",
      model: "model",
      items: [
        {
          id: "h1",
          title: "Intro hook",
          quote: "Hello world.",
          startMs: 5_000,
          endMs: 10_000,
          confidence: 0.92
        }
      ],
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });
    saveYoutubeCompositionPlanMock.mockResolvedValueOnce({ id: "plan-1", version: 1 });
    translateYoutubeSegmentsMock.mockResolvedValueOnce({
      videoId: "demo123",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segments: [{ index: 0, text: "你好，世界。" }]
    });

    const Page = (await import("../../app/youtube/[videoId]/page")).default;
    render(
      await Page({
        params: Promise.resolve({ videoId: "demo123" })
      })
    );

    expect(screen.getByRole("heading", { name: "视频运营分析" })).toBeInTheDocument();
    expect(screen.getByTitle("YouTube player")).toHaveAttribute(
      "src",
      expect.stringContaining("/embed/demo123")
    );
    expect(screen.getByRole("heading", { name: "视频概要" })).toBeInTheDocument();
    expect(screen.getByText("这是视频摘要。")).toBeInTheDocument();
    expect(getYoutubeAnalysisSnapshotFromApiMock).toHaveBeenCalledWith("demo123");
    expect(screen.getByRole("heading", { name: "分析状态" })).toBeInTheDocument();
    expect(screen.getByText("字幕 ready")).toBeInTheDocument();
    expect(screen.getByText("概要 ready")).toBeInTheDocument();
    expect(screen.getByText("翻译 missing")).toBeInTheDocument();
    expect(screen.getByText("高光 missing")).toBeInTheDocument();
    expect(screen.getByText("字幕段数 1")).toBeInTheDocument();
    expect(screen.getByText("翻译覆盖 0%")).toBeInTheDocument();
    expect(screen.getByText("高光数 0")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "刷新概要" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "刷新翻译" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "刷新高光" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "全部刷新" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "搜索视频分析" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "导出 Markdown" })).toHaveAttribute(
      "href",
      "/api/youtube/analysis/export?videoId=demo123&format=markdown"
    );
    expect(screen.getByRole("link", { name: "导出 JSON" })).toHaveAttribute(
      "href",
      "/api/youtube/analysis/export?videoId=demo123&format=json"
    );
    expect(getYoutubeTranscriptStatusFromApiMock).toHaveBeenCalledWith("demo123");
    expect(ingestYoutubeUrlMock).not.toHaveBeenCalled();
    expect(getYoutubeTranscriptFromApiMock).toHaveBeenCalledWith("demo123", "en");
    expect(screen.getByText("Hello world.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "中文（翻译）" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "生成高光" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "剪辑合成" })).toBeInTheDocument();
    expect(getYoutubeHighlightsMock).not.toHaveBeenCalled();
    expect(translateYoutubeSegmentsMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "跳转到字幕 1" }));
    expect(screen.getByTitle("YouTube player")).toHaveAttribute(
      "src",
      expect.stringContaining("start=0")
    );

    fireEvent.click(screen.getByRole("button", { name: "中文（翻译）" }));
    expect(translateYoutubeSegmentsMock).toHaveBeenCalledWith({
      videoId: "demo123",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segmentIndexes: [0]
    });
    expect(await screen.findByText("你好，世界。")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "生成高光" }));
    expect(getYoutubeHighlightsMock).toHaveBeenCalledWith("demo123");
    fireEvent.click(await screen.findByRole("button", { name: "跳转到高光 Intro hook" }));
    expect(screen.getByTitle("YouTube player")).toHaveAttribute(
      "src",
      expect.stringContaining("start=5")
    );
    expect(await screen.findByDisplayValue("Intro hook")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /save composition/i }));
    await waitFor(() => {
      expect(saveYoutubeCompositionPlanMock).toHaveBeenCalledWith(
        expect.objectContaining({
          videoId: "demo123",
          clips: [expect.objectContaining({ title: "Intro hook" })],
          renderTarget: expect.objectContaining({ format: "mp4" })
        })
      );
    });
    expect(await screen.findByText("合成方案已保存：plan-1 v1")).toBeInTheDocument();
  });

  test("runs analysis refresh jobs and searches persisted analysis from the workspace", async () => {
    getYoutubeDetailSummaryFromApiMock.mockResolvedValueOnce("这是视频摘要。");
    getYoutubeTranscriptStatusFromApiMock.mockResolvedValueOnce({
      videoId: "demo321",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [{ lang: "en", kind: "manual", source: "youtube" }],
      sourceLang: "en",
      transcriptVersion: "v1-demo"
    });
    getYoutubeTranscriptFromApiMock.mockResolvedValueOnce({
      id: "youtube:demo321:en:v1-demo",
      videoId: "demo321",
      lang: "en",
      version: "v1-demo",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "Agent reads the market.", startMs: 0, durationMs: 1_000, endMs: 1_000 }
      ],
      segmentCount: 1,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });
    getYoutubeAnalysisSnapshotFromApiMock.mockResolvedValueOnce({
      videoId: "demo321",
      video: null,
      status: {
        videoId: "demo321",
        transcriptStatus: "ready",
        transcriptReady: true,
        availableCaptionTracks: [],
        sourceLang: "en",
        transcriptVersion: "v1-demo"
      },
      sourceTranscript: null,
      summary: null,
      translations: [],
      highlights: [],
      stages: {
        transcript: "ready",
        summary: "missing",
        translation: "missing",
        highlights: "missing"
      },
      stageDetails: {
        transcript: { status: "ready", canRefresh: true, canRetry: false },
        summary: { status: "missing", canRefresh: true, canRetry: true },
        translation: { status: "missing", canRefresh: true, canRetry: true },
        highlights: { status: "missing", canRefresh: true, canRetry: true }
      },
      diagnostics: {
        transcriptSegmentCount: 1,
        translationCoveragePercent: 0,
        highlightCount: 0
      }
    });
    createYoutubeAnalysisJobMock.mockResolvedValueOnce({
      id: "job-1",
      videoId: "demo321",
      stage: "summary",
      status: "succeeded",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:01.000Z"
    });
    getYoutubeAnalysisSnapshotClientMock.mockResolvedValueOnce({
      videoId: "demo321",
      video: null,
      status: {
        videoId: "demo321",
        transcriptStatus: "ready",
        transcriptReady: true,
        availableCaptionTracks: [],
        sourceLang: "en",
        transcriptVersion: "v1-demo"
      },
      sourceTranscript: null,
      summary: null,
      translations: [],
      highlights: [],
      stages: {
        transcript: "ready",
        summary: "ready",
        translation: "missing",
        highlights: "missing"
      },
      stageDetails: {
        transcript: { status: "ready", canRefresh: true, canRetry: false },
        summary: { status: "ready", canRefresh: true, canRetry: false },
        translation: { status: "missing", canRefresh: true, canRetry: true },
        highlights: { status: "missing", canRefresh: true, canRetry: true }
      },
      diagnostics: {
        transcriptSegmentCount: 1,
        translationCoveragePercent: 0,
        highlightCount: 0,
        summaryProvider: "inference"
      }
    });
    searchYoutubeAnalysisMock.mockResolvedValueOnce({
      videoId: "demo321",
      query: "agent",
      results: [
        {
          kind: "transcript",
          text: "Agent reads the market.",
          index: 0,
          startMs: 0,
          endMs: 1_000
        }
      ]
    });

    const Page = (await import("../../app/youtube/[videoId]/page")).default;
    render(
      await Page({
        params: Promise.resolve({ videoId: "demo321" })
      })
    );

    fireEvent.click(screen.getByRole("button", { name: "刷新概要" }));
    await waitFor(() => {
      expect(createYoutubeAnalysisJobMock).toHaveBeenCalledWith({
        videoId: "demo321",
        stage: "summary"
      });
    });
    expect(await screen.findByText("分析刷新完成。")).toBeInTheDocument();
    expect(screen.getByText("概要 ready")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("textbox", { name: "搜索视频分析" }), {
      target: { value: "agent" }
    });
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));

    await waitFor(() => {
      expect(searchYoutubeAnalysisMock).toHaveBeenCalledWith("demo321", "agent");
    });
    await waitFor(() => {
      expect(screen.getAllByText("Agent reads the market.").length).toBeGreaterThan(1);
    });
    expect(screen.getByRole("button", { name: "跳转 0s" })).toBeInTheDocument();
  });


  test("auto-ingests transcript state when the video is missing local transcript data", async () => {
    getYoutubeDetailSummaryFromApiMock.mockResolvedValueOnce("这是视频摘要。");
    getYoutubeTranscriptStatusFromApiMock.mockResolvedValueOnce({
      videoId: "demo789",
      transcriptStatus: "missing",
      transcriptReady: false,
      availableCaptionTracks: []
    });
    ingestYoutubeUrlMock.mockResolvedValueOnce({
      videoId: "demo789",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [{ lang: "en", kind: "manual", source: "youtube" }],
      sourceLang: "en",
      transcriptVersion: "v2-demo"
    });
    getYoutubeTranscriptFromApiMock.mockResolvedValueOnce({
      id: "youtube:demo789:en:v2-demo",
      videoId: "demo789",
      lang: "en",
      version: "v2-demo",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "Auto ingested transcript.", startMs: 0, durationMs: 1_000, endMs: 1_000 }
      ],
      segmentCount: 1,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });

    const Page = (await import("../../app/youtube/[videoId]/page")).default;
    render(
      await Page({
        params: Promise.resolve({ videoId: "demo789" })
      })
    );

    expect(ingestYoutubeUrlMock).toHaveBeenCalledWith("https://www.youtube.com/watch?v=demo789");
    expect(getYoutubeTranscriptFromApiMock).toHaveBeenCalledWith("demo789", "en");
    expect(screen.getByText("Auto ingested transcript.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "中文（翻译）" })).toBeInTheDocument();
  });

  test("shows the analysis workspace even when no persisted snapshot exists yet", async () => {
    getYoutubeDetailSummaryFromApiMock.mockResolvedValueOnce("新视频摘要。");
    getYoutubeTranscriptStatusFromApiMock.mockResolvedValueOnce({
      videoId: "fresh123",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [{ lang: "en", kind: "manual", source: "youtube" }],
      sourceLang: "en",
      transcriptVersion: "v1-fresh"
    });
    getYoutubeTranscriptFromApiMock.mockResolvedValueOnce({
      id: "youtube:fresh123:en:v1-fresh",
      videoId: "fresh123",
      lang: "en",
      version: "v1-fresh",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "Fresh transcript.", startMs: 0, durationMs: 1_000, endMs: 1_000 }
      ],
      segmentCount: 1,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });
    getYoutubeAnalysisSnapshotFromApiMock.mockRejectedValueOnce(new Error("snapshot missing"));

    const Page = (await import("../../app/youtube/[videoId]/page")).default;
    render(
      await Page({
        params: Promise.resolve({ videoId: "fresh123" })
      })
    );

    expect(screen.getByRole("heading", { name: "分析状态" })).toBeInTheDocument();
    expect(screen.getByText("字幕 ready")).toBeInTheDocument();
    expect(screen.getByText("概要 ready")).toBeInTheDocument();
    expect(screen.getByText("翻译 missing")).toBeInTheDocument();
    expect(screen.getByText("高光 missing")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "搜索视频分析" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "生成高光" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "小窗播放" })).toBeInTheDocument();
  });

  test("loads native alternate transcript only when another language exists", async () => {
    getYoutubeDetailSummaryFromApiMock.mockResolvedValueOnce("摘要");
    getYoutubeTranscriptStatusFromApiMock.mockResolvedValueOnce({
      videoId: "demo456",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [
        { lang: "en", kind: "manual", source: "youtube" },
        { lang: "zh-CN", kind: "manual", source: "youtube" }
      ],
      sourceLang: "en",
      nativeTargetLangs: ["zh-CN"],
      transcriptVersion: "v1-demo"
    });
    getYoutubeTranscriptFromApiMock.mockResolvedValueOnce({
      id: "youtube:demo456:en:v1-demo",
      videoId: "demo456",
      lang: "en",
      version: "v1-demo",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "Hello again.", startMs: 0, durationMs: 1_000, endMs: 1_000 }
      ],
      segmentCount: 1,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });
    getYoutubeWorkspaceTranscriptMock.mockResolvedValueOnce({
      id: "youtube:demo456:zh-CN:v1-demo",
      videoId: "demo456",
      lang: "zh-CN",
      version: "v1-demo",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "你好，再次见面。", startMs: 0, durationMs: 1_000, endMs: 1_000 }
      ],
      segmentCount: 1,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });

    const Page = (await import("../../app/youtube/[videoId]/page")).default;
    render(
      await Page({
        params: Promise.resolve({ videoId: "demo456" })
      })
    );

    expect(screen.getByRole("button", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "中文" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "中文（翻译）" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "中文" }));
    expect(getYoutubeWorkspaceTranscriptMock).toHaveBeenCalledWith("demo456", "zh-CN");
    expect(await screen.findByText("你好，再次见面。")).toBeInTheDocument();
  });

  test("keeps source transcript visible and shows an error when translation fails", async () => {
    getYoutubeDetailSummaryFromApiMock.mockResolvedValueOnce("摘要");
    getYoutubeTranscriptStatusFromApiMock.mockResolvedValueOnce({
      videoId: "demo999",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [{ lang: "en", kind: "manual", source: "youtube" }],
      sourceLang: "en",
      transcriptVersion: "v9-demo"
    });
    getYoutubeTranscriptFromApiMock.mockResolvedValueOnce({
      id: "youtube:demo999:en:v9-demo",
      videoId: "demo999",
      lang: "en",
      version: "v9-demo",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "Keep source visible.", startMs: 0, durationMs: 1_000, endMs: 1_000 }
      ],
      segmentCount: 1,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });
    translateYoutubeSegmentsMock.mockRejectedValueOnce(new Error("translation failed"));

    const Page = (await import("../../app/youtube/[videoId]/page")).default;
    render(
      await Page({
        params: Promise.resolve({ videoId: "demo999" })
      })
    );

    fireEvent.click(screen.getByRole("button", { name: "中文（翻译）" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("translation failed");
    expect(screen.getByText("Keep source visible.")).toBeInTheDocument();
  });

  test("shows the transcript failure reason instead of misleading missing state fallback", async () => {
    getYoutubeDetailSummaryFromApiMock.mockResolvedValueOnce(null);
    getYoutubeTranscriptStatusFromApiMock.mockResolvedValueOnce({
      videoId: "blocked123",
      transcriptStatus: "failed",
      transcriptReady: false,
      availableCaptionTracks: [],
      errorMessage: "YouTube blocked transcript access and requested sign-in verification."
    });

    const Page = (await import("../../app/youtube/[videoId]/page")).default;
    render(
      await Page({
        params: Promise.resolve({ videoId: "blocked123" })
      })
    );

    expect(ingestYoutubeUrlMock).not.toHaveBeenCalled();
    expect(screen.getByText("当前字幕状态：failed")).toBeInTheDocument();
    expect(
      screen.getByRole("alert", {
        name: ""
      })
    ).toHaveTextContent("YouTube blocked transcript access and requested sign-in verification.");
    expect(
      screen.getByText(
        "暂时无法生成摘要：YouTube blocked transcript access and requested sign-in verification."
      )
    ).toBeInTheDocument();
  });
});
