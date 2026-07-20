import { beforeEach, describe, expect, test } from "vitest";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import { __resetVideoJobContextStoreForTests } from "../../src/video/context/store";

beforeEach(() => {
  __resetVideoOpsJobStoreForTests();
  __resetVideoJobContextStoreForTests();
});

describe("video job context route", () => {
  test("patches and retrieves confirmation context", async () => {
    const job = createVideoOpsJob({ sourceAssetIds: ["asset-1"], objective: "growth", targetPlatform: "douyin", contentType: "game" });
    const { GET, PATCH } = await import("../../app/api/video/jobs/[jobId]/context/route");
    const params = { params: Promise.resolve({ jobId: job.id }) };
    const patched = await PATCH(new Request("http://localhost", {
      method: "PATCH",
      body: JSON.stringify({ entityLabel: "原神", backgroundText: "探索实录", trustedText: "用户补充", trustedUrls: ["https://ys.mihoyo.com/"] }),
    }), params);
    expect(patched.status).toBe(200);
    const loaded = await GET(new Request("http://localhost"), params);
    expect((await loaded.json()).context).toMatchObject({ entityLabel: "原神", backgroundText: "探索实录" });
  });

  test("rejects non-http trusted urls", async () => {
    const job = createVideoOpsJob({ sourceAssetIds: ["asset-1"], objective: "growth", targetPlatform: "douyin", contentType: "game" });
    const { PATCH } = await import("../../app/api/video/jobs/[jobId]/context/route");
    const response = await PATCH(new Request("http://localhost", {
      method: "PATCH",
      body: JSON.stringify({ trustedUrls: ["javascript:alert(1)"] }),
    }), { params: Promise.resolve({ jobId: job.id }) });
    expect(response.status).toBe(400);
  });
});
