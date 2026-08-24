// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { YoutubeChannelSelector } from "../../src/ui/clip/youtube-channel-selector";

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
    defaultPrivacyStatus: "unlisted",
    defaultScheduleMode: "future",
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("YoutubeChannelSelector", () => {
  test("still loads in React StrictMode", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ connections: [connection()] }), { status: 200 }),
    );

    render(
      <React.StrictMode>
        <YoutubeChannelSelector
          fetchFn={fetchFn}
          selectedConnectionId={null}
          onSelectionChange={vi.fn()}
        />
      </React.StrictMode>,
    );

    expect(await screen.findByText("Alpha Channel")).toBeInTheDocument();
  });

  test("loads and auto-selects the only eligible channel with its defaults", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ connections: [connection()] }), { status: 200 }),
    );
    const onSelectionChange = vi.fn();

    render(
      <YoutubeChannelSelector
        fetchFn={fetchFn}
        selectedConnectionId={null}
        onSelectionChange={onSelectionChange}
      />,
    );

    expect(await screen.findByRole("radio", { name: /Alpha Channel/ })).toBeChecked();
    expect(onSelectionChange).toHaveBeenCalledWith(expect.objectContaining({
      id: "connection-1",
      defaultPrivacyStatus: "unlisted",
      defaultScheduleMode: "future",
    }));
  });

  test("excludes accounts that cannot upload and links account management to operations", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      connections: [
        connection({ id: "reauth", channelTitle: "Needs Reauth", status: "needs_reauth" }),
        connection({ id: "no-token", channelTitle: "No Token", hasRefreshToken: false }),
        connection({ id: "no-scope", channelTitle: "No Scope", scopes: [] }),
      ],
    }), { status: 200 }));

    render(
      <YoutubeChannelSelector
        fetchFn={fetchFn}
        selectedConnectionId={null}
        onSelectionChange={vi.fn()}
      />,
    );

    const link = await screen.findByRole("link", { name: "前往发布运营授权" });
    expect(link).toHaveAttribute("href", "/clip/publications/channels?from=editor");
    expect(screen.queryByText("Needs Reauth")).not.toBeInTheDocument();
    expect(screen.queryByText("No Token")).not.toBeInTheDocument();
    expect(screen.queryByText("No Scope")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /授权|删除|重新授权/ })).not.toBeInTheDocument();
  });

  test("lets the user choose among multiple eligible channels", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      connections: [connection(), connection({ id: "connection-2", channelTitle: "Beta Channel" })],
    }), { status: 200 }));
    const onSelectionChange = vi.fn();

    render(
      <YoutubeChannelSelector
        fetchFn={fetchFn}
        selectedConnectionId="connection-1"
        onSelectionChange={onSelectionChange}
      />,
    );

    fireEvent.click(await screen.findByRole("radio", { name: /Beta Channel/ }));
    expect(onSelectionChange).toHaveBeenCalledWith(expect.objectContaining({ id: "connection-2" }));
  });

  test("does not reload connections when the parent supplies a new callback", async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ connections: [connection()] }), { status: 200 }),
    );
    const view = render(
      <YoutubeChannelSelector
        fetchFn={fetchFn}
        selectedConnectionId={null}
        onSelectionChange={vi.fn()}
      />,
    );
    expect(await screen.findByText("Alpha Channel")).toBeInTheDocument();

    view.rerender(
      <YoutubeChannelSelector
        fetchFn={fetchFn}
        selectedConnectionId="connection-1"
        onSelectionChange={vi.fn()}
      />,
    );

    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  test("shows a stable loading error", async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response("{}", { status: 500 }));

    render(
      <YoutubeChannelSelector
        fetchFn={fetchFn}
        selectedConnectionId={null}
        onSelectionChange={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(
      "暂时无法加载 YouTube 频道列表，请稍后重试。",
    ));
  });
});
