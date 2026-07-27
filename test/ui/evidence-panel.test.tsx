import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { EvidencePanel } from "../../src/ui/clip/evidence-panel";

beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  vi.unstubAllGlobals();
});

describe("EvidencePanel", () => {
  test("loads, adds, and deactivates task-bound user material", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      const url = input.toString();
      if (!init && url.startsWith("/api/video/evidence?")) {
        return new Response(JSON.stringify({
          evidence: [{
            id: "evidence_old",
            text: "官方包装页未包含续航测试。",
            factKind: "context",
            sourceTitle: "已有背景",
            isActive: true,
          }],
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (init?.method === "POST") {
        return new Response(JSON.stringify({
          evidence: {
            id: "evidence_new",
            text: "视频中的价格是首发价。",
            factKind: "correction",
            isActive: true,
          },
        }), { status: 201, headers: { "content-type": "application/json" } });
      }
      if (init?.method === "PATCH") {
        const action = JSON.parse(init.body as string).action;
        return new Response(JSON.stringify({
          evidence: {
            id: "evidence_old",
            text: "官方包装页未包含续航测试。",
            factKind: "context",
            sourceTitle: "已有背景",
            isActive: action === "reactivate",
          },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("{}", { status: 500 });
    });

    render(<EvidencePanel jobId="job_1" assetId="asset_1" analysisId="analysis_1" />);

    expect(await screen.findByText("官方包装页未包含续航测试。")).toBeInTheDocument();
    expect(screen.getByText("使用中")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("资料内容"), { target: { value: "视频中的价格是首发价。" } });
    fireEvent.change(screen.getByLabelText("资料类型"), { target: { value: "correction" } });
    fireEvent.click(screen.getByRole("button", { name: "添加资料" }));

    await waitFor(() => expect(screen.getByText("视频中的价格是首发价。")).toBeInTheDocument());
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(post?.[1]?.body as string)).toMatchObject({
      jobId: "job_1",
      assetId: "asset_1",
      analysisBundleId: "analysis_1",
      factKind: "correction",
    });

    fireEvent.click(screen.getByRole("button", { name: "停用 已有背景" }));
    await waitFor(() => expect(screen.getByText("已停用")).toBeInTheDocument());
    expect(screen.getByText("官方包装页未包含续航测试。")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "恢复 已有背景" }));
    await waitFor(() => expect(screen.getByText("使用中")).toBeInTheDocument());
  });

  test("accepts a public source URL without requiring duplicated manual text", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      if (!init) return new Response(JSON.stringify({ evidence: [] }), { status: 200 });
      if (init.method === "POST") {
        return new Response(JSON.stringify({
          evidence: {
            id: "evidence_url",
            text: "从页面提取的官方资料",
            factKind: "context",
            sourceTitle: "官方页面",
            sourceUrl: "https://example.com/official",
            isActive: true,
          },
        }), { status: 201 });
      }
      return new Response("{}", { status: 500 });
    });

    render(<EvidencePanel jobId="job_1" assetId="asset_1" />);
    await screen.findByText("可信资料");
    fireEvent.change(screen.getByLabelText("资料链接"), {
      target: { value: "https://example.com/official" },
    });

    const addButton = screen.getByRole("button", { name: "添加资料" });
    expect(addButton).toBeEnabled();
    fireEvent.click(addButton);

    expect(await screen.findByText("从页面提取的官方资料")).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(post?.[1]?.body as string)).toMatchObject({
      text: "",
      sourceUrl: "https://example.com/official",
      factKind: "context",
    });
  });

  test("shows URL analysis progress while a URL-only import is pending", async () => {
    const fetchMock = vi.mocked(fetch);
    let resolvePost: ((response: Response) => void) | undefined;
    fetchMock.mockImplementation(async (_input, init) => {
      if (!init) return new Response(JSON.stringify({ evidence: [] }), { status: 200 });
      if (init.method === "POST") {
        return await new Promise<Response>((resolve) => {
          resolvePost = resolve;
        });
      }
      return new Response("{}", { status: 500 });
    });

    render(<EvidencePanel jobId="job_1" assetId="asset_1" />);
    await screen.findByText("可信资料");
    fireEvent.change(screen.getByLabelText("资料链接"), {
      target: { value: "https://store.steampowered.com/app/1812450/_/" },
    });
    fireEvent.click(screen.getByRole("button", { name: "添加资料" }));

    expect(await screen.findByRole("button", { name: "解析资料中..." })).toBeDisabled();

    resolvePost?.(new Response(JSON.stringify({
      evidence: {
        id: "evidence_url",
        text: "资料摘要\n中世纪聚落建设游戏。",
        factKind: "context",
        sourceTitle: "Bellwright",
        isActive: true,
      },
    }), { status: 201 }));
    expect(await screen.findByRole("button", { name: "添加资料" })).toBeDisabled();
    expect(await screen.findByText(/中世纪聚落建设游戏/)).toBeInTheDocument();
  });
});
