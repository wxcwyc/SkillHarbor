// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { VideoPublicationPanel } from "../../src/ui/clip/video-publication-panel";
import type { OutputPlan } from "../../src/video/output-plan/types";

function plan(): OutputPlan {
  return {
    id: "output_1",
    campaignId: "campaign_1",
    campaignVersion: 1,
    jobId: "job_1",
    revision: 1,
    schemaVersion: 1,
    status: "active",
    sourceAssetIds: ["asset_1"],
    angle: "探索",
    hypothesis: "测试",
    targetPlatform: "youtube",
    hook: "开场",
    storyline: [],
    caption: "文案",
    cta: "订阅",
    riskNotes: [],
    diversityNotes: [],
    activeLanguage: "zh-CN",
    narrationVariants: {},
    timeline: {
      schemaVersion: 1,
      clips: [],
      subtitles: [],
      narration: [],
      audio: {
        originalVolume: 1,
        voiceoverVolume: 0.9,
        voice: { language: "zh-CN", voice: "alloy", speed: 1 },
        bgm: null,
      },
      subtitleStyle: {
        preset: "clean",
        fontColor: "#FFFFFF",
        backgroundColor: "#000000",
        position: "bottom",
      },
    },
    delivery: {
      title: "成片",
      description: "",
      tags: [],
      aspectRatio: "9:16",
      subtitleMode: "burn_in",
      publicationChecklist: [],
    },
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
  };
}

function connection(overrides: Record<string, unknown> = {}) {
  return {
    id: "connection-1",
    channelId: "UC1234567890",
    channelTitle: "Alpha Channel",
    scopes: [
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube.readonly",
    ],
    status: "active",
    hasRefreshToken: true,
    lastValidatedAt: "2026-07-30T03:00:00.000Z",
    createdAt: "2026-07-30T03:00:00.000Z",
    updatedAt: "2026-07-30T03:30:00.000Z",
    ...overrides,
  };
}

function renderPanel(overrides: Record<string, unknown> = {}) {
  const props: any = {
    plan: plan(),
    artifacts: [],
    publicationGenerationBusy: false,
    onDeliveryChange: vi.fn(),
    onRegeneratePublication: vi.fn(),
    ...overrides,
  };
  return {
    onDeliveryChange: props.onDeliveryChange as ReturnType<typeof vi.fn>,
    ...render(<VideoPublicationPanel {...props} />),
  };
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  window.history.replaceState({}, "", "/clip");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/clip");
});

