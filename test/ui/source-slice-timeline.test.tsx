import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import {
  SourceSliceTimeline,
  assignSourceSliceLanes,
} from "../../src/ui/clip/source-slice-timeline";
import type { TimelineClip } from "../../src/ui/clip/editor-timeline";

afterEach(cleanup);

function makeClip(
  id: string,
  startMs: number,
  endMs: number,
  enabled = true,
): TimelineClip {
  return {
    id,
    title: `片段 ${id}`,
    startMs,
    endMs,
    score: 0.8,
    color: "#bf5a36",
    enabled,
  };
}

describe("assignSourceSliceLanes", () => {
  test("separates overlapping clips and reuses lanes after a clip ends", () => {
    const assigned = assignSourceSliceLanes([
      makeClip("a", 1_000, 5_000),
      makeClip("b", 3_000, 6_000),
      makeClip("c", 6_000, 8_000),
    ]);

    expect(assigned.map(({ clip, lane }) => [clip.id, lane])).toEqual([
      ["a", 0],
      ["b", 1],
      ["c", 0],
    ]);
  });
});

describe("SourceSliceTimeline", () => {
  test("renders only enabled clips in compact non-overlapping lanes", () => {
    render(
      <SourceSliceTimeline
        durationMs={10_000}
        currentMs={2_000}
        clips={[
          makeClip("a", 1_000, 5_000),
          makeClip("b", 3_000, 6_000, false),
        ]}
        selectedClipId="a"
        onSeek={vi.fn()}
        onSelectClip={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "选择已选片段 片段 a" })).toHaveAttribute("data-lane", "0");
    expect(screen.getByRole("button", { name: "选择已选片段 片段 a" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /片段 b/ })).not.toBeInTheDocument();
    expect(screen.getByTestId("source-slice-track")).toHaveStyle({ height: "26px" });
    expect(screen.getByText("已选 1")).toBeInTheDocument();
    expect(screen.queryByText("全部候选 2")).not.toBeInTheDocument();
  });

  test("shows a clear empty state when no clips are enabled", () => {
    render(
      <SourceSliceTimeline
        durationMs={10_000}
        currentMs={0}
        clips={[makeClip("backup", 1_000, 5_000, false)]}
        onSeek={vi.fn()}
        onSelectClip={vi.fn()}
      />,
    );

    expect(screen.getByText("暂无已选片段")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /片段 backup/ })).not.toBeInTheDocument();
  });

  test("selects, seeks, and trims the current candidate", () => {
    const clip = makeClip("a", 1_000, 5_000);
    const onSelectClip = vi.fn();
    const onSeek = vi.fn();
    const onUpdateClip = vi.fn();
    const onCommitClip = vi.fn();
    render(
      <SourceSliceTimeline
        durationMs={10_000}
        currentMs={2_000}
        clips={[clip]}
        selectedClipId="a"
        onSeek={onSeek}
        onSelectClip={onSelectClip}
        onUpdateClip={onUpdateClip}
        onCommitClip={onCommitClip}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "选择已选片段 片段 a" }));
    expect(onSelectClip).toHaveBeenCalledWith(clip);

    const track = screen.getByTestId("source-slice-track");
    vi.spyOn(track, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      top: 0,
      left: 0,
      right: 100,
      bottom: 80,
      toJSON: () => ({}),
    });

    fireEvent.click(track, { clientX: 75 });
    expect(onSeek).toHaveBeenCalledWith(7_500);

    fireEvent.pointerDown(screen.getByLabelText("调整 片段 a 结束时间"), {
      pointerId: 1,
      clientX: 50,
    });
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 80 }));
    fireEvent.pointerUp(window);

    expect(onUpdateClip).toHaveBeenCalledWith("a", { endMs: 8_000 });
    expect(onCommitClip).toHaveBeenCalledWith(
      "a",
      { endMs: 8_000 },
      { startMs: 1_000, endMs: 5_000 },
    );
  });

  test("allows millisecond-precision trims while keeping the range valid", () => {
    const clip = makeClip("a", 1_000, 5_000);
    const onUpdateClip = vi.fn();
    render(
      <SourceSliceTimeline
        durationMs={10_000}
        currentMs={0}
        clips={[clip]}
        selectedClipId="a"
        onSeek={vi.fn()}
        onSelectClip={vi.fn()}
        onUpdateClip={onUpdateClip}
      />,
    );

    const track = screen.getByTestId("source-slice-track");
    vi.spyOn(track, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      width: 10_000,
      height: 80,
      top: 0,
      left: 0,
      right: 10_000,
      bottom: 80,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(screen.getByLabelText("调整 片段 a 结束时间"), {
      pointerId: 1,
      clientX: 5_000,
    });
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 1_001 }));
    fireEvent.pointerUp(window);

    expect(onUpdateClip).toHaveBeenCalledWith("a", { endMs: 1_001 });
  });

  test("supports keyboard seeking on the source track", () => {
    const onSeek = vi.fn();
    render(
      <SourceSliceTimeline
        durationMs={10_000}
        currentMs={5_000}
        clips={[makeClip("a", 1_000, 5_000)]}
        onSeek={onSeek}
        onSelectClip={vi.fn()}
      />,
    );

    const track = screen.getByRole("slider", { name: "源视频时间位置" });
    fireEvent.keyDown(track, { key: "ArrowRight" });
    fireEvent.keyDown(track, { key: "ArrowLeft" });
    fireEvent.keyDown(track, { key: "Home" });
    fireEvent.keyDown(track, { key: "End" });

    expect(onSeek).toHaveBeenNthCalledWith(1, 6_000);
    expect(onSeek).toHaveBeenNthCalledWith(2, 4_000);
    expect(onSeek).toHaveBeenNthCalledWith(3, 0);
    expect(onSeek).toHaveBeenNthCalledWith(4, 10_000);
  });

  test("removes active trim listeners when unmounted", () => {
    const onUpdateClip = vi.fn();
    const onCommitClip = vi.fn();
    const view = render(
      <SourceSliceTimeline
        durationMs={10_000}
        currentMs={0}
        clips={[makeClip("a", 1_000, 5_000)]}
        selectedClipId="a"
        onSeek={vi.fn()}
        onSelectClip={vi.fn()}
        onUpdateClip={onUpdateClip}
        onCommitClip={onCommitClip}
      />,
    );

    fireEvent.pointerDown(screen.getByLabelText("调整 片段 a 结束时间"), {
      pointerId: 1,
      clientX: 50,
    });
    view.unmount();
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 80 }));
    fireEvent.pointerUp(window);

    expect(onUpdateClip).not.toHaveBeenCalled();
    expect(onCommitClip).not.toHaveBeenCalled();
  });
});
