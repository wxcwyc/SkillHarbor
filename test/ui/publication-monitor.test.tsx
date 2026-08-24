import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PublicationMonitor } from "../../src/ui/clip/publication-monitor";

const publication = {
  id: "publication-1",
  outputPlanId: "output-plan-1",
  outputPlanRevision: 3,
  renderArtifactId: "artifact-1",
  connectionId: "connection-1",
  platform: "youtube",
  metadataSnapshot: {
    title: "颂钟长鸣：中世纪世界如何展开",
    description: "发布描述",
    tags: ["颂钟长鸣", "中世纪生存"],
    coverText: "世界如何展开",
    pinnedComment: "订阅频道",
  },
  strategySnapshot: {
    objective: "growth",
    strategy: "用具体玩法价值吸引目标玩家",
    targetAudience: "中世纪生存游戏玩家",
    contentType: "game",
    entityId: "entity-1",
    entityName: "颂钟长鸣",
    segmentStructure: [],
    narration: "发布口播",
    format: "short-vertical",
    durationMs: 32_000,
  },
  privacyStatus: "public",
  scheduledAt: null,
  publishedAt: "2026-07-30T08:00:00.000Z",
  providerVideoId: "youtube-1",
  providerUrl: "https://youtube.com/watch?v=youtube-1",
  status: "published",
  createdAt: "2026-07-30T07:00:00.000Z",
  updatedAt: "2026-07-30T08:00:00.000Z",
};

const secondPublication = {
  ...publication,
  id: "publication-2",
  outputPlanId: "output-plan-2",
  renderArtifactId: "artifact-2",
  providerVideoId: "youtube-2",
  providerUrl: "https://youtube.com/watch?v=youtube-2",
  metadataSnapshot: {
    ...publication.metadataSnapshot,
    title: "第二条发布视频",
  },
};

const uploadingPublication = {
  ...secondPublication,
  publishedAt: null,
  providerVideoId: null,
  providerUrl: null,
  status: "uploading" as const,
  updatedAt: "2026-08-03T07:00:00.000Z",
};

const uploadingJob = {
  id: "job-upload-2",
  publicationId: "publication-2",
  kind: "youtube_upload",
  status: "running" as const,
  stage: "uploading",
  progress: 0.46,
  attempt: 0,
  nextAttemptAt: null,
  lastErrorCode: null,
  retryable: false,
  createdAt: "2026-08-03T06:59:00.000Z",
  updatedAt: "2026-08-03T07:00:00.000Z",
};

const snapshots = [
  {
    id: "snapshot-24h",
    publicationId: "publication-1",
    window: "24h",
    capturedAt: "2026-07-31T08:00:00.000Z",
    dataThroughDate: "2026-07-31",
    status: "ready",
    metrics: {
      views: 1200,
      engagedViews: 880,
      averageViewDuration: 18,
      averageViewPercentage: 56.4,
      estimatedMinutesWatched: 360,
      likes: 84,
      comments: 12,
      shares: null,
      subscribersGained: 21,
      subscribersLost: 3,
    },
  },
  {
    id: "snapshot-72h",
    publicationId: "publication-1",
    window: "72h",
    capturedAt: "2026-08-02T08:00:00.000Z",
    dataThroughDate: "2026-08-02",
    status: "partial",
    metrics: {
      views: 2300,
      engagedViews: null,
      averageViewDuration: null,
      averageViewPercentage: null,
      estimatedMinutesWatched: 620,
      likes: 130,
      comments: 18,
      shares: 9,
      subscribersGained: 31,
      subscribersLost: 4,
    },
  },
];

