// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DirectPublicationWorkspace } from "../../src/ui/clip/direct-publication-workspace";

function channel(overrides: Record<string, unknown> = {}) {
  return {
    id: "connection-1",
    channelId: "UC1",
    channelTitle: "Alpha Channel",
    status: "active",
    hasRefreshToken: true,
    defaultPrivacyStatus: "unlisted",
    defaultScheduleMode: "immediate",
    ...overrides,
  };
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DirectPublicationWorkspace", () => {
  it("uploads multiple MP4 files and creates independently editable tasks", async () => {
    let upload = 0;
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/youtube/connections") {
        return response({ connections: [channel()] });
      }
      if (url === "/api/video/assets/upload") {
        upload += 1;
        return response({ assetId: `video_asset_${upload}` });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<DirectPublicationWorkspace fetchFn={fetchFn} />);
    const input = await screen.findByLabelText("上传成片");
    fireEvent.change(input, {
      target: {
        files: [
          new File(["one"], "first-cut.mp4", { type: "video/mp4" }),
          new File(["two"], "second-cut.mp4", { type: "video/mp4" }),
        ],
      },
    });

    expect(await screen.findByDisplayValue("first-cut")).toBeInTheDocument();
    expect(await screen.findByDisplayValue("second-cut")).toBeInTheDocument();
    expect(screen.getAllByLabelText(/ 发布频道$/)).toHaveLength(2);
    expect(screen.getAllByLabelText(/ 可见性$/)).toHaveLength(2);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("inherits future scheduling and submits a direct publication", async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/youtube/connections") {
        return response({ connections: [channel({
          defaultPrivacyStatus: "public",
          defaultScheduleMode: "future",
        })] });
      }
      if (url === "/api/video/assets/upload") {
        return response({ assetId: "video_asset_1" });
      }
      if (url === "/api/video/publications/direct") {
        const command = JSON.parse(String(init?.body));
        expect(command).toMatchObject({
          connectionId: "connection-1",
          assetId: "video_asset_1",
          privacyStatus: "private",
          metadata: { title: "scheduled-cut" },
        });
        expect(command.scheduledAt).toMatch(/^2026-08-05T/);
        return response({
          publication: { id: "publication-1", status: "queued" },
          job: { id: "job-1", status: "queued" },
        }, 201);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<DirectPublicationWorkspace fetchFn={fetchFn} />);
    fireEvent.change(await screen.findByLabelText("上传成片"), {
      target: {
        files: [new File(["video"], "scheduled-cut.mp4", { type: "video/mp4" })],
      },
    });

    const schedule = await screen.findByLabelText("scheduled-cut 预约时间");
    fireEvent.change(schedule, { target: { value: "2026-08-05T12:30" } });
    fireEvent.click(screen.getByRole("button", { name: "提交全部任务" }));

    expect(await screen.findByText("已进入发布队列")).toBeInTheDocument();
    expect(fetchFn).toHaveBeenCalledWith(
      "/api/video/publications/direct",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("copies one uploaded asset to another channel and submits two tasks", async () => {
    const directCommands: Array<Record<string, unknown>> = [];
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/youtube/connections") {
        return response({ connections: [
          channel(),
          channel({
            id: "connection-2",
            channelId: "UC2",
            channelTitle: "Beta Channel",
            defaultPrivacyStatus: "private",
          }),
        ] });
      }
      if (url === "/api/video/assets/upload") {
        return response({ assetId: "video_asset_1" });
      }
      if (url === "/api/video/publications/direct") {
        directCommands.push(JSON.parse(String(init?.body)));
        return response({
          publication: { id: `publication-${directCommands.length}`, status: "queued" },
          job: { id: `job-${directCommands.length}`, status: "queued" },
        }, 201);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    render(<DirectPublicationWorkspace fetchFn={fetchFn} />);
    fireEvent.change(await screen.findByLabelText("上传成片"), {
      target: {
        files: [new File(["video"], "multi-channel.mp4", { type: "video/mp4" })],
      },
    });
    await screen.findByDisplayValue("multi-channel");
    fireEvent.change(screen.getByLabelText("multi-channel 复制到频道"), {
      target: { value: "connection-2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "复制 multi-channel 到所选频道" }));

    expect(screen.getAllByDisplayValue("multi-channel")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "提交全部任务" }));

    await waitFor(() => expect(directCommands).toHaveLength(2));
    expect(directCommands.map((command) => command.connectionId).sort()).toEqual([
      "connection-1",
      "connection-2",
    ]);
  });
});
