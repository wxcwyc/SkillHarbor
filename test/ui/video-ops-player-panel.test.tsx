import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { VideoOpsPlayerPanel } from "../../src/ui/clip/video-ops-player-panel";

afterEach(cleanup);

describe("VideoOpsPlayerPanel", () => {
  test("shows selected source identity and switches among multiple sources", () => {
    const onSourceChange = vi.fn();
    render(
      <VideoOpsPlayerPanel
        source={{ id: "video_asset_1", title: "Primary source", source: "youtube", transcriptStatus: "ready", mediaStatus: "ready" }}
        sources={[
          { id: "video_asset_1", title: "Primary source", source: "youtube", transcriptStatus: "ready", mediaStatus: "ready" },
          { id: "video_asset_2", title: "Second source", source: "local", transcriptStatus: "unavailable", mediaStatus: "ready" },
        ]}
        onSourceChange={onSourceChange}
      >
        <div>stage content</div>
      </VideoOpsPlayerPanel>,
    );

    expect(screen.getAllByText("Primary source")).toHaveLength(2);
    expect(screen.getByText("video_asset_1")).toBeInTheDocument();
    expect(screen.getByText("YouTube")).toBeInTheDocument();
    expect(screen.getByText("字幕可用")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "源视频素材" }), {
      target: { value: "video_asset_2" },
    });
    expect(onSourceChange).toHaveBeenCalledWith("video_asset_2");
  });
});
