// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";

import { VideoEditorInspector } from "../../src/ui/clip/video-editor-inspector";

afterEach(cleanup);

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
    expect(screen.getByRole("tab", { name: "画面" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "发布" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "字幕" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "解说" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "配音" })).not.toBeInTheDocument();
  });

  test("keeps the same unified editing tabs even without campaign mode", () => {
    render(
      <VideoEditorInspector editing renderPanel={() => null}>
        <div>片段设置</div>
      </VideoEditorInspector>,
    );

    for (const tab of ["片段", "解说字幕", "AI 配音", "BGM", "画面"]) {
      expect(screen.getByRole("tab", { name: tab })).toBeInTheDocument();
    }
    expect(screen.queryByRole("tab", { name: "发布" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "方案" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "字幕" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "解说" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "配音" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "音乐" })).not.toBeInTheDocument();
  });
});
