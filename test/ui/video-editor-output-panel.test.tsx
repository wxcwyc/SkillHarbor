// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { VideoEditorOutputPanel } from "../../src/ui/clip/video-editor-output-panel";
import type { OutputPlan } from "../../src/video/output-plan/types";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function plan(): OutputPlan {
  return {
    id: "output_1",
    campaignId: "campaign_1",
    campaignVersion: 1,
    jobId: "job_1",
    revision: 1,
    schemaVersion: 1,
    status: "active",
    sourceAssetIds: ["asset_1"],
    angle: "探索",
    hypothesis: "测试",
    targetPlatform: "douyin",
    hook: "开场",
    storyline: [],
    caption: "文案",
    cta: "关注",
    riskNotes: [],
    diversityNotes: [],
    timeline: {
      schemaVersion: 1,
      clips: [],
      subtitles: [],
      narration: [],
      audio: {
        originalVolume: 1,
        voiceoverVolume: 0.9,
        voice: { language: "zh-CN", voice: "alloy", speed: 1 },
        bgm: null,
      },
      subtitleStyle: {
        preset: "clean",
        fontColor: "#FFFFFF",
        backgroundColor: "#000000",
        position: "bottom",
      },
    },
    delivery: {
      title: "成片",
      description: "",
      tags: [],
      aspectRatio: "9:16",
      subtitleMode: "burn_in",
      publicationChecklist: [],
    },
    createdAt: "2026-07-24T00:00:00.000Z",
    updatedAt: "2026-07-24T00:00:00.000Z",
  };
}

function props(tab: "AI 配音" | "解说字幕" | "BGM") {
  return {
    tab,
    plan: plan(),
    subtitleText: "",
    subtitleStyle: "clean" as const,
    narrationText: "",
    bgmUrl: "",
    bgmVolume: 0.3,
    aspectRatio: "9:16" as const,
    subtitleMode: "burn_in" as const,
    renderBusy: false,
    renderMessage: null,
    artifacts: [],
    onSubtitleTextChange: vi.fn(),
    onSubtitleStyleChange: vi.fn(),
    onAddSubtitle: vi.fn(),
    onUpdateSubtitle: vi.fn(),
    onDeleteSubtitle: vi.fn(),
    onNarrationTextChange: vi.fn(),
    onAddNarration: vi.fn(),
    onUpdateNarration: vi.fn(),
    onDeleteNarration: vi.fn(),
    onVoiceoverVolumeChange: vi.fn(),
    onVoiceSettingsChange: vi.fn(),
    onRetryNarrationVoiceover: vi.fn(),
    onRetryAllVoiceovers: vi.fn(),
    onRewriteNarration: vi.fn(),
    narrationRewriteBusy: false,
    onSubtitleAppearanceChange: vi.fn(),
    onBgmUrlChange: vi.fn(),
    onApplyBgm: vi.fn(),
    onRemoveBgm: vi.fn(),
    onOriginalVolumeChange: vi.fn(),
    onBgmVolumeChange: vi.fn(),
    onAspectRatioChange: vi.fn(),
    onSubtitleModeChange: vi.fn(),
    onDeliveryChange: vi.fn(),
    onRender: vi.fn(),
  };
}

