// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { VideoEditorOutputPanel } from "../../src/ui/clip/video-editor-output-panel";
import { VideoPublicationPanel } from "../../src/ui/clip/video-publication-panel";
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
    activeLanguage: "zh-CN",
    narrationVariants: {},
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

function props(tab: "AI 配音" | "解说字幕" | "BGM" | "画面") {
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
    onVoiceoverModeChange: vi.fn(),
    onLanguageChange: vi.fn(),
    languageSwitchBusy: false,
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
    onRegeneratePublication: vi.fn(),
    publicationGenerationBusy: false,
    onRender: vi.fn(),
  };
}

describe("VideoEditorOutputPanel", () => {
  test("edits and regenerates the complete publication package", () => {
    const value = props("AI 配音");
    value.plan.delivery = {
      ...value.plan.delivery,
      title: "主标题",
      alternativeTitles: ["备选一", "备选二"],
      coverText: "封面价值",
      description: "发布描述",
      tags: ["游戏", "推荐"],
      pinnedComment: "你更想看什么？",
      missingInformation: ["账号定位"],
      generation: {
        status: "succeeded",
        promptVersion: "publication-v1",
        validationErrors: [],
      },
    };

    render(<VideoPublicationPanel
      {...value}
      artifacts={[{ kind: "delivery", downloadUrl: "/api/video/artifacts/stale-delivery" }]}
    />);
    fireEvent.click(screen.getByRole("button", { name: "重新生成发布文案" }));
    fireEvent.change(screen.getByLabelText("备选标题 1"), { target: { value: "新备选" } });

    expect(value.onRegeneratePublication).toHaveBeenCalledTimes(1);
    expect(value.onDeliveryChange).toHaveBeenCalledWith(expect.objectContaining({
      alternativeTitles: ["新备选", "备选二"],
    }));
    expect(screen.getByText("账号定位")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "下载发布清单" })).toHaveAttribute(
      "href",
      `/api/video/output-plans/${value.plan.id}/publication`,
    );
    expect(screen.getByRole("link", { name: "下载发布清单" })).not.toHaveAttribute(
      "href",
      "/api/video/artifacts/stale-delivery",
    );
  });

  test("switches between persisted narration languages and edits AI voice and speed", () => {
    const value = props("AI 配音");
    Object.assign(value.plan, {
      activeLanguage: "zh-CN",
      narrationVariants: {
        "zh-CN": { language: "zh-CN" },
        "en-US": { language: "en-US" },
      },
    });
    render(<VideoEditorOutputPanel {...value} />);

    fireEvent.change(screen.getByLabelText("配音语言"), { target: { value: "en-US" } });
    fireEvent.change(screen.getByLabelText("配音音色"), { target: { value: "nova" } });
    fireEvent.change(screen.getByLabelText("配音速度"), { target: { value: "1.25" } });

    expect(value.onLanguageChange).toHaveBeenCalledWith("en-US");
    expect(value.onVoiceSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ voice: "nova" }));
    expect(value.onVoiceSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ speed: 1.25 }));
    expect(screen.getByRole("option", { name: "Marin（官方推荐）" })).toHaveValue("marin");
    expect(screen.getByRole("option", { name: "Cedar（官方推荐）" })).toHaveValue("cedar");
  });

  test("shows the recommended voiceover strategy and allows a manual mode override", () => {
    const value = props("AI 配音");
    value.plan.timeline.audio.voiceoverMode = "commentary";
    value.plan.timeline.audio.voiceoverStrategy = {
      source: "system",
      version: "voiceover-policy-v1",
      contentType: "game",
      objective: "growth",
      reason: "根据 game 内容类型推荐",
    };
    render(<VideoEditorOutputPanel {...value} />);

    expect(screen.getByText("系统推荐")).toBeInTheDocument();
    expect(screen.getByText("根据 game 内容类型推荐")).toBeInTheDocument();
    expect(screen.getByText("短评配音会在前半段结束，其余部分保留原声。")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("配音方式"), { target: { value: "replacement" } });
    expect(value.onVoiceoverModeChange).toHaveBeenCalledWith("replacement");
  });

  test("disables AI-only controls when the plan keeps original audio", () => {
    const value = props("AI 配音");
    value.plan.timeline.audio.voiceoverMode = "original";
    value.plan.timeline.audio.voiceoverStrategy = {
      source: "user_override",
      version: "voiceover-policy-v1",
      contentType: "knowledge",
      objective: "education",
      reason: "用户选择保留原声",
    };
    render(<VideoEditorOutputPanel {...value} />);

    expect(screen.getByText("人工设置")).toBeInTheDocument();
    expect(screen.getByText("当前保留素材原声，不会调用 AI 配音服务。")).toBeInTheDocument();
    expect(screen.getByLabelText("配音音色")).toBeDisabled();
    expect(screen.getByLabelText("配音速度")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "重新生成全部" })).not.toBeInTheDocument();
  });

  test("disables a narration language whose generation failed", () => {
    const value = props("AI 配音");
    Object.assign(value.plan, {
      activeLanguage: "zh-CN",
      narrationVariants: {
        "zh-CN": {
          language: "zh-CN",
          subtitles: [],
          narration: [{
            id: "narration_zh",
            startMs: 0,
            endMs: 3_000,
            text: "中文解说",
            evidenceIds: [],
            voiceover: { status: "queued" },
          }],
          voice: { language: "zh-CN", voice: "alloy", speed: 1 },
          narrationGeneration: {
            status: "succeeded",
            mode: "llm",
            promptVersion: "narration-v3",
            attemptCount: 1,
            validationErrors: [],
          },
        },
        "en-US": {
          language: "en-US",
          subtitles: [],
          narration: [],
          voice: { language: "en-US", voice: "alloy", speed: 1 },
          narrationGeneration: {
            status: "failed",
            mode: "llm",
            promptVersion: "narration-v3",
            attemptCount: 3,
            validationErrors: [{ code: "VOICEOVER_LENGTH_INVALID", message: "英文文案过长" }],
          },
        },
      },
    });

    render(<VideoEditorOutputPanel {...value} />);

    expect(screen.getByRole("option", { name: "中文" })).toBeEnabled();
    expect(screen.getByRole("option", { name: "English" })).toBeDisabled();
  });

  test("edits subtitle size, effect, color, position, and margin used by render", () => {
    const value = props("解说字幕");
    render(<VideoEditorOutputPanel {...value} />);

    fireEvent.change(screen.getByLabelText("字幕字号"), { target: { value: "42" } });
    fireEvent.change(screen.getByLabelText("字幕效果"), { target: { value: "shadow" } });
    fireEvent.change(screen.getByLabelText("字幕颜色"), { target: { value: "#FFE066" } });
    fireEvent.change(screen.getByLabelText("字幕位置"), { target: { value: "center" } });
    fireEvent.change(screen.getByLabelText("字幕边缘距离"), { target: { value: "96" } });

    expect(value.onSubtitleAppearanceChange).toHaveBeenCalledWith(expect.objectContaining({ fontSize: 42 }));
    expect(value.onSubtitleAppearanceChange).toHaveBeenCalledWith(expect.objectContaining({ effect: "shadow" }));
    expect(value.onSubtitleAppearanceChange).toHaveBeenCalledWith(expect.objectContaining({ fontColor: "#FFE066" }));
    expect(value.onSubtitleAppearanceChange).toHaveBeenCalledWith(expect.objectContaining({ position: "center" }));
    expect(value.onSubtitleAppearanceChange).toHaveBeenCalledWith(expect.objectContaining({ marginV: 96 }));
  });

  test("shows one narration-caption editor instead of separate subtitle and narration blocks", () => {
    const value = props("解说字幕");
    value.plan.timeline.narration = [{
      id: "narration_full",
      startMs: 0,
      endMs: 5_000,
      text: "这是一篇完整口播。",
      evidenceIds: ["evidence_1"],
      voiceover: { status: "queued" },
    }];
    render(<VideoEditorOutputPanel {...value} />);

    expect(screen.getByRole("region", { name: "解说字幕编辑" })).toBeInTheDocument();
    expect(screen.getByLabelText("编辑解说字幕 这是一篇完整口播。")).toBeInTheDocument();
    expect(screen.queryByLabelText("字幕文本")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("解说文本")).not.toBeInTheDocument();
    expect(screen.queryByText("添加到当前片段")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重写整条解说" })).toBeInTheDocument();
    expect(screen.getByText("一篇完整口播，对应一条连续配音")).toBeInTheDocument();
  });

  test("shows an explicit recoverable error when narration generation failed", () => {
    const value = props("解说字幕");
    value.plan.narrationGeneration = {
      status: "failed",
      mode: "llm",
      promptVersion: "narration-v3",
      attemptCount: 3,
      validationErrors: [{ code: "CTA_MISSING", message: "结尾没有落实确认的行动引导" }],
    };

    render(<VideoEditorOutputPanel {...value} />);

    expect(screen.getByRole("alert")).toHaveTextContent("解说生成失败");
    expect(screen.getByRole("alert")).toHaveTextContent("分镜和片段方案已保留");
    expect(screen.getByRole("button", { name: "重新生成解说" })).toBeInTheDocument();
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
