import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { OutputPreviewStrip } from "../../src/ui/clip/output-preview-strip";

afterEach(cleanup);

describe("OutputPreviewStrip", () => {
  test("shows output thumbnails and selects a plan for immediate preview", () => {
    const onSelect = vi.fn();
    render(
      <OutputPreviewStrip
        activeId="output_2"
        items={[
          {
            id: "output_1",
            label: "方案 1",
            title: "操作视角",
            targetPlatform: "抖音",
            durationMs: 18_000,
            clipCount: 2,
            sourceAssetId: "video_asset_1",
            thumbnailMs: 4_000,
          },
          {
            id: "output_2",
            label: "方案 2",
            title: "决策视角",
            targetPlatform: "抖音",
            durationMs: 12_000,
            clipCount: 1,
            sourceAssetId: "video_asset_1",
            thumbnailMs: 15_000,
          },
        ]}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByRole("region", { name: "成片方案预览" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "预览方案 决策视角" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByAltText("操作视角缩略图")).toHaveAttribute(
      "src",
      "/api/video/slice-thumbnail?assetId=video_asset_1&timestampMs=4000",
    );
    expect(screen.getByText("18 秒 · 2 个片段")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "预览方案 操作视角" }));

    expect(onSelect).toHaveBeenCalledWith("output_1");
  });

  test("shows the latest generated video for each output in publication mode", () => {
    const onSelect = vi.fn();
    render(
      <OutputPreviewStrip
        mode="renders"
        activeId="output_2"
        items={[
          {
            id: "output_1",
            label: "方案 1",
            title: "操作视角",
            targetPlatform: "抖音",
            durationMs: 18_000,
            clipCount: 2,
            sourceAssetId: "video_asset_1",
            thumbnailMs: 4_000,
            videoUrl: "/api/video/artifacts/video_1",
          },
          {
            id: "output_2",
            label: "方案 2",
            title: "决策视角",
            targetPlatform: "抖音",
            durationMs: 12_000,
            clipCount: 1,
            sourceAssetId: "video_asset_1",
            thumbnailMs: 15_000,
            videoUrl: "/api/video/artifacts/video_2",
          },
        ]}
        onSelect={onSelect}
      />,
    );

    expect(screen.getByRole("region", { name: "已生成成片" })).toBeInTheDocument();
    expect(screen.getAllByText("已生成")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "预览最终成片 操作视角" }));
    expect(onSelect).toHaveBeenCalledWith("output_1");
  });
});
