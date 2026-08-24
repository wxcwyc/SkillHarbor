import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../src/video/output-plan/publication", () => ({
  generateOutputPlanPublication: vi.fn(),
}));
vi.mock("../../src/video/output-plan/store", () => ({
  getOutputPlan: vi.fn(),
}));

import { GET, POST } from "../../app/api/video/output-plans/[outputPlanId]/publication/route";
import { generateOutputPlanPublication } from "../../src/video/output-plan/publication";
import { getOutputPlan } from "../../src/video/output-plan/store";

const context = { params: Promise.resolve({ outputPlanId: "output_1" }) };

beforeEach(() => {
  vi.mocked(generateOutputPlanPublication).mockReset();
  vi.mocked(getOutputPlan).mockReset();
});

describe("output publication route", () => {
  test("requires an expected revision", async () => {
    const response = await POST(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({}),
    }), context);

    expect(response.status).toBe(400);
  });

  test("returns the synchronized output plan", async () => {
    vi.mocked(generateOutputPlanPublication).mockResolvedValue({
      status: "succeeded",
      outputPlan: { id: "output_1", revision: 4 },
    } as Awaited<ReturnType<typeof generateOutputPlanPublication>>);

    const response = await POST(new Request("http://localhost", {
      method: "POST",
      body: JSON.stringify({ expectedRevision: 3 }),
    }), context);

    expect(response.status).toBe(200);
    expect(generateOutputPlanPublication).toHaveBeenCalledWith("output_1", 3);
    expect(await response.json()).toMatchObject({ status: "succeeded", outputPlan: { revision: 4 } });
  });

  test("downloads the current publication package instead of a render-time snapshot", async () => {
    vi.mocked(getOutputPlan).mockReturnValue({
      id: "output_1",
      revision: 7,
      targetPlatform: "douyin",
      activeLanguage: "zh-CN",
      timeline: { audio: {} },
      delivery: {
        title: "最新标题",
        alternativeTitles: ["备选"],
        coverText: "封面",
        description: "最新描述",
        tags: ["游戏"],
        pinnedComment: "欢迎讨论",
        missingInformation: [],
        aspectRatio: "9:16",
        subtitleMode: "burn_in",
        publicationChecklist: ["检查事实"],
        generation: {
          status: "succeeded",
          promptVersion: "publication-v1",
          validationErrors: [],
        },
      },
    } as unknown as ReturnType<typeof getOutputPlan>);

    const response = await GET(new Request("http://localhost"), context);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toContain("output_1-publication.json");
    expect(await response.json()).toMatchObject({
      outputPlanRevision: 7,
      title: "最新标题",
      description: "最新描述",
      aspectRatio: "9:16",
      subtitleMode: "burn_in",
      publicationChecklist: ["检查事实"],
      generation: { status: "succeeded" },
    });
  });
});
