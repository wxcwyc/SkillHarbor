import { beforeEach, describe, expect, test } from "vitest";
import { saveVideoAnalysisBundle } from "../../src/video/analysis-store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob, getVideoOpsJob } from "../../src/video/job-store";
import { __resetVideoPortraitStoreForTests } from "../../src/video/portrait/store";

beforeEach(() => {
  __resetVideoOpsJobStoreForTests();
  __resetVideoPortraitStoreForTests();
});

describe("video portrait routes", () => {
  test("generates and confirms a portrait for a job", async () => {
    const job = createVideoOpsJob({
      sourceAssetIds: ["asset-1"],
      objective: "growth",
      targetPlatform: "douyin",
      contentType: "game",
      status: "analyzed",
    });
    saveVideoAnalysisBundle({
      assetId: "asset-1",
      metadata: { title: "Game", durationMs: 30_000 },
      signals: [{ kind: "sceneChange", startMs: 2_000, endMs: 4_000, score: 0.8 }],
      classification: { contentType: "game", confidence: 0.8, reasons: [] },
      riskSignals: [],
      createdAt: "2026-07-20T00:00:00.000Z",
    });

    const { POST } = await import("../../app/api/video/portraits/route");
    const generated = await POST(new Request("http://localhost/api/video/portraits", {
      method: "POST",
      body: JSON.stringify({ jobId: job.id }),
    }));
    const generatedBody = await generated.json();
    expect(generated.status).toBe(200);
    expect(generatedBody.portrait.status).toBe("needs_confirmation");
    expect(getVideoOpsJob(job.id)?.portraitIds).toContain(generatedBody.portrait.id);
    expect(getVideoOpsJob(job.id)?.status).toBe("portrait_ready");

    const { PATCH } = await import("../../app/api/video/portraits/[portraitId]/route");
    const confirmed = await PATCH(new Request("http://localhost", {
      method: "PATCH",
      body: JSON.stringify({ action: "confirm", summary: "用户确认后的战斗摘要" }),
    }), { params: Promise.resolve({ portraitId: generatedBody.portrait.id }) });
    expect(confirmed.status).toBe(200);
    expect((await confirmed.json()).portrait).toMatchObject({
      status: "confirmed",
      summary: "用户确认后的战斗摘要",
    });
    expect(getVideoOpsJob(job.id)?.status).toBe("portrait_confirmed");
  });
});
