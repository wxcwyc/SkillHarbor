// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { YoutubeChannelOperations } from "../../src/ui/clip/youtube-channel-operations";

function connection(overrides: Record<string, unknown> = {}) {
  return {
    id: "connection-1",
    channelId: "UC1234567890",
    channelTitle: "Alpha Channel",
    scopes: ["https://www.googleapis.com/auth/youtube.upload"],
    status: "active",
    hasRefreshToken: true,
    lastValidatedAt: "2026-08-03T03:00:00.000Z",
    createdAt: "2026-08-03T02:00:00.000Z",
    updatedAt: "2026-08-03T03:00:00.000Z",
    defaultPrivacyStatus: "private",
    defaultScheduleMode: "immediate",
    ...overrides,
  };
}

beforeEach(() => {
  window.history.replaceState({}, "", "/clip/publications/channels");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/clip/publications/channels");
});

describe("YoutubeChannelOperations", () => {
  test("loads every connection and never renders credentials returned by mistake", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      connections: [
        connection({ encryptedRefreshToken: "never-render-this" }),
        connection({
          id: "connection-2",
          channelId: "UC222",
          channelTitle: "Beta Channel",
          status: "needs_reauth",
          hasRefreshToken: false,
          clientSecret: "also-never-render-this",
        }),
      ],
    }), { status: 200 }));

    render(<YoutubeChannelOperations fetchFn={fetchFn} />);

    expect(await screen.findByText("Alpha Channel")).toBeInTheDocument();
    expect(screen.getByText("Beta Channel")).toBeInTheDocument();
    expect(screen.getByText("需要重新授权")).toBeInTheDocument();
    expect(screen.queryByText("never-render-this")).not.toBeInTheDocument();
    expect(screen.queryByText("also-never-render-this")).not.toBeInTheDocument();
    expect(fetchFn).toHaveBeenCalledWith("/api/youtube/connections", expect.any(Object));
  });

  test("saves a channel default policy without choosing a concrete schedule time", async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ connections: [connection()] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        connection: connection({ defaultPrivacyStatus: "unlisted", defaultScheduleMode: "future" }),
      }), { status: 200 }));

    render(<YoutubeChannelOperations fetchFn={fetchFn} />);

    fireEvent.change(await screen.findByLabelText("Alpha Channel 默认可见性"), {
      target: { value: "unlisted" },
    });
    fireEvent.click(screen.getByRole("radio", { name: "Alpha Channel 默认预约发布" }));
    fireEvent.click(screen.getByRole("button", { name: "保存 Alpha Channel 默认策略" }));

    await waitFor(() => {
      expect(fetchFn).toHaveBeenLastCalledWith(
        "/api/youtube/connections/connection-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            defaultPrivacyStatus: "unlisted",
            defaultScheduleMode: "future",
          }),
        }),
      );
    });
    expect(await screen.findByText("默认策略已保存")).toBeInTheDocument();
    expect(screen.queryByLabelText(/日期|时间/)).not.toBeInTheDocument();
  });

  test("refreshes, authorizes and removes accounts through operations actions", async () => {
    const navigate = vi.fn();
    const confirmRemove = vi.fn(() => true);
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ connections: [connection()] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ connection: connection() }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ authorizationUrl: "https://accounts.google.com/oauth" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ connection: connection({ status: "revoked" }) }), { status: 200 }));

    render(
      <YoutubeChannelOperations
        fetchFn={fetchFn}
        navigate={navigate}
        confirmRemove={confirmRemove}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "刷新 Alpha Channel 授权状态" }));
    await waitFor(() => expect(fetchFn).toHaveBeenCalledWith(
      "/api/youtube/connections/connection-1/refresh",
      expect.objectContaining({ method: "POST" }),
    ));

    fireEvent.click(screen.getByRole("button", { name: "授权新的 YouTube 频道" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("https://accounts.google.com/oauth"));

    fireEvent.click(screen.getByRole("button", { name: "删除 Alpha Channel 授权" }));
    await waitFor(() => expect(fetchFn).toHaveBeenCalledWith(
      "/api/youtube/connections/connection-1",
      expect.objectContaining({ method: "DELETE" }),
    ));
    expect(confirmRemove).toHaveBeenCalledWith("Alpha Channel");
    expect(screen.queryByText("Alpha Channel")).not.toBeInTheDocument();
  });

  test("shows oauth success and removes only the callback marker", async () => {
    window.history.replaceState({}, "", "/clip/publications/channels?from=editor&youtube=connected");
    const replaceState = vi.spyOn(window.history, "replaceState");
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ connections: [connection()] }), { status: 200 }),
    );

    render(<YoutubeChannelOperations fetchFn={fetchFn} />);

    expect(await screen.findByText("YouTube 频道授权成功")).toBeInTheDocument();
    expect(replaceState).toHaveBeenCalledWith(
      expect.any(Object),
      "",
      "/clip/publications/channels?from=editor",
    );
  });
});
