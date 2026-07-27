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
});
