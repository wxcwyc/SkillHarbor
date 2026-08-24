import { beforeEach, describe, expect, test, vi } from "vitest";

const rewrite = vi.hoisted(() => vi.fn());

vi.mock("../../src/video/output-plan/narration-rewrite", () => ({
  rewriteOutputPlanNarration: rewrite,
}));

import { POST } from "../../app/api/video/output-plans/[outputPlanId]/narration/route";

describe("output plan narration rewrite route", () => {
  beforeEach(() => rewrite.mockReset());

  test("rewrites narration without changing the selected output identity", async () => {
    rewrite.mockResolvedValue({
      outputPlan: { id: "output_1", revision: 4 },
      mode: "llm",
    });

    const response = await POST(new Request("http://localhost/api/video/output-plans/output_1/narration", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: 3 }),
    }), { params: Promise.resolve({ outputPlanId: "output_1" }) });

    expect(response.status).toBe(200);
    expect(rewrite).toHaveBeenCalledWith("output_1", 3);
    await expect(response.json()).resolves.toMatchObject({
      outputPlan: { id: "output_1", revision: 4 },
      mode: "llm",
    });
  });

  test("requires optimistic concurrency revision", async () => {
    const response = await POST(new Request("http://localhost/api/video/output-plans/output_1/narration", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    }), { params: Promise.resolve({ outputPlanId: "output_1" }) });

    expect(response.status).toBe(400);
    expect(rewrite).not.toHaveBeenCalled();
  });

  test("passes a requested voice language through the atomic narration rewrite", async () => {
    rewrite.mockResolvedValue({
      outputPlan: { id: "output_1", revision: 4 },
      mode: "llm",
    });
    const voice = { language: "en-US", voice: "marin", speed: 1.05 };

    const response = await POST(new Request("http://localhost/api/video/output-plans/output_1/narration", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: 3, voice }),
    }), { params: Promise.resolve({ outputPlanId: "output_1" }) });

    expect(response.status).toBe(200);
    expect(rewrite).toHaveBeenCalledWith("output_1", 3, undefined, voice);
  });

  test("returns explicit narration failure while preserving clips without fabricated narration", async () => {
    rewrite.mockResolvedValue({
      outputPlan: {
        id: "output_1",
        revision: 4,
        narrationGeneration: {
          status: "failed",
          mode: "llm",
          promptVersion: "narration-v3",
          attemptCount: 3,
          validationErrors: [{ code: "SCHEMA_INVALID", message: "模型响应不可用" }],
        },
        timeline: {
          clips: [{ id: "clip_1", enabled: true }],
          narration: [],
        },
      },
      mode: "failed",
      degradedReason: "llm_narration_validation_failed",
    });

    const response = await POST(new Request("http://localhost/api/video/output-plans/output_1/narration", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ expectedRevision: 3 }),
    }), { params: Promise.resolve({ outputPlanId: "output_1" }) });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      mode: "failed",
      outputPlan: {
        narrationGeneration: { status: "failed" },
        timeline: {
          clips: [{ id: "clip_1" }],
          narration: [],
        },
      },
    });
  });
});
