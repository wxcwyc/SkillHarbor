import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetCampaignGenerationTraceStoreForTests,
  listCampaignGenerationTraces,
} from "../../src/video/campaign/generation-trace-store";
import { generateCampaignNarration } from "../../src/video/campaign/narration";
import type { CreativeBrief } from "../../src/video/brief/types";
import type { CampaignCandidate } from "../../src/video/candidates/types";
import type { VideoPortrait } from "../../src/video/portrait/types";

beforeEach(() => __resetCampaignGenerationTraceStoreForTests());

describe("campaign generation trace", () => {
  test("persists each rejected narration attempt with prompt, raw output, errors and final status", async () => {
    const candidate = {
      id: "candidate_1",
      jobId: "job_1",
      creativeBriefId: "brief_1",
      creativeBriefVersion: 1,
      sourceAssetId: "asset_1",
      videoPortraitId: "portrait_1",
      videoPortraitVersion: 1,
      portraitSliceId: "slice_1",
      portraitTimelineUnitIds: ["unit_1"],
      evidenceIds: ["evidence_1"],
      startMs: 0,
      endMs: 6_000,
      role: "hook",
      title: "角色走上坡道",
      reason: "建立环境",
      objectiveScore: 0.7,
      valueScores: [],
      riskScore: 0,
      riskFlags: [],
      integrityConstraints: [],
      status: "active",
      createdAt: "2026-07-28T00:00:00.000Z",
    } satisfies CampaignCandidate;
    const portrait = {
      id: "portrait_1",
      jobId: "job_1",
      summary: "中世纪游戏探索",
      contentIdentity: { contentType: "game", entityName: "颂钟长鸣", entityType: "game", confidence: 0.9 },
      timelineUnits: [],
      integrityConstraints: [],
      risks: [],
    } as unknown as VideoPortrait;
    const brief = {
      id: "brief_1",
      objective: "growth",
      audience: "中世纪游戏玩家",
      tone: "直接、可信",
      cta: "关注后续实机",
    } as unknown as CreativeBrief;

    await generateCampaignNarration({
      candidates: [candidate],
      portrait,
      brief,
      angle: "探索路线",
      targetPlatform: "douyin",
    }, async () => ({
      narration: null,
      model: "gpt-5.4",
      renderedPrompt: "prompt without secrets",
      rawResponse: "not-json",
      parsedResponse: null,
      inputSnapshot: { channel: "抖音" },
      providerError: "Invalid JSON",
    }));

    const traces = listCampaignGenerationTraces({ briefId: "brief_1" });
    expect(traces).toHaveLength(3);
    expect(traces[0]).toMatchObject({
      promptVersion: "narration-v7",
      channel: "抖音",
      operationGoal: "提高目标受众的完播率和关注转化",
      renderedPrompt: "prompt without secrets",
      rawResponse: "not-json",
      retryCount: 0,
      finalStatus: "rejected",
      validationErrors: [expect.objectContaining({ code: "SCHEMA_INVALID" })],
    });
    expect(traces.at(-1)?.finalStatus).toBe("failed");
    expect(JSON.stringify(traces)).not.toContain("apiKey");
  });
});
