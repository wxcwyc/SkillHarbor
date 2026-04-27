import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const getYoutubeDetailSummaryMock = vi.hoisted(() => vi.fn());
const getYoutubeTranscriptStatusMock = vi.hoisted(() => vi.fn());
const getYoutubeTranscriptMock = vi.hoisted(() => vi.fn());
const getYoutubeHighlightsMock = vi.hoisted(() => vi.fn());
const ingestYoutubeVideoMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/youtube/client", () => ({
  getYoutubeDetailSummary: getYoutubeDetailSummaryMock,
  getYoutubeTranscriptStatus: getYoutubeTranscriptStatusMock,
  getYoutubeTranscript: getYoutubeTranscriptMock,
  getYoutubeHighlights: getYoutubeHighlightsMock,
  ingestYoutubeVideo: ingestYoutubeVideoMock
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("youtube video page", () => {
  test("shows summary, fetches transcript status, renders source transcript, shows translation switch, and does not auto-generate highlights", async () => {
    getYoutubeDetailSummaryMock.mockResolvedValueOnce("这是视频摘要。");
    getYoutubeTranscriptStatusMock.mockResolvedValueOnce({
      videoId: "demo123",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [{ lang: "en", kind: "manual", source: "youtube" }],
      sourceLang: "en",
      transcriptVersion: "v1-demo"
    });
    getYoutubeTranscriptMock.mockResolvedValueOnce({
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

    const Page = (await import("../../app/youtube/[videoId]/page")).default;
    render(
      await Page({
        params: Promise.resolve({ videoId: "demo123" })
      })
    );

    expect(screen.getByRole("heading", { name: "视频详情" })).toBeInTheDocument();
    expect(screen.getByTitle("YouTube player")).toHaveAttribute(
      "src",
      expect.stringContaining("/embed/demo123")
    );
    expect(screen.getByRole("heading", { name: "视频概要" })).toBeInTheDocument();
    expect(screen.getByText("这是视频摘要。")).toBeInTheDocument();
    expect(getYoutubeTranscriptStatusMock).toHaveBeenCalledWith("demo123");
    expect(ingestYoutubeVideoMock).not.toHaveBeenCalled();
    expect(getYoutubeTranscriptMock).toHaveBeenCalledWith("demo123", "en");
    expect(screen.getByText("Hello world.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "中文（翻译）" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "生成高光" })).toBeInTheDocument();
    expect(getYoutubeHighlightsMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "跳转到字幕 1" }));
    expect(screen.getByTitle("YouTube player")).toHaveAttribute(
      "src",
      expect.stringContaining("start=0")
    );

    fireEvent.click(screen.getByRole("button", { name: "生成高光" }));
    expect(getYoutubeHighlightsMock).toHaveBeenCalledWith("demo123");
    fireEvent.click(await screen.findByRole("button", { name: "跳转到高光 Intro hook" }));
    expect(screen.getByTitle("YouTube player")).toHaveAttribute(
      "src",
      expect.stringContaining("start=5")
    );
  });


  test("auto-ingests transcript state when the video is missing local transcript data", async () => {
    getYoutubeDetailSummaryMock.mockResolvedValueOnce("这是视频摘要。");
    getYoutubeTranscriptStatusMock.mockResolvedValueOnce({
      videoId: "demo789",
      transcriptStatus: "missing",
      transcriptReady: false,
      availableCaptionTracks: []
    });
    ingestYoutubeVideoMock.mockResolvedValueOnce({
      videoId: "demo789",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [{ lang: "en", kind: "manual", source: "youtube" }],
      sourceLang: "en",
      transcriptVersion: "v2-demo"
    });
    getYoutubeTranscriptMock.mockResolvedValueOnce({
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

    expect(ingestYoutubeVideoMock).toHaveBeenCalledWith("demo789");
    expect(getYoutubeTranscriptMock).toHaveBeenCalledWith("demo789", "en");
    expect(screen.getByText("Auto ingested transcript.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "中文（翻译）" })).toBeInTheDocument();
  });

  test("shows native alternate language switch only when another language exists", async () => {
    getYoutubeDetailSummaryMock.mockResolvedValueOnce("摘要");
    getYoutubeTranscriptStatusMock.mockResolvedValueOnce({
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
    getYoutubeTranscriptMock.mockResolvedValueOnce({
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

    const Page = (await import("../../app/youtube/[videoId]/page")).default;
    render(
      await Page({
        params: Promise.resolve({ videoId: "demo456" })
      })
    );

    expect(screen.getByRole("button", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "中文" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "中文（翻译）" })).not.toBeInTheDocument();
  });
});
