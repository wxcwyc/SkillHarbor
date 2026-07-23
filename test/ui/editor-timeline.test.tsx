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
