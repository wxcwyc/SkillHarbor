import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { AnalysisConfirmationPanel } from "../../src/ui/clip/analysis-confirmation-panel";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AnalysisConfirmationPanel", () => {
  test("shows classification reasons and confirms a selected entity candidate", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      analysisId: "analysis_1",
      classification: {
        contentType: "game",
        confidence: 0.86,
        objective: "growth",
        reasons: ["标题和画面出现 Valorant"],
        selectedProfileId: "game",
      },
      candidates: [{
        candidateId: "candidate:valorant",
        label: "Valorant",
        entityType: "game",
        confidence: 0.91,
        sourceKinds: ["title", "ocr"],
        evidence: [{ kind: "title", text: "Valorant ranked match", weight: 4 }],
      }],
      information: {
        summary: "Valorant 排位赛中展示残局处理与关键击杀。",
        transcriptSegments: 4,
        visualObservations: 6,
        supportingContext: 1,
        llmModel: "gpt-5.4",
        needsReview: true,
        degradedReason: "llm_output_partially_validated",
      },
      confirmation: null,
    }), { status: 200, headers: { "content-type": "application/json" } }));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      confirmation: { entity: { label: "Valorant" }, reuseScope: "entity" },
      entityProfile: { canonicalName: "Valorant" },
    }), { status: 200, headers: { "content-type": "application/json" } }));

    render(<AnalysisConfirmationPanel analysisId="analysis_1" />);

    expect(await screen.findByText("标题和画面出现 Valorant")).toBeInTheDocument();
    expect(screen.getByText("Valorant 排位赛中展示残局处理与关键击杀。")).toBeInTheDocument();
    expect(screen.getByText(/LLM gpt-5.4/)).toBeInTheDocument();
    expect(screen.getByText(/补充资料 1/)).toBeInTheDocument();
    expect(screen.getByText(/部分结果需要人工复核/)).toBeInTheDocument();
    expect(screen.getByText(/title.*ocr/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "确认视频信息" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenLastCalledWith(
        "/api/video/analyses/analysis_1/confirmation",
        expect.objectContaining({ method: "PATCH" }),
      );
    });
    const body = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string);
    expect(body.entity).toEqual(expect.objectContaining({
      candidateId: "candidate:valorant",
      label: "Valorant",
      entityType: "game",
    }));
    expect(await screen.findByText("已确认 Valorant")).toBeInTheDocument();
  });

  test("allows a user correction when no candidate is reliable", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(JSON.stringify({
        analysisId: "analysis_2",
        classification: {
          contentType: "unknown",
          confidence: 0.4,
          objective: "growth",
          reasons: ["证据不足"],
          selectedProfileId: "generic",
        },
        candidates: [],
        confirmation: null,
      }), { status: 200, headers: { "content-type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        confirmation: { entity: { label: "王者荣耀" }, reuseScope: "asset" },
        entityProfile: { canonicalName: "王者荣耀" },
      }), { status: 200, headers: { "content-type": "application/json" } }));

    render(<AnalysisConfirmationPanel analysisId="analysis_2" />);
    const name = await screen.findByLabelText("对象名称");
    fireEvent.change(screen.getByLabelText("内容分类"), { target: { value: "game" } });
    fireEvent.change(screen.getByLabelText("对象类型"), { target: { value: "game" } });
    fireEvent.change(name, { target: { value: "王者荣耀" } });
    fireEvent.click(screen.getByRole("button", { name: "确认视频信息" }));

    expect(await screen.findByText("已确认 王者荣耀")).toBeInTheDocument();
  });
});
