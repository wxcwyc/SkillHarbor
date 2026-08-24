// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { VideoPublicationPanel } from "../../src/ui/clip/video-publication-panel";
import { YoutubePublishControl } from "../../src/ui/clip/youtube-publish-control";
import type { OutputPlan } from "../../src/video/output-plan/types";

type PublicationResponse = {
  publication: {
    id: string;
    outputPlanId: string;
    outputPlanRevision: number;
    renderArtifactId: string;
    connectionId: string;
    platform: "youtube";
    metadataSnapshot: {
      title: string;
      description: string;
      tags: string[];
      coverText: string;
      pinnedComment: string;
    };
    strategySnapshot: {
      objective: string;
      strategy: string;
      targetAudience: string;
      contentType: string;
      entityId: string | null;
      entityName: string | null;
      segmentStructure: unknown[];
      narration: string;
      format: string;
    };
    privacyStatus: "private" | "unlisted" | "public";
    scheduledAt: string | null;
    publishedAt: string | null;
    providerVideoId: string | null;
    providerUrl: string | null;
    status: "draft" | "queued" | "uploading" | "processing" | "published" | "failed" | "cancelled";
    createdAt: string;
    updatedAt: string;
  };
  jobs: Array<{
    id: string;
    publicationId: string;
    kind: string;
    status: "queued" | "running" | "retry_wait" | "completed" | "failed" | "cancelled";
    stage: string;
    progress: number;
    attempt: number;
    nextAttemptAt: string | null;
    lastErrorCode: string | null;
    retryable: boolean;
    createdAt: string;
    updatedAt: string;
  }>;
};

function publicationState(
  overrides: Partial<PublicationResponse["publication"]> = {},
  jobOverrides: Partial<PublicationResponse["jobs"][number]> = {},
): PublicationResponse {
  return {
    publication: {
      id: "publication-1",
      outputPlanId: "output-1",
      outputPlanRevision: 3,
      renderArtifactId: "artifact-video-1",
      connectionId: "connection-1",
      platform: "youtube",
      metadataSnapshot: {
        title: "测试标题",
        description: "测试描述",
        tags: ["游戏"],
        coverText: "",
        pinnedComment: "",
      },
      strategySnapshot: {
        objective: "增长",
        strategy: "高光发布",
        targetAudience: "玩家",
        contentType: "game",
        entityId: null,
        entityName: "Bellwright",
        segmentStructure: [],
        narration: "测试口播",
        format: "short-vertical",
      },
      privacyStatus: "private",
      scheduledAt: null,
      publishedAt: null,
      providerVideoId: null,
      providerUrl: null,
      status: "queued",
      createdAt: "2026-07-30T10:00:00.000Z",
      updatedAt: "2026-07-30T10:00:00.000Z",
      ...overrides,
    },
    jobs: [{
      id: "publishing-job-1",
      publicationId: "publication-1",
      kind: "youtube_upload",
      status: "queued",
      stage: "waiting",
      progress: 0,
      attempt: 0,
      nextAttemptAt: "2026-07-30T10:00:00.000Z",
      lastErrorCode: null,
      retryable: false,
      createdAt: "2026-07-30T10:00:00.000Z",
      updatedAt: "2026-07-30T10:00:00.000Z",
      ...jobOverrides,
    }],
  };
}

function panelPlan(): OutputPlan {
  return {
    id: "output-1",
    campaignId: "campaign-1",
    campaignVersion: 1,
    jobId: "job-1",
    revision: 3,
    schemaVersion: 1,
    status: "active",
    sourceAssetIds: ["asset-1"],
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
        voiceoverVolume: 1,
        bgm: null,
      },
    },
    delivery: {
      title: "测试标题",
      description: "测试描述",
      tags: ["游戏"],
      aspectRatio: "9:16",
      subtitleMode: "burn_in",
      publicationChecklist: [],
    },
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
  };
}

function panelConnection() {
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
    lastValidatedAt: "2026-07-30T09:00:00.000Z",
    createdAt: "2026-07-30T09:00:00.000Z",
    updatedAt: "2026-07-30T09:30:00.000Z",
    defaultPrivacyStatus: "private",
    defaultScheduleMode: "immediate",
  };
}