describe("VideoEditorOutputPanel", () => {
  test("edits AI voice language, voice and speed at output-plan level", () => {
    const value = props("AI 配音");
    render(<VideoEditorOutputPanel {...value} />);

    fireEvent.change(screen.getByLabelText("配音语言"), { target: { value: "en-US" } });
    fireEvent.change(screen.getByLabelText("配音音色"), { target: { value: "nova" } });
    fireEvent.change(screen.getByLabelText("配音速度"), { target: { value: "1.25" } });

    expect(value.onVoiceSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ language: "en-US" }));
    expect(value.onVoiceSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ voice: "nova" }));
    expect(value.onVoiceSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ speed: 1.25 }));
  });

  test("edits subtitle color and position used by render", () => {
    const value = props("解说字幕");
    render(<VideoEditorOutputPanel {...value} />);

    fireEvent.change(screen.getByLabelText("字幕颜色"), { target: { value: "#FFE066" } });
    fireEvent.change(screen.getByLabelText("字幕位置"), { target: { value: "center" } });

    expect(value.onSubtitleAppearanceChange).toHaveBeenCalledWith(expect.objectContaining({ fontColor: "#FFE066" }));
    expect(value.onSubtitleAppearanceChange).toHaveBeenCalledWith(expect.objectContaining({ position: "center" }));
  });

  test("shows one narration-caption editor instead of separate subtitle and narration blocks", () => {
    const value = props("解说字幕");
    render(<VideoEditorOutputPanel {...value} />);

    expect(screen.getByRole("region", { name: "解说字幕编辑" })).toBeInTheDocument();
    expect(screen.getByLabelText("解说字幕文本")).toBeInTheDocument();
    expect(screen.queryByLabelText("字幕文本")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("解说文本")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重写整条解说" })).toBeInTheDocument();
  });

  test("rewrites the whole narration from the confirmed strategy without changing clips", () => {
    const value = props("解说字幕");
    value.plan.timeline.clips = [{
      id: "clip_1",
      candidateId: "candidate_1",
      sourceAssetId: "asset_1",
      videoPortraitId: "portrait_1",
      portraitTimelineUnitIds: ["unit_1"],
      evidenceIds: ["evidence_1"],
      startMs: 0,
      endMs: 5_000,
      role: "hook",
      title: "开场片段",
      reason: "建立内容",
      riskFlags: [],
      enabled: true,
    }];
    render(<VideoEditorOutputPanel {...value} />);

    fireEvent.click(screen.getByRole("button", { name: "重写整条解说" }));

    expect(value.onRewriteNarration).toHaveBeenCalledOnce();
  });

  test("previews the same narration-caption text with the selected AI voice", async () => {
    const value = props("AI 配音");
    value.plan.timeline.narration = [{
      id: "narration_1",
      startMs: 0,
      endMs: 3_000,
      text: "同一份解说字幕文案",
      evidenceIds: ["evidence_1"],
      voiceover: { status: "queued" },
    }];
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:voice-preview") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
    const fetchMock = vi.fn().mockResolvedValue(new Response(new Blob(["audio"]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(<VideoEditorOutputPanel {...value} />);

    fireEvent.click(screen.getByRole("button", { name: "试听" }));

    await waitFor(() => expect(screen.getByLabelText("AI 配音试听")).toHaveAttribute("src", "blob:voice-preview"));
    expect(fetchMock).toHaveBeenCalledWith("/api/video/voiceover-preview", expect.objectContaining({
      method: "POST",
      body: expect.stringContaining("同一份解说字幕文案"),
    }));
  });

  test("renders queued, generating, ready, failed, and degraded AI voiceover states with retry controls", () => {
    const value = props("AI 配音");
    value.plan.timeline.narration = [
      {
        id: "narration_queued",
        startMs: 0,
        endMs: 3_000,
        text: "等待生成文案",
        evidenceIds: ["evidence_1"],
        voiceover: { status: "queued" },
      },
      {
        id: "narration_generating",
        startMs: 3_000,
        endMs: 6_000,
        text: "生成中文案",
        evidenceIds: ["evidence_2"],
        voiceover: { status: "generating", generationId: "generation_1" },
      },
      {
        id: "narration_ready",
        startMs: 6_000,
        endMs: 9_000,
        text: "可播放文案",
        evidenceIds: ["evidence_3"],
        voiceover: { status: "ready", artifactId: "artifact_1", storagePath: "/tmp/voice.mp3" },
      },
      {
        id: "narration_failed",
        startMs: 9_000,
        endMs: 12_000,
        text: "失败文案",
        evidenceIds: ["evidence_4"],
        voiceover: { status: "failed", reason: "tts_generation_failed" },
      },
      {
        id: "narration_degraded",
        startMs: 12_000,
        endMs: 15_000,
        text: "降级文案",
        evidenceIds: ["evidence_5"],
        voiceover: { status: "degraded", reason: "tts_provider_unavailable" },
      },
    ];

    render(<VideoEditorOutputPanel {...value} />);

    expect(screen.getByText("等待生成")).toBeInTheDocument();
    expect(screen.getByText("生成中")).toBeInTheDocument();
    expect(screen.getByText("可播放")).toBeInTheDocument();
    expect(screen.getByText("AI 配音生成失败")).toBeInTheDocument();
    expect(screen.getByText("AI 配音服务未配置或暂时不可用")).toBeInTheDocument();
    expect(screen.getByLabelText("AI 配音 narration_ready")).toHaveAttribute(
      "src",
      "/api/video/output-plans/output_1/voiceover/narration_ready",
    );
    expect(screen.getAllByRole("button", { name: "重试生成" })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "重新生成全部" })).toBeInTheDocument();
  });

  test("retries a single narration or the whole plan voiceover queue explicitly", () => {
    const value = props("AI 配音");
    value.plan.timeline.narration = [{
      id: "narration_failed",
      startMs: 0,
      endMs: 3_000,
      text: "失败文案",
      evidenceIds: ["evidence_1"],
      voiceover: { status: "failed", reason: "tts_generation_failed" },
    }];

    render(<VideoEditorOutputPanel {...value} />);

    fireEvent.click(screen.getByRole("button", { name: "重试生成" }));
    fireEvent.click(screen.getByRole("button", { name: "重新生成全部" }));

    expect(value.onRetryNarrationVoiceover).toHaveBeenCalledWith("narration_failed");
    expect(value.onRetryAllVoiceovers).toHaveBeenCalledOnce();
  });
});