function json(value: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(value), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function createManualScheduler() {
  let nextId = 1;
  const pending = new Map<number, { delay: number; callback: () => void }>();
  return {
    schedulePoll(callback: TimerHandler, delay?: number) {
      const id = nextId++;
      pending.set(id, { delay: delay ?? 0, callback: callback as () => void });
      return id;
    },
    clearScheduledPoll(id: number | undefined) {
      if (id !== undefined) pending.delete(id);
    },
    async runNext(expectedDelay: number) {
      const next = pending.entries().next().value as [number, { delay: number; callback: () => void }] | undefined;
      if (!next) throw new Error("no pending scheduled poll");
      const [id, job] = next;
      expect(job.delay).toBe(expectedDelay);
      pending.delete(id);
      await act(async () => {
        job.callback();
        await Promise.resolve();
        await Promise.resolve();
      });
    },
    pendingCount() {
      return pending.size;
    },
  };
}

describe("PublicationMonitor", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/video/publications") {
          return json({
            publications: [{ publication, jobs: [] }],
          });
        }
        if (url === "/api/youtube/connections") {
          return json({
            connections: [
              {
                id: "connection-1",
                channelId: "channel-1",
                channelTitle: "Bellwright 实机频道",
                scopes: [],
                status: "active",
                hasRefreshToken: true,
                lastValidatedAt: null,
                createdAt: "2026-07-30T00:00:00.000Z",
                updatedAt: "2026-07-30T00:00:00.000Z",
              },
            ],
          });
        }
        if (
          url ===
          "/api/video/publications/publication-1/performance"
        ) {
          return json({ publicationId: "publication-1", snapshots });
        }
        if (
          url ===
          "/api/video/publications/publication-1/evaluations"
        ) {
          return json({
            publicationId: "publication-1",
            evaluations: [
              {
                id: "evaluation-24h",
                publicationId: "publication-1",
                snapshotWindow: "24h",
                baselineScope: {},
                baselineSampleSize: 2,
                dataQuality: {},
                objective: "growth",
                scores: { objective: null },
                deltas: {},
                components: [],
                objectiveScore: null,
                limitations: ["样本不足，只展示描述性数据。"],
                status: "descriptive",
                finalized: false,
                createdAt: "2026-07-31T08:00:00.000Z",
              },
            ],
          });
        }
        if (
          url === "/api/video/publications/publication-1/sync" &&
          init?.method === "POST"
        ) {
          return json(
            {
              job: {
                id: "sync-7d",
                publicationId: "publication-1",
                kind: "youtube_analytics_sync",
                status: "queued",
                stage: "analytics:7d",
                progress: 0,
                attempt: 0,
                nextAttemptAt: "2026-08-06T08:00:00.000Z",
                lastErrorCode: null,
                retryable: false,
                createdAt: "2026-08-06T08:00:00.000Z",
                updatedAt: "2026-08-06T08:00:00.000Z",
              },
            },
            202,
          );
        }
        return json({ error: "not found" }, 404);
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("separates publication records, raw metrics, and evaluation results", async () => {
    render(<PublicationMonitor />);

    expect(
      await screen.findAllByText("颂钟长鸣：中世纪世界如何展开"),
    ).toHaveLength(2);
    expect(screen.getAllByText("Bellwright 实机频道")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "查看 YouTube 视频" })).toHaveAttribute(
      "href",
      publication.providerUrl,
    );
    expect(screen.getByText("用具体玩法价值吸引目标玩家")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "24 小时" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "72 小时" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "7 天" })).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "原始指标" }),
    ).toBeInTheDocument();
    expect(screen.getByText("1,200")).toBeInTheDocument();
    expect(screen.getByText("数据截至 2026-07-31")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "系统评测" })).toBeInTheDocument();
    expect(screen.getAllByText("样本不足").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("tab", { name: "72 小时" }));
    expect(screen.getAllByText("暂无数据").length).toBeGreaterThan(0);
  });

  it("queues manual sync without pretending the snapshot is complete", async () => {
    render(<PublicationMonitor />);
    await screen.findAllByText("颂钟长鸣：中世纪世界如何展开");

    fireEvent.click(screen.getByRole("tab", { name: "7 天" }));
    fireEvent.click(screen.getByRole("button", { name: "同步 7 天数据" }));

    await waitFor(() => {
      expect(screen.getByText("同步任务已进入队列")).toBeInTheDocument();
    });
    expect(screen.queryByText("同步完成")).not.toBeInTheDocument();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      "/api/video/publications/publication-1/sync",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ window: "7d" }),
      }),
    );
  });

  it("refreshes the selected data window until a queued sync produces a snapshot", async () => {
    const scheduler = createManualScheduler();
    let performanceRequestCount = 0;
    const fetchFn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/video/publications") {
        return json({ publications: [{ publication, jobs: [] }] });
      }
      if (url === "/api/youtube/connections") return json({ connections: [] });
      if (url === "/api/video/publications/publication-1/performance") {
        performanceRequestCount += 1;
        return json({
          publicationId: "publication-1",
          snapshots: performanceRequestCount === 1 ? [] : [snapshots[0]],
        });
      }
      if (url === "/api/video/publications/publication-1/evaluations") {
        return json({ publicationId: "publication-1", evaluations: [] });
      }
      if (url === "/api/video/publications/publication-1/sync" && init?.method === "POST") {
        return json({ job: { status: "queued" } }, 202);
      }
      return json({ error: "not found" }, 404);
    });

    render(
      <PublicationMonitor
        fetchFn={fetchFn as typeof fetch}
        schedulePoll={scheduler.schedulePoll as typeof window.setTimeout}
        clearScheduledPoll={scheduler.clearScheduledPoll as typeof window.clearTimeout}
      />,
    );

    await screen.findAllByText("颂钟长鸣：中世纪世界如何展开");
    fireEvent.click(screen.getByRole("button", { name: "同步 24 小时数据" }));
    expect(await screen.findByText("同步任务已进入队列")).toBeInTheDocument();
    expect(scheduler.pendingCount()).toBe(1);

    await scheduler.runNext(3_000);

    expect(await screen.findByText("1,200")).toBeInTheDocument();
    expect(screen.getByText("快照已记录")).toBeInTheDocument();
    expect(screen.queryByText("同步任务已进入队列")).not.toBeInTheDocument();
    expect(scheduler.pendingCount()).toBe(0);
  });

  it("keeps publication records available when channel metadata cannot load", async () => {
    vi.mocked(fetch).mockImplementation(
      (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/video/publications") {
          return json({ publications: [{ publication, jobs: [] }] });
        }
        if (url === "/api/youtube/connections") {
          return json({ error: "unavailable" }, 503);
        }
        if (
          url ===
          "/api/video/publications/publication-1/performance"
        ) {
          return json({ publicationId: "publication-1", snapshots: [] });
        }
        if (
          url ===
          "/api/video/publications/publication-1/evaluations"
        ) {
          return json({ publicationId: "publication-1", evaluations: [] });
        }
        return json({ error: "not found" }, 404);
      },
    );

    render(<PublicationMonitor />);

    expect(
      await screen.findAllByText("颂钟长鸣：中世纪世界如何展开"),
    ).toHaveLength(2);
    expect(screen.getAllByText("connection-1")).toHaveLength(2);
  });

  it("ignores a late detail response after switching publications", async () => {
    const firstPerformance = deferredResponse();
    vi.mocked(fetch).mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/video/publications") {
        return json({
          publications: [
            { publication, jobs: [] },
            { publication: secondPublication, jobs: [] },
          ],
        });
      }
      if (url === "/api/youtube/connections") {
        return json({ connections: [] });
      }
      if (
        url === "/api/video/publications/publication-1/performance"
      ) {
        return firstPerformance.promise;
      }
      if (
        url === "/api/video/publications/publication-1/evaluations"
      ) {
        return json({ publicationId: "publication-1", evaluations: [] });
      }
      if (
        url === "/api/video/publications/publication-2/performance"
      ) {
        return json({
          publicationId: "publication-2",
          snapshots: [
            {
              ...snapshots[0],
              id: "snapshot-publication-2",
              publicationId: "publication-2",
              metrics: { ...snapshots[0]!.metrics, views: 2222 },
            },
          ],
        });
      }
      if (
        url === "/api/video/publications/publication-2/evaluations"
      ) {
        return json({ publicationId: "publication-2", evaluations: [] });
      }
      return json({ error: "not found" }, 404);
    });

    render(<PublicationMonitor />);
    fireEvent.click(
      await screen.findByRole("button", { name: /第二条发布视频/ }),
    );
    expect(await screen.findByText("2,222")).toBeInTheDocument();

    await act(async () => {
      firstPerformance.resolve(
        await json({
          publicationId: "publication-1",
          snapshots: [
            {
              ...snapshots[0],
              metrics: { ...snapshots[0]!.metrics, views: 1111 },
            },
          ],
        }),
      );
      await Promise.resolve();
    });
    expect(screen.getByText("2,222")).toBeInTheDocument();
    expect(screen.queryByText("1,111")).not.toBeInTheDocument();
  });

  it("keeps queued sync state scoped to its publication", async () => {
    vi.mocked(fetch).mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/video/publications") {
          return json({
            publications: [
              { publication, jobs: [] },
              { publication: secondPublication, jobs: [] },
            ],
          });
        }
        if (url === "/api/youtube/connections") {
          return json({ connections: [] });
        }
        if (url.endsWith("/performance")) {
          return json({ snapshots: [] });
        }
        if (url.endsWith("/evaluations")) {
          return json({ evaluations: [] });
        }
        if (url.endsWith("/sync") && init?.method === "POST") {
          return json({ job: { status: "queued" } }, 202);
        }
        return json({ error: "not found" }, 404);
      },
    );

    render(<PublicationMonitor />);
    await screen.findByRole("button", { name: /颂钟长鸣/ });
    fireEvent.click(screen.getByRole("tab", { name: "7 天" }));
    fireEvent.click(screen.getByRole("button", { name: "同步 7 天数据" }));
    expect(
      await screen.findByText("同步任务已进入队列"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /第二条发布视频/ }));
    fireEvent.click(screen.getByRole("tab", { name: "7 天" }));
    expect(screen.queryByText("同步任务已进入队列")).not.toBeInTheDocument();
    expect(screen.getByText("当前窗口暂无快照")).toBeInTheDocument();
  });

  it("shows real publishing progress and refreshes active records until terminal", async () => {
    const scheduler = createManualScheduler();
    let listRequestCount = 0;
    const fetchFn = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/video/publications") {
        listRequestCount += 1;
        if (listRequestCount === 2) {
          return json({ error: "temporary unavailable" }, 503);
        }
        return json({
          publications: listRequestCount === 1
            ? [{ publication: uploadingPublication, jobs: [uploadingJob] }]
            : [{
                publication: {
                  ...uploadingPublication,
                  status: "published",
                  publishedAt: "2026-08-03T07:01:00.000Z",
                  providerVideoId: "youtube-2",
                  providerUrl: "https://youtube.com/watch?v=youtube-2",
                  updatedAt: "2026-08-03T07:01:00.000Z",
                },
                jobs: [{ ...uploadingJob, status: "completed", stage: "published", progress: 1 }],
              }],
        });
      }
      if (url === "/api/youtube/connections") return json({ connections: [] });
      if (url.endsWith("/performance")) return json({ snapshots: [] });
      if (url.endsWith("/evaluations")) return json({ evaluations: [] });
      return json({ error: "not found" }, 404);
    });

    render(
      <PublicationMonitor
        fetchFn={fetchFn as typeof fetch}
        schedulePoll={scheduler.schedulePoll as typeof window.setTimeout}
        clearScheduledPoll={scheduler.clearScheduledPoll as typeof window.clearTimeout}
      />,
    );

    expect(await screen.findByRole("progressbar", { name: "第二条发布视频上传进度" })).toHaveValue(46);
    expect(screen.getByRole("list", { name: "当前视频发布进度" })).toHaveTextContent("上传视频");
    expect(screen.getByRole("region", { name: "当前发布任务" })).toHaveTextContent("46%");
    expect(screen.getByRole("region", { name: "当前发布任务" })).toHaveTextContent("上传视频");
    expect(scheduler.pendingCount()).toBe(1);

    await scheduler.runNext(3_000);
    expect(await screen.findByRole("alert")).toHaveTextContent("系统会继续重试");
    expect(scheduler.pendingCount()).toBe(1);

    await scheduler.runNext(3_000);

    await waitFor(() => expect(screen.getAllByText("已发布").length).toBeGreaterThan(0));
    expect(screen.queryByRole("progressbar", { name: "第二条发布视频上传进度" })).not.toBeInTheDocument();
    expect(scheduler.pendingCount()).toBe(0);
  });
});
