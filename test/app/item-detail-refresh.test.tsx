import React from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const { loadItemDetail } = vi.hoisted(() => ({
  loadItemDetail: vi.fn()
}));

vi.mock("../../src/discovery/item-detail", () => ({
  loadItemDetail
}));

import ItemDetailPage from "../../app/item/[id]/page";
import { GET as getItemDetail } from "../../app/api/discovery/item/[id]/route";

afterEach(() => {
  vi.restoreAllMocks();
  loadItemDetail.mockReset();
});

describe("item detail refresh", () => {
  test("page forwards refresh=1 as forceRefresh to loadItemDetail", async () => {
    loadItemDetail.mockResolvedValue({
      id: "github:mvanhorn/last30days-skill",
      kind: "project",
      source: "github",
      title: "mvanhorn/last30days-skill",
      url: "https://github.com/mvanhorn/last30days-skill",
      analysisSource: "fallback",
      analysisWarning: "stale fallback",
      valueProposition: "demo value",
      projectIdeas: [],
      reasonsToWatch: [],
      bestFor: [],
      quickStart: [],
      evidence: [],
      metrics: {}
    });

    render(
      await ItemDetailPage({
        params: Promise.resolve({
          id: "github:mvanhorn/last30days-skill"
        }),
        searchParams: Promise.resolve({
          refresh: "1"
        })
      })
    );

    expect(loadItemDetail).toHaveBeenCalledWith("github:mvanhorn/last30days-skill", {
      forceRefresh: true
    });
    expect(screen.getByRole("link", { name: "重新分析" })).toHaveAttribute(
      "href",
      "/item/github%3Amvanhorn%2Flast30days-skill?refresh=1"
    );
  });

  test("api route forwards refresh=1 as forceRefresh to loadItemDetail", async () => {
    loadItemDetail.mockResolvedValue({
      id: "github:mvanhorn/last30days-skill",
      kind: "project",
      source: "github",
      title: "mvanhorn/last30days-skill",
      url: "https://github.com/mvanhorn/last30days-skill",
      analysisSource: "llm",
      valueProposition: "demo value",
      projectIdeas: [],
      reasonsToWatch: [],
      bestFor: [],
      quickStart: [],
      evidence: [],
      metrics: {}
    });

    const response = await getItemDetail(
      new Request("http://localhost/api/discovery/item/github%3Amvanhorn%2Flast30days-skill?refresh=1"),
      {
        params: Promise.resolve({
          id: "github:mvanhorn/last30days-skill"
        })
      }
    );

    expect(response.status).toBe(200);
    expect(loadItemDetail).toHaveBeenCalledWith("github:mvanhorn/last30days-skill", {
      forceRefresh: true
    });
  });
});