function renderPanel(overrides: Partial<React.ComponentProps<typeof VideoPublicationPanel>> = {}) {
  const props: React.ComponentProps<typeof VideoPublicationPanel> = {
    plan: panelPlan(),
    artifacts: [],
    publicationGenerationBusy: false,
    onDeliveryChange: vi.fn(),
    onRegeneratePublication: vi.fn(),
    ...overrides,
  };
  return render(<VideoPublicationPanel {...props} />);
}

function renderControl(overrides: Partial<React.ComponentProps<typeof YoutubePublishControl>> = {}) {
  const fetchFn = vi.fn(async () => new Response(JSON.stringify({ publications: [] }), { status: 200 }));
  const props: React.ComponentProps<typeof YoutubePublishControl> = {
    outputPlanId: "output-1",
    outputPlanRevision: 3,
    publicationPackageReady: true,
    selectedConnectionId: "connection-1",
    finalVideoArtifact: {
      id: "artifact-video-1",
      sizeBytes: 10 * 1024 * 1024,
      durationMs: 22_000,
      width: 1080,
      height: 1920,
      downloadUrl: "/api/video/artifacts/artifact-video-1",
      outputPlanRevision: 3,
    },
    fetchFn,
    ...overrides,
  };
  return {
    fetchFn,
    ...render(<YoutubePublishControl {...props} />),
  };
}

async function flushAsyncWork(passes = 20) {
  for (let index = 0; index < passes; index += 1) {
    await Promise.resolve();
  }
}

