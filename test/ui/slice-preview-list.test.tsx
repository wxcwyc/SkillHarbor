import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { SlicePreviewList } from "../../src/ui/clip/slice-preview-list";

afterEach(cleanup);

const item = {
  id: "slice_1",
  sourceAssetId: "asset_1",
  startMs: 10_125,
  endMs: 22_875,
  role: "hook",
  semanticSummary: "残局反杀成功",
  valueDimensions: ["skill", "emotion"],
  suggestedUses: ["hook"],
};

describe("SlicePreviewList", () => {
  test("shows a thumbnail, Chinese role and time range", () => {
    render(<SlicePreviewList items={[item]} selectedId="slice_1" />);

    const card = screen.getByRole("button", { name: /残局反杀成功/ });
    expect(card).toHaveAttribute("aria-current", "true");
    expect(screen.getAllByText("开场吸引力").length).toBeGreaterThan(0);
    expect(screen.getByText("0:10-0:22")).toBeInTheDocument();
    expect(screen.getByRole("presentation")).toHaveAttribute(
      "src",
      "/api/video/slice-thumbnail?assetId=asset_1&timestampMs=10125",
    );
  });

  test("selects the clicked slice", () => {
    const onSelect = vi.fn();
    render(<SlicePreviewList items={[item]} onSelect={onSelect} />);

    fireEvent.click(screen.getByRole("button", { name: /残局反杀成功/ }));

    expect(onSelect).toHaveBeenCalledWith(item);
  });

  test("uses the materialized thumbnail and returns its local preview", () => {
    const onSelect = vi.fn();
    const materializedItem = {
      ...item,
      thumbnailUrl: "/api/video/slice-thumbnail?segmentId=segment_1",
      materializationStatusLabel: "已完成",
      materializedPreview: {
        segmentId: "segment_1",
        playbackUrl: "/api/video/materialized-segments/segment_1",
        thumbnailUrl: "/api/video/slice-thumbnail?segmentId=segment_1",
        sourceStartMs: item.startMs,
        sourceEndMs: item.endMs,
        durationMs: item.endMs - item.startMs,
      },
    };
    render(<SlicePreviewList items={[materializedItem]} onSelect={onSelect} />);

    expect(screen.getByRole("presentation")).toHaveAttribute("src", materializedItem.thumbnailUrl);
    expect(screen.getByText("已完成")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /残局反杀成功/ }));
    expect(onSelect).toHaveBeenCalledWith(materializedItem);
  });
});
