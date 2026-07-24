// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { VideoEditorOutputPanel } from "../../src/ui/clip/video-editor-output-panel";
import type { OutputPlan } from "../../src/video/output-plan/types";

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

function props(tab: "音频" | "字幕") {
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
    const value = props("音频");
    render(<VideoEditorOutputPanel {...value} />);

    fireEvent.change(screen.getByLabelText("配音语言"), { target: { value: "en-US" } });
    fireEvent.change(screen.getByLabelText("配音音色"), { target: { value: "nova" } });
    fireEvent.change(screen.getByLabelText("配音速度"), { target: { value: "1.25" } });

    expect(value.onVoiceSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ language: "en-US" }));
    expect(value.onVoiceSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ voice: "nova" }));
    expect(value.onVoiceSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ speed: 1.25 }));
  });

  test("edits subtitle color and position used by render", () => {
    const value = props("字幕");
    render(<VideoEditorOutputPanel {...value} />);

    fireEvent.change(screen.getByLabelText("字幕颜色"), { target: { value: "#FFE066" } });
    fireEvent.change(screen.getByLabelText("字幕位置"), { target: { value: "center" } });

    expect(value.onSubtitleAppearanceChange).toHaveBeenCalledWith(expect.objectContaining({ fontColor: "#FFE066" }));
    expect(value.onSubtitleAppearanceChange).toHaveBeenCalledWith(expect.objectContaining({ position: "center" }));
  });
});