function createManualScheduler() {
  let nextId = 1;
  const pending = new Map<number, { delay: number; callback: () => void }>();
  return {
    schedulePoll(callback: TimerHandler, delay?: number) {
      const id = nextId++;
      pending.set(id, {
        delay: delay ?? 0,
        callback: callback as () => void,
      });
      return id;
    },
    clearScheduledPoll(id: number | undefined) {
      if (id !== undefined) {
        pending.delete(id);
      }
    },
    async runNext(expectedDelay?: number) {
      const next = pending.entries().next().value as [number, { delay: number; callback: () => void }] | undefined;
      if (!next) {
        throw new Error("no pending scheduled poll");
      }
      const [id, job] = next;
      if (expectedDelay !== undefined) {
        expect(job.delay).toBe(expectedDelay);
      }
      pending.delete(id);
      await act(async () => {
        job.callback();
        await flushAsyncWork();
      });
    },
    pendingCount() {
      return pending.size;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe("YoutubePublishControl", () => {
  test("orders publication metadata before channel selection and the final publish action", async () => {
    renderPanel();

    const titleInput = screen.getByLabelText("发布标题");
    const channelSelector = await screen.findByRole("region", { name: "选择 YouTube 发布频道" });
    const publishControl = screen.getByRole("region", { name: "YouTube 发布" });

    expect(titleInput.compareDocumentPosition(channelSelector) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(channelSelector.compareDocumentPosition(publishControl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("does not render Task7 publish-control global classes after the portability refactor", async () => {
    const { container } = renderControl();

    await waitFor(() => expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeEnabled());
    expect(container.querySelector('[class*="videoops-youtube-publish-"]')).toBeNull();
  });

  test("applies channel defaults and resets per-video overrides when the channel changes", async () => {
    const { rerender } = renderControl({
      defaultPrivacyStatus: "unlisted",
      defaultScheduleMode: "immediate",
    });

    await waitFor(() => expect(screen.getByRole("radio", { name: "不公开" })).toBeChecked());
    fireEvent.click(screen.getByRole("radio", { name: "公开" }));
    expect(screen.getByRole("radio", { name: "公开" })).toBeChecked();

    rerender(
      <YoutubePublishControl
        outputPlanId="output-1"
        outputPlanRevision={3}
        publicationPackageReady
        selectedConnectionId="connection-2"
        defaultPrivacyStatus="public"
        defaultScheduleMode="future"
        finalVideoArtifact={{
          id: "artifact-video-1",
          sizeBytes: 10 * 1024 * 1024,
          durationMs: 22_000,
          width: 1080,
          height: 1920,
          downloadUrl: "/api/video/artifacts/artifact-video-1",
          outputPlanRevision: 3,
        }}
        fetchFn={vi.fn(async () => new Response(JSON.stringify({ publications: [] }), { status: 200 }))}
      />,
    );

    await waitFor(() => expect(screen.getByRole("radio", { name: "定时发布" })).toBeChecked());
    expect(screen.getByRole("radio", { name: "私密" })).toBeChecked();
    expect(screen.getByLabelText("计划发布时间")).toHaveValue("");
  });

  test("keeps publishing disabled until channel, final artifact, and publication package are ready", async () => {
    const { rerender, fetchFn } = renderControl({
      publicationPackageReady: false,
      selectedConnectionId: null,
      finalVideoArtifact: null,
    });

    expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeDisabled();
    expect(fetchFn).not.toHaveBeenCalled();

    rerender(
      <YoutubePublishControl
        outputPlanId="output-1"
        outputPlanRevision={3}
        publicationPackageReady
        selectedConnectionId={null}
        finalVideoArtifact={null}
        fetchFn={fetchFn}
      />,
    );
    expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeDisabled();

    rerender(
      <YoutubePublishControl
        outputPlanId="output-1"
        outputPlanRevision={3}
        publicationPackageReady
        selectedConnectionId="connection-1"
        finalVideoArtifact={{
          id: "artifact-video-1",
          sizeBytes: 10 * 1024 * 1024,
          durationMs: 22_000,
          width: 1080,
          height: 1920,
          downloadUrl: "/api/video/artifacts/artifact-video-1",
          outputPlanRevision: 3,
        }}
        fetchFn={fetchFn}
      />,
    );

    await waitFor(() => {
      expect(fetchFn).toHaveBeenCalledWith("/api/video/publications", expect.objectContaining({ cache: "no-store" }));
    });
    expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: "不公开" }));
    fireEvent.click(screen.getByRole("radio", { name: "定时发布" }));
    expect(screen.getByRole("button", { name: "安排定时发布" })).toBeDisabled();
    expect(screen.getByLabelText("计划发布时间")).toBeInTheDocument();
  });

  test("forces scheduled publications to stay private and submits the private payload", async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/publications" && !init?.method) {
        return new Response(JSON.stringify({ publications: [] }), { status: 200 });
      }
      if (url === "/api/video/publications" && init?.method === "POST") {
        return new Response(JSON.stringify({
          publication: publicationState({
            privacyStatus: "private",
            scheduledAt: "2026-07-31T10:00:00.000Z",
          }).publication,
          job: publicationState().jobs[0],
        }), { status: 201 });
      }
      return new Response(JSON.stringify({ error: `unexpected ${url}` }), { status: 500 });
    });

    renderControl({ fetchFn });

    await waitFor(() => expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeEnabled());
    fireEvent.click(screen.getByRole("radio", { name: "不公开" }));
    expect(screen.getByRole("radio", { name: "不公开" })).toBeChecked();

    fireEvent.click(screen.getByRole("radio", { name: "定时发布" }));

    expect(screen.getByRole("radio", { name: "私密" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "不公开" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "公开" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("计划发布时间"), {
      target: { value: "2026-07-31T18:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "安排定时发布" }));
    await flushAsyncWork();

    const scheduledCreate = fetchFn.mock.calls.find(([request, init]) =>
      request.toString() === "/api/video/publications" && init?.method === "POST",
    );
    expect(scheduledCreate).toBeDefined();
    expect(JSON.parse(scheduledCreate?.[1]?.body as string)).toMatchObject({
      privacyStatus: "private",
      scheduledAt: "2026-07-31T10:00:00.000Z",
    });
  });

  test("enforces panel prerequisites and still creates only one publication on rapid integrated submit", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/youtube/connections") {
        return new Response(JSON.stringify({
          connections: [panelConnection()],
        }), { status: 200 });
      }
      if (url === "/api/video/publications" && !init?.method) {
        return new Response(JSON.stringify({ publications: [] }), { status: 200 });
      }
      if (url === "/api/video/publications" && init?.method === "POST") {
        return new Response(JSON.stringify({
          publication: publicationState().publication,
          job: publicationState().jobs[0],
        }), { status: 201 });
      }
      if (url === "/api/video/publications/publication-1") {
        return new Response(JSON.stringify(publicationState()), { status: 200 });
      }
      return new Response(JSON.stringify({ error: `unexpected ${url}` }), { status: 500 });
    });

    vi.stubGlobal("fetch", fetchMock);
    const view = renderPanel();

    expect(await screen.findByText("Alpha Channel")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeDisabled();

    view.rerender(
      <VideoPublicationPanel
        plan={{
          ...panelPlan(),
          delivery: {
            ...panelPlan().delivery,
            generation: {
              status: "succeeded",
              promptVersion: "publication-v1",
              validationErrors: [],
            },
          },
        }}
        artifacts={[]}
        publicationGenerationBusy={false}
        onDeliveryChange={vi.fn()}
        onRegeneratePublication={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeDisabled();

    view.rerender(
      <VideoPublicationPanel
        plan={{
          ...panelPlan(),
          delivery: {
            ...panelPlan().delivery,
            generation: {
              status: "succeeded",
              promptVersion: "publication-v1",
              validationErrors: [],
            },
          },
        }}
        artifacts={[{
          id: "artifact-video-1",
          kind: "video",
          downloadUrl: "/api/video/artifacts/artifact-video-1",
          sizeBytes: 10 * 1024 * 1024,
          durationMs: 22_000,
          width: 1080,
          height: 1920,
          outputPlanRevision: 3,
        }]}
        publicationGenerationBusy={false}
        onDeliveryChange={vi.fn()}
        onRegeneratePublication={vi.fn()}
      />,
    );

    const publishButton = await screen.findByRole("button", { name: "立即发布到 YouTube" });
    expect(publishButton).toBeEnabled();

    fireEvent.click(publishButton);
    fireEvent.click(publishButton);

    await waitFor(() => expect(screen.getAllByText("等待发布服务接单").length).toBeGreaterThan(0));
    expect(fetchMock.mock.calls.filter(([request, init]) =>
      request.toString() === "/api/video/publications" && init?.method === "POST",
    )).toHaveLength(1);
  });

  test("keeps publishing disabled when only an older revision video artifact is available", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/youtube/connections") {
        return new Response(JSON.stringify({
          connections: [panelConnection()],
        }), { status: 200 });
      }
      if (url === "/api/video/publications") {
        return new Response(JSON.stringify({ publications: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: `unexpected ${url}` }), { status: 500 });
    });

    vi.stubGlobal("fetch", fetchMock);
    renderPanel({
      plan: {
        ...panelPlan(),
        delivery: {
          ...panelPlan().delivery,
          generation: {
            status: "succeeded",
            promptVersion: "publication-v1",
            validationErrors: [],
          },
        },
      },
      artifacts: [{
        id: "artifact-video-old",
        kind: "video",
        downloadUrl: "/api/video/artifacts/artifact-video-old",
        sizeBytes: 10 * 1024 * 1024,
        durationMs: 22_000,
        width: 1080,
        height: 1920,
        outputPlanRevision: 2,
      }],
    });

    expect(await screen.findByText("Alpha Channel")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeDisabled());
    expect(fetchMock.mock.calls.filter(([request]) =>
      request.toString() === "/api/video/publications",
    )).toHaveLength(0);
  });

  test("creates one publication on rapid click, polls upload and processing status, then renders the published url", async () => {
    const scheduler = createManualScheduler();
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/publications" && !init?.method) {
        return new Response(JSON.stringify({ publications: [] }), { status: 200 });
      }
      if (url === "/api/video/publications" && init?.method === "POST") {
        return new Response(JSON.stringify({
          publication: publicationState().publication,
          job: publicationState().jobs[0],
        }), { status: 201 });
      }
      if (url === "/api/video/publications/publication-1") {
        const callCount = fetchFn.mock.calls.filter(([request]) => request.toString() === url).length;
        if (callCount === 1) {
          return new Response(JSON.stringify(publicationState(
            { status: "uploading", updatedAt: "2026-07-30T10:00:02.000Z" },
            { status: "running", stage: "uploading", progress: 0.4, updatedAt: "2026-07-30T10:00:02.000Z" },
          )), { status: 200 });
        }
        if (callCount === 2) {
          return new Response(JSON.stringify(publicationState(
            {
              status: "processing",
              providerVideoId: "youtube-video-1",
              providerUrl: "https://youtube.example/watch?v=youtube-video-1",
              updatedAt: "2026-07-30T10:00:06.000Z",
            },
            {
              id: "publishing-job-2",
              kind: "youtube_processing_check",
              status: "running",
              stage: "processing",
              progress: 1,
              attempt: 0,
              updatedAt: "2026-07-30T10:00:06.000Z",
            },
          )), { status: 200 });
        }
        return new Response(JSON.stringify(publicationState(
          {
            status: "published",
            providerVideoId: "youtube-video-1",
            providerUrl: "https://youtube.example/watch?v=youtube-video-1",
            publishedAt: "2026-07-30T10:00:14.000Z",
            updatedAt: "2026-07-30T10:00:14.000Z",
          },
          {
            id: "publishing-job-2",
            kind: "youtube_processing_check",
            status: "completed",
            stage: "published",
            progress: 1,
            attempt: 0,
            updatedAt: "2026-07-30T10:00:14.000Z",
          },
        )), { status: 200 });
      }
      return new Response(JSON.stringify({ error: `unexpected ${url}` }), { status: 500 });
    });

    renderControl({
      fetchFn,
      schedulePoll: scheduler.schedulePoll as typeof window.setTimeout,
      clearScheduledPoll: scheduler.clearScheduledPoll as typeof window.clearTimeout,
    });

    await waitFor(() => expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeEnabled());
    const publishButton = screen.getByRole("button", { name: "立即发布到 YouTube" });
    fireEvent.click(publishButton);
    fireEvent.click(publishButton);
    await waitFor(() => expect(screen.getAllByText("等待发布服务接单").length).toBeGreaterThan(0));
    const lifecycle = screen.getByRole("list", { name: "YouTube 发布进度" });
    expect(lifecycle).toHaveTextContent("准备完成");
    expect(lifecycle).toHaveTextContent("等待发布服务");
    expect(lifecycle).toHaveTextContent("上传视频");
    expect(lifecycle).toHaveTextContent("YouTube 处理");
    expect(lifecycle).toHaveTextContent("发布完成");
    expect(screen.getByText("任务已提交，尚未开始上传。")).toBeInTheDocument();

    expect(fetchFn.mock.calls.filter(([request, init]) => init?.method === "POST" && request.toString() === "/api/video/publications").length).toBe(1);
    expect(scheduler.pendingCount()).toBe(1);

    await scheduler.runNext(2_000);
    expect(screen.getByRole("progressbar", { name: "YouTube 上传进度" })).toHaveValue(40);
    expect(screen.getByText("4.0 MB / 10.0 MB")).toBeInTheDocument();

    await scheduler.runNext(4_000);
    expect(screen.getAllByText("YouTube 正在处理视频").length).toBeGreaterThan(0);
    expect(screen.getByTestId("youtube-processing-activity")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar", { name: "YouTube 上传进度" })).not.toBeInTheDocument();

    await scheduler.runNext(8_000);
    expect(screen.getByRole("link", { name: "在 YouTube 查看" })).toHaveAttribute(
      "href",
      "https://youtube.example/watch?v=youtube-video-1",
    );
    expect(scheduler.pendingCount()).toBe(0);
  });

  test("shows a stable load error and stops polling when the publication status request rejects", async () => {
    const scheduler = createManualScheduler();
    const fetchFn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/publications" && !init?.method) {
        return Promise.resolve(new Response(JSON.stringify({ publications: [] }), { status: 200 }));
      }
      if (url === "/api/video/publications" && init?.method === "POST") {
        return Promise.resolve(new Response(JSON.stringify({
          publication: publicationState().publication,
          job: publicationState().jobs[0],
        }), { status: 201 }));
      }
      if (url === "/api/video/publications/publication-1") {
        return Promise.reject(new Error("network_down"));
      }
      return Promise.resolve(new Response(JSON.stringify({ error: `unexpected ${url}` }), { status: 500 }));
    });

    renderControl({
      fetchFn,
      schedulePoll: scheduler.schedulePoll as typeof window.setTimeout,
      clearScheduledPoll: scheduler.clearScheduledPoll as typeof window.clearTimeout,
    });

    await waitFor(() => expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "立即发布到 YouTube" }));
    await waitFor(() => expect(screen.getAllByText("等待发布服务接单").length).toBeGreaterThan(0));
    expect(scheduler.pendingCount()).toBe(1);

    await scheduler.runNext(2_000);

    expect(await screen.findByRole("alert")).toHaveTextContent("暂时无法读取 YouTube 发布状态，请稍后刷新重试。");
    expect(scheduler.pendingCount()).toBe(0);
    expect(fetchFn.mock.calls.filter(([request]) =>
      request.toString() === "/api/video/publications/publication-1",
    )).toHaveLength(1);
  });

  test("shows retry-wait details instead of claiming the worker has not accepted the task", async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === "/api/video/publications") {
        return new Response(JSON.stringify({
          publications: [publicationState(
            { status: "queued", updatedAt: "2026-08-03T07:40:06.971Z" },
            {
              status: "retry_wait",
              stage: "uploading",
              attempt: 5,
              nextAttemptAt: "2026-08-03T07:52:44.315Z",
              lastErrorCode: "YOUTUBE_UPLOAD_PROVIDER_ERROR",
              retryable: true,
              updatedAt: "2026-08-03T07:40:06.971Z",
            },
          )],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: `unexpected ${url}` }), { status: 500 });
    });

    renderControl({ fetchFn });

    expect(await screen.findByText("上传暂时中断，等待自动重试")).toBeInTheDocument();
    expect(screen.getByText(/YOUTUBE_UPLOAD_PROVIDER_ERROR/)).toBeInTheDocument();
    expect(screen.queryByText("等待发布服务接单")).not.toBeInTheDocument();
  });

  test("ignores a stale submit response after the selected channel and artifact change", async () => {
    const scheduler = createManualScheduler();
    let resolveCreate: ((value: Response) => void) | null = null;
    const createResponse = new Promise<Response>((resolve) => {
      resolveCreate = resolve;
    });
    const fetchFn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/publications" && !init?.method) {
        const body = url === "/api/video/publications"
          ? { publications: [] }
          : { publications: [] };
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
      }
      if (url === "/api/video/publications" && init?.method === "POST") {
        return createResponse;
      }
      if (url === "/api/video/publications/publication-1") {
        return Promise.resolve(new Response(JSON.stringify(publicationState()), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({ error: `unexpected ${url}` }), { status: 500 }));
    });

    const view = renderControl({
      fetchFn,
      schedulePoll: scheduler.schedulePoll as typeof window.setTimeout,
      clearScheduledPoll: scheduler.clearScheduledPoll as typeof window.clearTimeout,
    });

    await waitFor(() => expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "立即发布到 YouTube" }));

    view.rerender(
      <YoutubePublishControl
        outputPlanId="output-1"
        outputPlanRevision={4}
        publicationPackageReady
        selectedConnectionId="connection-2"
        finalVideoArtifact={{
          id: "artifact-video-2",
          sizeBytes: 10 * 1024 * 1024,
          durationMs: 22_000,
          width: 1080,
          height: 1920,
          downloadUrl: "/api/video/artifacts/artifact-video-2",
          outputPlanRevision: 4,
        }}
        fetchFn={fetchFn}
        schedulePoll={scheduler.schedulePoll as typeof window.setTimeout}
        clearScheduledPoll={scheduler.clearScheduledPoll as typeof window.clearTimeout}
      />,
    );

    await waitFor(() => expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeEnabled());

    if (!resolveCreate) {
      throw new Error("create response resolver missing");
    }
    const completeCreate: (value: Response) => void = resolveCreate;
    completeCreate(new Response(JSON.stringify({
      publication: publicationState().publication,
      job: publicationState().jobs[0],
    }), { status: 201 }));
    await flushAsyncWork();

    expect(screen.queryByText("等待发布服务接单")).not.toBeInTheDocument();
    expect(screen.getAllByText("准备发布").length).toBeGreaterThan(0);
    expect(scheduler.pendingCount()).toBe(0);
    expect(fetchFn.mock.calls.filter(([request]) =>
      request.toString() === "/api/video/publications/publication-1",
    )).toHaveLength(0);
  });

  test("retries an existing failed publication instead of creating a new one", async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/publications" && !init?.method) {
        return new Response(JSON.stringify({
          publications: [publicationState(
            { status: "failed", updatedAt: "2026-07-30T10:00:00.000Z" },
            { status: "failed", stage: "uploading", progress: 0.25, retryable: true, lastErrorCode: "YOUTUBE_UPLOAD_PROVIDER_ERROR" },
          )],
        }), { status: 200 });
      }
      if (url === "/api/video/publications/publication-1/retry") {
        return new Response(JSON.stringify({
          publication: publicationState(
            { status: "queued", updatedAt: "2026-07-30T10:01:00.000Z" },
            { id: "publishing-job-2", status: "queued", stage: "waiting", progress: 0, attempt: 1, retryable: false, updatedAt: "2026-07-30T10:01:00.000Z" },
          ).publication,
          job: publicationState(
            { status: "queued", updatedAt: "2026-07-30T10:01:00.000Z" },
            { id: "publishing-job-2", status: "queued", stage: "waiting", progress: 0, attempt: 1, retryable: false, updatedAt: "2026-07-30T10:01:00.000Z" },
          ).jobs[0],
        }), { status: 202 });
      }
      return new Response(JSON.stringify({ error: `unexpected ${url}` }), { status: 500 });
    });

    renderControl({ fetchFn });

    expect(await screen.findByRole("button", { name: "重试发布到 YouTube" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试发布到 YouTube" }));
    await flushAsyncWork();

    await waitFor(() => {
      expect(fetchFn).toHaveBeenCalledWith("/api/video/publications/publication-1/retry", expect.objectContaining({
        method: "POST",
      }));
    });
    expect(fetchFn.mock.calls.filter(([request, init]) => request.toString() === "/api/video/publications" && init?.method === "POST")).toHaveLength(0);
  });

  test.each([
    {
      name: "published",
      record: publicationState({
        status: "published",
        providerUrl: "https://youtube.example/watch?v=published",
        publishedAt: "2026-07-30T10:00:14.000Z",
      }),
    },
    {
      name: "cancelled",
      record: publicationState({ status: "cancelled" }, {
        status: "cancelled",
        stage: "cancelled",
      }),
    },
    {
      name: "failed but not retryable",
      record: publicationState({ status: "failed" }, {
        status: "failed",
        stage: "uploading",
        retryable: false,
        lastErrorCode: "YOUTUBE_UPLOAD_PROVIDER_ERROR",
      }),
    },
  ])("disables submit and never posts for a $name publication", async ({ record }) => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/publications" && !init?.method) {
        return new Response(JSON.stringify({ publications: [record] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: `unexpected ${url}` }), { status: 500 });
    });

    renderControl({ fetchFn });

    const submitButton = await screen.findByRole("button", { name: "立即发布到 YouTube" });
    await waitFor(() => expect(submitButton).toBeDisabled());
    fireEvent.click(submitButton);
    await flushAsyncWork();

    expect(fetchFn.mock.calls.filter(([request, init]) =>
      request.toString() === "/api/video/publications" && init?.method === "POST",
    )).toHaveLength(0);
    expect(fetchFn.mock.calls.filter(([request]) =>
      request.toString().includes("/retry"),
    )).toHaveLength(0);
  });

  test("renders a reauthorization state and stops polling when the selected channel changes", async () => {
    const scheduler = createManualScheduler();
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input.toString();
      if (url === "/api/video/publications" && !init?.method) {
        return new Response(JSON.stringify({ publications: [] }), { status: 200 });
      }
      if (url === "/api/video/publications" && init?.method === "POST") {
        return new Response(JSON.stringify({
          publication: publicationState().publication,
          job: publicationState().jobs[0],
        }), { status: 201 });
      }
      if (url === "/api/video/publications/publication-1") {
        return new Response(JSON.stringify(publicationState(
          { status: "queued", updatedAt: "2026-07-30T10:00:02.000Z" },
          {
            status: "retry_wait",
            stage: "reauthorization_required",
            progress: 0.15,
            retryable: false,
            lastErrorCode: "YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED",
            updatedAt: "2026-07-30T10:00:02.000Z",
          },
        )), { status: 200 });
      }
      return new Response(JSON.stringify({ error: `unexpected ${url}` }), { status: 500 });
    });

    const view = renderControl({
      fetchFn,
      schedulePoll: scheduler.schedulePoll as typeof window.setTimeout,
      clearScheduledPoll: scheduler.clearScheduledPoll as typeof window.clearTimeout,
    });

    await waitFor(() => expect(screen.getByRole("button", { name: "立即发布到 YouTube" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "立即发布到 YouTube" }));
    await waitFor(() => expect(screen.getAllByText("等待发布服务接单").length).toBeGreaterThan(0));
    await scheduler.runNext(2_000);
    expect(screen.getByText("频道授权失效，需要重新连接后再继续发布")).toBeInTheDocument();

    view.rerender(
      <YoutubePublishControl
        outputPlanId="output-1"
        outputPlanRevision={3}
        publicationPackageReady
        selectedConnectionId="connection-2"
        finalVideoArtifact={{
          id: "artifact-video-1",
          sizeBytes: 10 * 1024 * 1024,
          durationMs: 22_000,
          width: 1080,
          height: 1920,
          downloadUrl: "/api/video/artifacts/artifact-video-1",
          outputPlanRevision: 3,
        }}
        fetchFn={fetchFn}
        schedulePoll={scheduler.schedulePoll as typeof window.setTimeout}
        clearScheduledPoll={scheduler.clearScheduledPoll as typeof window.clearTimeout}
      />,
    );

    expect(scheduler.pendingCount()).toBe(0);
  });
});
