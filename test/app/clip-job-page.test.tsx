import React from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";
import {
  __resetVideoOpsJobStoreForTests,
  createVideoOpsJob,
} from "../../src/video/job-store";

const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
const workspacePropsSpy = vi.hoisted(() => vi.fn());
const listOutputPlansMock = vi.hoisted(() =>
  vi.fn<(filter?: { jobId?: string }) => Array<{ status: string }>>(() => []),
);

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
}));

vi.mock("../../src/ui/clip/video-ops-job-workspace", () => ({
  VideoOpsJobWorkspace: (props: {
    initialJob: { id: string };
    initialSourceAssets: Array<{ id: string; storagePath?: string }>;
  }) => {
    workspacePropsSpy(props);
    return <div>workspace:{props.initialJob.id}:{props.initialSourceAssets.length}</div>;
  },
}));

vi.mock("../../src/video/output-plan/store", () => ({
  listOutputPlans: listOutputPlansMock,
}));

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
  notFoundMock.mockClear();
  workspacePropsSpy.mockReset();
  listOutputPlansMock.mockReset();
  listOutputPlansMock.mockReturnValue([]);
});

describe("clip job page", () => {
  test("loads the job workspace without exposing source storage paths in client props", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Local source",
      storagePath: "/tmp/local-source.mp4",
      platformVideoId: "local:page",
    });
    const job = createVideoOpsJob({
      sourceAssetIds: [asset.id],
    });
    const Page = (await import("../../app/clip/jobs/[jobId]/page")).default;

    render(
      await Page({
        params: Promise.resolve({ jobId: job.id }),
      }),
    );

    expect(screen.getByText(`workspace:${job.id}:1`)).toBeInTheDocument();
    expect(workspacePropsSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        initialJob: expect.objectContaining({ id: job.id }),
        initialSourceAssets: [expect.not.objectContaining({ storagePath: expect.anything() })],
      }),
    );
  });

  test("returns not found when the job does not exist", async () => {
    const Page = (await import("../../app/clip/jobs/[jobId]/page")).default;

    await expect(
      Page({
        params: Promise.resolve({ jobId: "videoops_job_missing" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  test("opens final editing when the job already has an active output plan", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Local source",
      storagePath: "/tmp/local-source.mp4",
      platformVideoId: "local:restored-output",
    });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    listOutputPlansMock.mockReturnValue([{ status: "active" }]);
    const Page = (await import("../../app/clip/jobs/[jobId]/page")).default;

    render(await Page({ params: Promise.resolve({ jobId: job.id }) }));

    expect(workspacePropsSpy).toHaveBeenCalledWith(
      expect.objectContaining({ initialStage: "edit" }),
    );
  });
});