describe("VideoPublicationPanel YouTube channel selector", () => {
  test("issues only one GET when mounted inside React.StrictMode with a pending load request", async () => {
    const fetchMock = vi.mocked(fetch);

    fetchMock.mockImplementation(
      () => new Promise<Response>(() => {}),
    );

    render(
      <React.StrictMode>
        <VideoPublicationPanel
          plan={plan()}
          artifacts={[]}
          publicationGenerationBusy={false}
          onDeliveryChange={vi.fn()}
          onRegeneratePublication={vi.fn()}
        />
      </React.StrictMode>,
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  test("loads youtube connections once on mount and auto-selects the only active channel", async () => {
    const fetchMock = vi.mocked(fetch);
    const onSelectionChange = vi.fn();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({
        connections: [connection()],
      }), { status: 200 }),
    );

    renderPanel({ onSelectionChange });

    expect(await screen.findByText("Alpha Channel")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/youtube/connections");
    expect(screen.getByRole("radio", { name: /Alpha Channel/ })).toBeChecked();
    expect(onSelectionChange).toHaveBeenCalledWith(expect.objectContaining({
      id: "connection-1",
      status: "active",
    }));
  });

  test("shows the empty state and starts oauth with injected navigate without duplicate requests", async () => {
    const fetchMock = vi.mocked(fetch);
    const navigate = vi.fn();
    let resolveOauth!: (response: Response) => void;

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ connections: [] }), { status: 200 }),
    );
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => {
        resolveOauth = resolve;
      }),
    );

    renderPanel({ navigate });

    const authorizeButton = await screen.findByRole("button", { name: "授权 YouTube 频道" });
    fireEvent.click(authorizeButton);
    fireEvent.click(authorizeButton);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/youtube/oauth/start", expect.objectContaining({
      method: "POST",
    }));

    resolveOauth(
      new Response(JSON.stringify({ authorizationUrl: "https://accounts.google.com/o/oauth2/auth?state=test" }), { status: 200 }),
    );

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/auth?state=test");
    });
  });

  test("renders status-specific actions and never displays unsafe credential fields", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({
        connections: [
          connection(),
          connection({
            id: "connection-2",
            channelId: "UC2345678901",
            channelTitle: "Beta Needs Reauth",
            status: "needs_reauth",
            encryptedRefreshToken: "refresh-token-should-not-render",
          }),
          connection({
            id: "connection-3",
            channelId: "UC3456789012",
            channelTitle: "Gamma Revoked",
            status: "revoked",
            accessToken: "access-token-should-not-render",
            clientSecret: "client-secret-should-not-render",
          }),
          connection({
            id: "connection-4",
            channelId: "UC4567890123",
            channelTitle: "Delta Error",
            status: "error",
            credential: "credential-should-not-render",
          }),
        ],
      }), { status: 200 }),
    );

    renderPanel();

    expect(await screen.findByText("Alpha Channel")).toBeInTheDocument();
    expect(screen.getByText("已授权，可直接发布")).toBeInTheDocument();
    expect(screen.getByText("授权失效，需要重新连接")).toBeInTheDocument();
    expect(screen.getByText("授权已移除")).toBeInTheDocument();
    expect(screen.getByText("连接异常，请重新授权")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Alpha Channel/ })).toBeEnabled();
    expect(screen.queryByRole("radio", { name: /Beta Needs Reauth/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重新授权 Beta Needs Reauth" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重新授权 Gamma Revoked" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重新授权 Delta Error" })).toBeInTheDocument();
    expect(screen.queryByText("refresh-token-should-not-render")).not.toBeInTheDocument();
    expect(screen.queryByText("access-token-should-not-render")).not.toBeInTheDocument();
    expect(screen.queryByText("client-secret-should-not-render")).not.toBeInTheDocument();
    expect(screen.queryByText("credential-should-not-render")).not.toBeInTheDocument();
    expect(screen.queryAllByText("已保存刷新凭据")).toHaveLength(0);
    expect(screen.queryAllByText("未保存刷新凭据")).toHaveLength(0);
  });

  test("keeps selection local to publication panel and does not call onDeliveryChange", async () => {
    const fetchMock = vi.mocked(fetch);
    const onSelectionChange = vi.fn();
    const onDeliveryChange = vi.fn();

    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({
        connections: [
          connection(),
          connection({
            id: "connection-2",
            channelId: "UC2345678901",
            channelTitle: "Beta Channel",
          }),
        ],
      }), { status: 200 }),
    );

    renderPanel({ onSelectionChange, onDeliveryChange });

    const betaRadio = await screen.findByRole("radio", { name: /Beta Channel/ });
    fireEvent.click(betaRadio);

    expect(betaRadio).toBeChecked();
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenLastCalledWith(expect.objectContaining({
      id: "connection-2",
    }));
    expect(onDeliveryChange).not.toHaveBeenCalled();
  });

  test("removes a connection, refreshes the list, and clears the removed selection", async () => {
    const fetchMock = vi.mocked(fetch);
    const onSelectionChange = vi.fn();

    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          connections: [
            connection(),
            connection({
              id: "connection-2",
              channelId: "UC2345678901",
              channelTitle: "Beta Channel",
            }),
          ],
        }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          connection: {
            id: "connection-2",
            status: "revoked",
          },
        }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          connections: [connection()],
        }), { status: 200 }),
      );

    renderPanel({ onSelectionChange });

    fireEvent.click(await screen.findByRole("radio", { name: /Beta Channel/ }));
    fireEvent.click(screen.getByRole("button", { name: "删除授权 Beta Channel" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/youtube/connections/connection-2", expect.objectContaining({
        method: "DELETE",
      }));
    });
    await waitFor(() => {
      expect(screen.queryByText("Beta Channel")).not.toBeInTheDocument();
    });
    expect(onSelectionChange).toHaveBeenLastCalledWith(null);
  });

  test("guards per-connection delete while one removal is already in flight", async () => {
    const fetchMock = vi.mocked(fetch);

    let resolveDelete!: (response: Response) => void;
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          connections: [connection()],
        }), { status: 200 }),
      )
      .mockImplementationOnce(
        () => new Promise<Response>((resolve) => {
          resolveDelete = resolve;
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          connections: [],
        }), { status: 200 }),
      );

    renderPanel();

    const deleteButton = await screen.findByRole("button", { name: "删除授权 Alpha Channel" });
    fireEvent.click(deleteButton);
    fireEvent.click(deleteButton);

    expect(fetchMock.mock.calls.filter((call) => call[0] === "/api/youtube/connections/connection-1")).toHaveLength(1);
    expect(deleteButton).toBeDisabled();

    resolveDelete(
      new Response(JSON.stringify({ connection: { id: "connection-1", status: "revoked" } }), { status: 200 }),
    );

    await screen.findByRole("button", { name: "授权 YouTube 频道" });
  });

  test("restores the removed selection and shows a stable Chinese error when delete fails", async () => {
    const fetchMock = vi.mocked(fetch);
    const onSelectionChange = vi.fn();

    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          connections: [
            connection(),
            connection({
              id: "connection-2",
              channelId: "UC2345678901",
              channelTitle: "Beta Channel",
            }),
          ],
        }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({
          error: "backend_delete_failed",
        }), { status: 503 }),
      );

    renderPanel({ onSelectionChange });

    fireEvent.click(await screen.findByRole("radio", { name: /Beta Channel/ }));
    fireEvent.click(screen.getByRole("button", { name: "删除授权 Beta Channel" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("暂时无法删除该 YouTube 频道授权，请稍后重试。");
    expect(onSelectionChange).toHaveBeenNthCalledWith(2, null);
    expect(onSelectionChange).toHaveBeenLastCalledWith(expect.objectContaining({
      id: "connection-2",
    }));
  });

  test("does not call selection callbacks after unmount when a deferred load resolves", async () => {
    const fetchMock = vi.mocked(fetch);
    const onSelectionChange = vi.fn();
    let resolveLoad!: (response: Response) => void;

    fetchMock.mockImplementation(
      () => new Promise<Response>((resolve) => {
        resolveLoad = resolve;
      }),
    );

    const view = renderPanel({ onSelectionChange });
    view.unmount();

    resolveLoad(
      new Response(JSON.stringify({
        connections: [connection()],
      }), { status: 200 }),
    );

    await Promise.resolve();
    await Promise.resolve();

    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  test("reloads connections when the oauth callback marker is present and removes only that query flag", async () => {
    const fetchMock = vi.mocked(fetch);
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    window.history.replaceState({}, "", "/clip?tab=publish&youtube=connected");
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({
        connections: [connection()],
      }), { status: 200 }),
    );

    renderPanel();

    expect(await screen.findByText("Alpha Channel")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(replaceStateSpy).toHaveBeenCalledWith(expect.any(Object), "", "/clip?tab=publish");
  });
});
