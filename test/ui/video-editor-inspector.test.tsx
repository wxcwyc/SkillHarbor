// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { VideoEditorInspector } from "../../src/ui/clip/video-editor-inspector";

describe("VideoEditorInspector", () => {
  test("uses the production campaign editing tabs without duplicate narration and subtitle entries", () => {
    render(
      <VideoEditorInspector editing campaignMode renderPanel={() => null}>
        <div>片段设置</div>
      </VideoEditorInspector>,
    );

    expect(screen.getByRole("tab", { name: "解说字幕" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "AI 配音" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "BGM" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "字幕" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "解说" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "音频" })).not.toBeInTheDocument();
  });
});
