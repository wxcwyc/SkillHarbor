import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../../src/video/output-plan/store", () => ({
  getOutputPlan: vi.fn(),
  updateOutputPlan: vi.fn(),
}));
vi.mock("../../src/video/campaign/store", () => ({ getCampaignPlan: vi.fn() }));
vi.mock("../../src/video/portrait/store", () => ({ getVideoPortrait: vi.fn() }));
vi.mock("../../src/video/brief/store", () => ({ getCreativeBrief: vi.fn() }));
vi.mock("../../src/video/evidence/store", () => ({ listEvidenceRecords: vi.fn(() => []) }));

import { getCreativeBrief } from "../../src/video/brief/store";
import { getCampaignPlan } from "../../src/video/campaign/store";
import { generateOutputPlanPublication } from "../../src/video/output-plan/publication";
import { getOutputPlan, updateOutputPlan } from "../../src/video/output-plan/store";
import { getVideoPortrait } from "../../src/video/portrait/store";
import type { OutputPlan } from "../../src/video/output-plan/types";

const plan = {
  id: "output_1",
  campaignId: "campaign_1",
  jobId: "job_1",
  revision: 3,
  targetPlatform: "xiaohongshu",
  activeLanguage: "zh-CN",
  angle: "中世纪生存玩法",
  hypothesis: "帮助目标玩家理解核心循环",
  caption: "原始说明",
  riskNotes: [],
  delivery: {
    title: "原标题",
    description: "原描述",
    tags: ["原标签"],
    aspectRatio: "9:16",
    subtitleMode: "burn_in",
    publicationChecklist: [],
  },
  timeline: {
    narration: [{ text: "完整成片口播" }],
  },
} as unknown as OutputPlan;

beforeEach(() => {
  vi.mocked(getOutputPlan).mockReturnValue(structuredClone(plan));
  vi.mocked(getCampaignPlan).mockReturnValue({
    id: "campaign_1",
    videoPortraitId: "portrait_1",
    creativeBriefId: "brief_1",
  } as ReturnType<typeof getCampaignPlan>);
  vi.mocked(getVideoPortrait).mockReturnValue({
    id: "portrait_1",
    jobId: "job_1",
    summary: "开放世界中世纪生存与建设",
    contentIdentity: { entityName: "颂钟长鸣", entityType: "game" },
    risks: [],
    integrityConstraints: [],
  } as unknown as ReturnType<typeof getVideoPortrait>);
  vi.mocked(getCreativeBrief).mockReturnValue({
    objective: "seeding",
    audience: "喜欢中世纪生存游戏的玩家",
    tone: "自然、专业、不夸张",
    cta: "收藏并继续了解",
    forbiddenExpressions: [],
  } as unknown as ReturnType<typeof getCreativeBrief>);
  vi.mocked(updateOutputPlan).mockImplementation((_id, _revision, update) => ({
    ...plan,
    ...update,
    revision: 4,
  } as OutputPlan));
});

describe("generateOutputPlanPublication", () => {
  test("preserves existing publication fields when generation fails", async () => {
    const result = await generateOutputPlanPublication("output_1", 3, async () => ({ value: null }));

    expect(result.status).toBe("failed");
    expect(updateOutputPlan).toHaveBeenCalledWith("output_1", 3, {
      delivery: expect.objectContaining({
        title: "原标题",
        description: "原描述",
        tags: ["原标签"],
        generation: expect.objectContaining({ status: "failed" }),
      }),
    });
  });

  test("persists one coherent publication package from the final narration", async () => {
    const writer = vi.fn(async (input) => {
      expect(input.videoTranscript).toBe("完整成片口播");
      expect(input.operationGoal).toBe("种草推荐");
      expect(input.operationStrategy).toContain("小红书");
      return {
        model: "gpt-test",
        value: {
          platform: "小红书",
          operationGoal: "种草推荐",
          primaryTitle: "不只砍树盖房的中世纪生存游戏",
          alternativeTitles: ["颂钟长鸣值得关注的玩法循环", "探索建设与反抗如何放进同一世界"],
          coverText: "不只砍树盖房",
          description: "《颂钟长鸣》把探索、聚落建设和反抗发展放进同一个世界。",
          tags: ["颂钟长鸣", "中世纪生存", "开放世界", "城镇建设", "游戏推荐"],
          pinnedComment: "你更想先看建设还是带兵战斗？",
          missingInformation: [],
        },
      };
    });

    const result = await generateOutputPlanPublication("output_1", 3, writer);

    expect(result.status).toBe("succeeded");
    expect(updateOutputPlan).toHaveBeenCalledWith("output_1", 3, {
      delivery: expect.objectContaining({
        title: "不只砍树盖房的中世纪生存游戏",
        alternativeTitles: ["颂钟长鸣值得关注的玩法循环", "探索建设与反抗如何放进同一世界"],
        generation: expect.objectContaining({ status: "succeeded", model: "gpt-test" }),
      }),
    });
  });
});
