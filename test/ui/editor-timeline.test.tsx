import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { EditorTimeline, type TimelineClip } from "../../src/ui/clip/editor-timeline";

afterEach(cleanup);

function makeClip(): TimelineClip {
  return {
    id: "clip_1",
    title: "Hook clip",
    startMs: 1_000,
    endMs: 8_000,
    score: 0.8,
    color: "#bf5a36",
    enabled: true,
  };
}

describe("EditorTimeline", () => {
  test("uses one professional four-track editing surface", () => {
    render(
      <EditorTimeline
        durationMs={10_000}
        currentMs={2_000}
        clips={[makeClip()]}
        subtitles={[{
          id: "caption_1",
          clipId: "clip_1",
          startMs: 1_000,
          endMs: 8_000,
          text: "同一份解说字幕",
          stylePreset: "clean",
        }]}
        narration={[{
          id: "narration_1",
          clipId: "clip_1",
          startMs: 1_000,
          endMs: 2_000,
          text: "等待生成",
          evidenceIds: ["evidence_1"],
          voiceover: { status: "queued" },
        }, {
          id: "narration_2",
          clipId: "clip_1",
          startMs: 2_000,
          endMs: 3_000,
          text: "生成中",
          evidenceIds: ["evidence_2"],
          voiceover: { status: "generating", generationId: "generation_1" },
        }, {
          id: "narration_3",
          clipId: "clip_1",
          startMs: 3_000,
          endMs: 4_000,
          text: "已生成",
          evidenceIds: ["evidence_3"],
          voiceover: { status: "ready", artifactId: "artifact_1", storagePath: "/tmp/voice.mp3" },
        }, {
          id: "narration_4",
          clipId: "clip_1",
          startMs: 4_000,
          endMs: 5_000,
          text: "生成失败",
          evidenceIds: ["evidence_4"],
          voiceover: { status: "failed", reason: "tts_generation_failed" },
        }, {
          id: "narration_5",
          clipId: "clip_1",
          startMs: 5_000,
          endMs: 6_000,
          text: "服务不可用",
          evidenceIds: ["evidence_5"],
          voiceover: { status: "degraded", reason: "tts_provider_unavailable" },
        }]}
        onSeek={vi.fn()}
        onSelectClip={vi.fn()}
      />,
    );

    expect(screen.getByRole("region", { name: "专业时间轴" })).toBeInTheDocument();
    for (const label of ["视频", "解说字幕", "AI 配音", "BGM"]) {
      expect(screen.getByText(label, { selector: "[data-track-label]" })).toBeInTheDocument();
    }
    expect(screen.queryByText("字幕", { selector: "[data-track-label]" })).not.toBeInTheDocument();
    for (const label of ["等待生成", "生成中", "已生成", "生成失败", "服务不可用"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText("导出时生成")).not.toBeInTheDocument();
  });

  test("exposes focused editing controls and clip reordering", () => {
    const onTogglePlayback = vi.fn();
    const onSplitClip = vi.fn();
    const onDeleteClip = vi.fn();
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const onMoveClip = vi.fn();
    const onReorderClip = vi.fn();
    const first = makeClip();
    const second = { ...makeClip(), id: "clip_2", title: "Payoff clip", startMs: 8_000, endMs: 10_000 };
    render(
      <EditorTimeline
        durationMs={10_000}
        currentMs={2_000}
        clips={[first, second]}
        selectedClipId={first.id}
        canSplit
        canDelete
        canUndo
        canRedo
        onTogglePlayback={onTogglePlayback}
        onSplitClip={onSplitClip}
        onDeleteClip={onDeleteClip}
        onUndo={onUndo}
        onRedo={onRedo}
        onMoveClip={onMoveClip}
        onReorderClip={onReorderClip}
        onSeek={vi.fn()}
        onSelectClip={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "播放成片" }));
    fireEvent.click(screen.getByRole("button", { name: "切割片段" }));
    fireEvent.click(screen.getByRole("button", { name: "删除片段" }));
    fireEvent.click(screen.getByRole("button", { name: "撤销编辑" }));
    fireEvent.click(screen.getByRole("button", { name: "重做编辑" }));
    expect(screen.getByRole("button", { name: "片段前移" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "片段后移" }));

    expect(onTogglePlayback).toHaveBeenCalledOnce();
    expect(onSplitClip).toHaveBeenCalledOnce();
    expect(onDeleteClip).toHaveBeenCalledOnce();
    expect(onUndo).toHaveBeenCalledOnce();
    expect(onRedo).toHaveBeenCalledOnce();
    expect(onMoveClip).toHaveBeenCalledWith("clip_1", 1);

    const dataTransfer = {
      value: "",
      setData: vi.fn((_type: string, value: string) => { dataTransfer.value = value; }),
      getData: vi.fn(() => dataTransfer.value),
    };
    fireEvent.dragStart(screen.getByTestId("timeline-clip-clip_1"), { dataTransfer });
    fireEvent.dragOver(screen.getByTestId("timeline-clip-clip_2"), { dataTransfer });
    fireEvent.drop(screen.getByTestId("timeline-clip-clip_2"), { dataTransfer });

    expect(onReorderClip).toHaveBeenCalledWith("clip_1", "clip_2");
  });

  test("changes timeline zoom without mutating clip data", () => {
    const clip = makeClip();
    const onZoomChange = vi.fn();
    render(
      <EditorTimeline
        durationMs={10_000}
        currentMs={0}
        clips={[clip]}
        zoom={1}
        onZoomChange={onZoomChange}
        onSeek={vi.fn()}
        onSelectClip={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "放大时间轴" }));
    fireEvent.click(screen.getByRole("button", { name: "缩小时间轴" }));

    expect(onZoomChange).toHaveBeenNthCalledWith(1, 1.25);
    expect(onZoomChange).toHaveBeenNthCalledWith(2, 0.8);
    expect(clip).toMatchObject({ startMs: 1_000, endMs: 8_000 });
  });

  test("selects a clip through an accessible timeline control", () => {
    const clip = makeClip();
    const onSelectClip = vi.fn();
    render(<EditorTimeline durationMs={10_000} currentMs={0} clips={[clip]} onSeek={vi.fn()} onSelectClip={onSelectClip} />);

    fireEvent.click(screen.getByRole("button", { name: "选择片段 Hook clip" }));

    expect(onSelectClip).toHaveBeenCalledWith(clip);
  });

  test("calls clip trim callback when a clip edge is dragged", () => {
    const onUpdateClip = vi.fn();
    const onCommitClip = vi.fn();
    const clip = makeClip();
    render(
      <EditorTimeline
        durationMs={10_000}
        currentMs={0}
        clips={[clip]}
        selectedClipId={clip.id}
        onSeek={vi.fn()}
        onSelectClip={vi.fn()}
        onUpdateClip={onUpdateClip}
        onCommitClip={onCommitClip}
      />
    );
    const track = screen.getByTestId("clip-timeline-track");
    vi.spyOn(track, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      width: 100,
      height: 52,
      top: 0,
      left: 0,
      right: 100,
      bottom: 52,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(screen.getByLabelText("调整 Hook clip 结束时间"), { pointerId: 1, clientX: 80 });
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 90 }));
    fireEvent.pointerUp(window);

    expect(onUpdateClip).toHaveBeenCalledWith("clip_1", { endMs: 9_000 });
    expect(onCommitClip).toHaveBeenCalledWith(
      "clip_1",
      { endMs: 9_000 },
      { startMs: 1_000, endMs: 8_000 },
    );
  });
});
