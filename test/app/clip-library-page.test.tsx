import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";

beforeEach(() => __resetVideoAssetStoreForTests());
afterEach(() => cleanup());

describe("clip library page", () => {
  test("lists archived video assets with domain metadata and workspace links", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Valorant round",
      contentType: "game",
      domainKey: "game:valorant",
      domainLabel: "Valorant",
      reuseScope: "domain",
      tags: ["团战", "douyin"],
    });
    const Page = (await import("../../app/clip/library/page")).default;

    render(<Page />);

    expect(screen.getByRole("heading", { name: "视频素材库" })).toBeInTheDocument();
    expect(screen.getByText("Valorant round")).toBeInTheDocument();
    expect(screen.getByText("Valorant")).toBeInTheDocument();
    expect(screen.getByText("同类可复用")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "打开工作台" })).toHaveAttribute(
      "href",
      `/clip/${asset.id}`
    );
  });

  test("renders an empty state when no assets have been archived", async () => {
    const Page = (await import("../../app/clip/library/page")).default;

    render(<Page />);

    expect(screen.getByText("暂无视频素材")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "去上传" })).toHaveAttribute("href", "/clip");
  });
});
