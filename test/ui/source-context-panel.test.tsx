import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { SourceContextPanel } from "../../src/ui/clip/source-context-panel";

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("SourceContextPanel", () => {
  test("saves pre-analysis context without an analysis id and offers both analysis paths", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      if (!init && input.toString().startsWith("/api/video/evidence?")) {
        return new Response(JSON.stringify({ evidence: [] }), { status: 200 });
      }
      if (init?.method === "POST") {
        return new Response(JSON.stringify({ evidence: { id: "evidence_1", text: "这是排位赛残局", factKind: "context", isActive: true } }), { status: 201 });
      }
      return new Response("{}", { status: 500 });
    });
    const onStartAnalysis = vi.fn();
    render(<SourceContextPanel jobId="job_1" assetId="asset_1" busy={false} onStartAnalysis={onStartAnalysis} />);

    fireEvent.change(screen.getByLabelText("资料内容"), { target: { value: "这是排位赛残局" } });
    fireEvent.click(screen.getByRole("button", { name: "添加资料" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/video/evidence", expect.objectContaining({ method: "POST" })));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(post?.[1]?.body as string)).toMatchObject({ jobId: "job_1", assetId: "asset_1" });
    expect(JSON.parse(post?.[1]?.body as string)).not.toHaveProperty("analysisBundleId");

    fireEvent.click(screen.getByRole("button", { name: "开始深度分析" }));
    fireEvent.click(screen.getByRole("button", { name: "标准分析" }));
    expect(onStartAnalysis).toHaveBeenNthCalledWith(1, { researchMode: "auto", depth: "deep", requireLlm: true });
    expect(onStartAnalysis).toHaveBeenNthCalledWith(2, { researchMode: "auto", depth: "standard", requireLlm: true });
  });

  test("requires reanalysis after source material changes an existing analysis", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      if (!init && input.toString().startsWith("/api/video/evidence?")) {
        return new Response(JSON.stringify({ evidence: [] }), { status: 200 });
      }
      if (init?.method === "POST") {
        return new Response(JSON.stringify({
          evidence: { id: "evidence_1", text: "官方背景资料", factKind: "context", isActive: true },
        }), { status: 201 });
      }
      return new Response("{}", { status: 500 });
    });

    render(
      <SourceContextPanel
        jobId="job_1"
        assetId="asset_1"
        hasAnalysis
        busy={false}
        onStartAnalysis={vi.fn()}
      />,
    );

    expect(await screen.findByRole("button", { name: "重新深度分析" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("资料内容"), { target: { value: "官方背景资料" } });
    fireEvent.click(screen.getByRole("button", { name: "添加资料" }));

    expect(await screen.findByText("资料已变化")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "使用最新资料重新分析" })).toBeInTheDocument();
  });
});
