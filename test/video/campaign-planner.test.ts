import { beforeEach, describe, expect, test, vi } from "vitest";

const llmMocks = vi.hoisted(() => ({
  resolveConnection: vi.fn(),
  requestStructuredJson: vi.fn(),
}));

vi.mock("../../src/video/llm-connection", () => ({
  resolveVideoOpsLlmConnection: llmMocks.resolveConnection,
}));

vi.mock("../../src/llm/provider", () => ({
  requestProviderStructuredJson: llmMocks.requestStructuredJson,
}));

import { createCreativeBrief } from "../../src/video/brief/service";
import { __resetCreativeBriefStoreForTests, confirmCreativeBrief } from "../../src/video/brief/store";
import { planCampaign } from "../../src/video/campaign/planner";
import { refreshCampaignPlanStaleness } from "../../src/video/campaign/staleness";
import { __resetCampaignPlanStoreForTests, getCampaignPlan, listCampaignPlans } from "../../src/video/campaign/store";
import { __resetCampaignCandidateStoreForTests } from "../../src/video/candidates/store";
import { __resetEvidenceStoreForTests, createEvidenceRecord } from "../../src/video/evidence/store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait } from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";

function portraitInput(jobId: string): CreateVideoPortraitInput {
  const units = [
    { id: "unit_hook", startMs: 1_000, endMs: 8_000, role: "hook", summary: "突然遭遇强敌", values: ["emotion", "novelty"] },
    { id: "unit_proof", startMs: 8_000, endMs: 18_000, role: "proof", summary: "连续精准操作", values: ["skill", "proof"] },
    { id: "unit_payoff", startMs: 18_000, endMs: 27_000, role: "payoff", summary: "完成残局反杀", values: ["emotion", "skill"] },
  ];
  return {
    jobId, sourceAssetIds: ["video_asset_1"], analysisBundleIds: ["analysis_1"], evidenceIds: ["evidence_1", "evidence_2"], entityProfileIds: ["entity_1"],
    status: "needs_confirmation",
    contentIdentity: { contentType: "game", entityName: "Valorant", entityType: "game", confidence: 0.95 },
    summary: "一局排位中的残局反杀", structure: ["setup", "conflict", "payoff"],
    timelineUnits: units.map((unit, index) => ({
      id: unit.id, sourceAssetId: "video_asset_1", analysisBundleId: "analysis_1", semanticSegmentIds: [`segment_${index + 1}`],
      startMs: unit.startMs, endMs: unit.endMs, role: unit.role, summary: unit.summary,
      evidenceIds: [`evidence_${Math.min(index + 1, 2)}`], valueDimensions: unit.values, riskFlags: [],
    })),
    valueMap: [
      { dimension: "emotion", score: 0.9, evidenceIds: ["evidence_1"] },
      { dimension: "novelty", score: 0.85, evidenceIds: ["evidence_1"] },
      { dimension: "skill", score: 0.95, evidenceIds: ["evidence_2"] },
      { dimension: "proof", score: 0.8, evidenceIds: ["evidence_2"] },
    ],
    clipOpportunities: units.map((unit, index) => ({
      id: `opportunity_${index + 1}`, timelineUnitIds: [unit.id], role: unit.role,
      reason: unit.summary, evidenceIds: [`evidence_${Math.min(index + 1, 2)}`], score: 0.92 - index * 0.05,
    })),
    integrityConstraints: ["保留交战上下文"], risks: [], quality: { score: 0.9, completeness: 1, timedEvidenceCoverage: 1 },
    degradedReasons: [], missingContext: [], riskBoundaries: [], generation: { mode: "deterministic" },
    dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
}

beforeEach(() => {
  llmMocks.resolveConnection.mockReset();
  llmMocks.resolveConnection.mockReturnValue(null);
  llmMocks.requestStructuredJson.mockReset();
  __resetVideoOpsJobStoreForTests();
  __resetVideoPortraitStoreForTests();
  __resetCreativeBriefStoreForTests();
  __resetCampaignCandidateStoreForTests();
  __resetCampaignPlanStoreForTests();
  __resetEvidenceStoreForTests();
});

function arrange(outputCount: 1 | 2 | 3 = 2) {
  const job = createVideoOpsJob({ sourceAssetIds: ["video_asset_1"] });
  const portrait = createVideoPortrait(portraitInput(job.id));
  confirmVideoPortrait(portrait.id);
  const brief = createCreativeBrief({
    jobId: job.id, videoPortraitId: portrait.id, objective: "growth", targetPlatforms: ["douyin", "tiktok"],
    outputCount, focusPoints: ["emotion", "skill"], durationRangeMs: { min: 8_000, max: 30_000 }, maxCrossOutputOverlap: 0.65,
    audience: "想提升残局判断的竞技玩家", tone: "有悬念、紧凑、可信", cta: "关注后继续学习残局思路",
  });
  confirmCreativeBrief(brief.id);
  return { job, portrait, brief };
}

function arrangeWithoutResultEvidence() {
  const job = createVideoOpsJob({ sourceAssetIds: ["video_asset_1"] });
  const input = portraitInput(job.id);
  const roles = ["hook", "action", "transition"];
  input.structure = ["setup", "action", "transition"];
  input.timelineUnits = input.timelineUnits.map((unit, index) => ({ ...unit, role: roles[index]! }));
  input.clipOpportunities = input.clipOpportunities.map((opportunity, index) => ({
    ...opportunity,
    role: roles[index]!,
  }));
  input.valueMap = input.valueMap.filter((item) => item.dimension !== "proof");
  const portrait = createVideoPortrait(input);
  confirmVideoPortrait(portrait.id);
  const brief = createCreativeBrief({
    jobId: job.id, videoPortraitId: portrait.id, objective: "growth", targetPlatforms: ["douyin"],
    outputCount: 1, focusPoints: ["emotion"], durationRangeMs: { min: 8_000, max: 30_000 },
    audience: "关注探索过程的玩家", tone: "有悬念、紧凑、可信", cta: "关注后继续看完整探索",
  });
  confirmCreativeBrief(brief.id);
  return { job, portrait, brief };
}

describe("campaign planner", () => {
  test("asks the configured strategist for a brief-driven Chinese operating script", async () => {
    const { job, portrait, brief } = arrange(1);
    createEvidenceRecord({
      jobId: job.id,
      assetId: "video_asset_1",
      kind: "user",
      sourceTitle: "官方背景",
      text: "该游戏强调战术判断与团队配合。",
      capturedAt: "2026-07-27T00:00:00.000Z",
      factKind: "context",
    });
    llmMocks.resolveConnection.mockReturnValue({ provider: "openai", model: "strategy-model", apiKey: "test-key" });
    llmMocks.requestStructuredJson.mockImplementation(async (payload) => ({
      ok: true,
      model: "strategy-model",
      data: {
        outputs: [{
          angle: "残局决策", hypothesis: "帮助目标受众理解决策价值", targetPlatform: "douyin",
          candidateIds: payload.candidates.map((candidate: { id: string }) => candidate.id),
          hook: "残局真正拉开差距的不是手速", storyline: ["抛出悬念", "推进价值", "结果证明"],
          narration: payload.candidates.map((candidate: { id: string }, index: number) => ({
            candidateId: candidate.id,
            text: index === 0 ? "残局真正拉开差距的，是这一秒的判断。" : "看懂选择与结果，下一局才能稳定复现。",
          })),
          caption: "关键判断比盲目操作更值得复盘", cta: brief.cta,
        }],
      },
    }));

    await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id });

    const [, options] = llmMocks.requestStructuredJson.mock.calls[0]!;
    expect(options.systemPrompt).toContain("涨粉引流");
    expect(options.systemPrompt).toContain(brief.audience);
    expect(options.systemPrompt).toContain("抖音、TikTok");
    expect(options.systemPrompt).toContain(brief.tone);
    expect(options.systemPrompt).toContain(brief.cta);
    expect(options.systemPrompt).toContain("只负责选择和排序候选片段");
    expect(options.systemPrompt).toContain("不写解说文案");
    expect(options.systemPrompt).toContain("开场、推进和收束");

    const narratorCall = llmMocks.requestStructuredJson.mock.calls.find(([, callOptions]) => (
      callOptions.usageSource === "llm.video_campaign_narration"
    ));
    expect(narratorCall?.[1].systemPrompt).toContain("整套解说是一条连续口播");
    expect(narratorCall?.[1].systemPrompt).toContain("别把它当、你就懂了、味道就出来了");
    expect(narratorCall?.[1].systemPrompt).toContain("每一段都必须以完整句子结束");
    expect(narratorCall?.[0]).toMatchObject({
      videoPortrait: { summary: portrait.summary },
      creativeBrief: {
        objective: "涨粉引流",
        audience: brief.audience,
      },
      referenceMaterials: [
        expect.objectContaining({
          sourceTitle: "官方背景",
          contextOnly: true,
          text: "该游戏强调战术判断与团队配合。",
        }),
      ],
    });
    expect(narratorCall?.[0].orderedClips).toEqual(expect.arrayContaining([
      expect.objectContaining({
        portraitUnits: expect.arrayContaining([
          expect.objectContaining({ summary: "突然遭遇强敌" }),
        ]),
      }),
    ]));
  });

  test("builds brief-aware fallback narration without repeating candidate titles or reasons", async () => {
    const { job, portrait, brief } = arrange(2);
    const campaign = await planCampaign(
      { jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id },
      { strategize: async () => null },
    );

    for (const output of campaign.outputs) {
      const script = output.narration!.map((item) => item.text).join("");
      expect(script).toContain(brief.cta);
      expect(script).toContain("Valorant");
      expect(script).not.toMatch(/关键价值|完成承接|自然承接|价值推进|支撑表达|眼前变化/);
      for (const clip of output.timeline) {
        expect(script).not.toContain(clip.title);
        expect(script).not.toContain(clip.reason);
        expect(clip.endMs - clip.startMs).toBeGreaterThan(0);
        expect(clip.evidenceIds.length).toBeGreaterThan(0);
        expect(clip.sourceAssetId).toBe("video_asset_1");
      }
      expect(output.narration!.map((item) => item.candidateId)).toEqual(
        output.timeline.map((clip) => clip.candidateId),
      );
    }
    expect(campaign.outputs[0]!.narration).not.toEqual(campaign.outputs[1]!.narration);
  });

  test("creates multiple materially different outputs with full provenance", async () => {
    const { job, portrait, brief } = arrange(2);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, { strategize: async () => null });

    expect(campaign.status).toBe("ready");
    expect(campaign.outputs).toHaveLength(2);
    expect(campaign.outputs[0]?.angle).not.toBe(campaign.outputs[1]?.angle);
    expect(campaign.outputs[0]?.hook).not.toBe(campaign.outputs[1]?.hook);
    expect(campaign.outputs[0]?.timeline[0]?.candidateId).not.toBe(campaign.outputs[1]?.timeline[0]?.candidateId);
    for (const output of campaign.outputs) {
      expect(output.voice).toEqual({ language: "zh-CN", voice: "coral", speed: 1.08 });
      expect(output.timeline.length).toBeGreaterThan(0);
      expect(output.narration).toHaveLength(output.timeline.length);
      expect(output.narration!.every((item) => output.timeline.some((clip) => clip.candidateId === item.candidateId))).toBe(true);
      expect(output.narration!.every((item) => /[\u4e00-\u9fff]/.test(item.text))).toBe(true);
      expect(output.timeline[0]).toMatchObject({
        sourceAssetId: "video_asset_1",
        videoPortraitId: portrait.id,
      });
      expect(output.timeline[0]!.portraitTimelineUnitIds.length).toBeGreaterThan(0);
      expect(output.timeline[0]!.evidenceIds.length).toBeGreaterThan(0);
    }
    expect(campaign.degradedReasons).toContain("llm_unavailable_deterministic_campaign");
    expect(getCampaignPlan(campaign.id)?.outputs).toHaveLength(2);
    expect(listCampaignPlans({ jobId: job.id })[0]?.id).toBe(campaign.id);
  });

  test("accepts a valid structured strategy but derives timeline provenance server-side", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, {
      strategize: async ({ candidates }) => ({
        provider: "test", model: "strategy-model",
        outputs: [{
          angle: "残局决策拆解", hypothesis: "决策解释能提高收藏率", targetPlatform: "douyin",
          candidateIds: [candidates[1]!.id, candidates[2]!.id], hook: "这一步决定了残局结果",
          storyline: ["关键决策", "操作证明", "结果"], caption: "残局不是只看枪法", cta: brief.cta,
          narration: [
            { candidateId: candidates[1]!.id, text: "先看这个关键决策。" },
            { candidateId: candidates[2]!.id, text: `随后用操作完成结果证明。${brief.cta}。` },
          ],
        }],
      }),
    });

    expect(campaign.generation).toEqual({ mode: "llm", provider: "test", model: "strategy-model" });
    expect(campaign.outputs[0]).toMatchObject({ angle: "残局决策拆解", caption: "残局不是只看枪法" });
    expect(campaign.outputs[0]!.narration).toEqual([
      { candidateId: campaign.outputs[0]!.timeline[0]!.candidateId, text: "先看这个关键决策。" },
      { candidateId: campaign.outputs[0]!.timeline[1]!.candidateId, text: `随后用操作完成结果证明。${brief.cta}。` },
    ]);
    expect(campaign.outputs[0]!.timeline[0]!.sourceAssetId).toBe("video_asset_1");
  });

  test("rejects LLM narration whose candidate order differs from candidateIds", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, {
      strategize: async ({ candidates }) => ({
        provider: "test", model: "strategy-model",
        outputs: [{
          angle: "残局决策拆解", hypothesis: "决策解释能提高收藏率", targetPlatform: "douyin",
          candidateIds: [candidates[1]!.id, candidates[2]!.id], hook: "这一步决定残局走向",
          storyline: ["关键决策", "操作推进"], caption: "残局关键在判断", cta: brief.cta,
          narration: [
            { candidateId: candidates[2]!.id, text: "先抛出关键判断。" },
            { candidateId: candidates[1]!.id, text: "再承接操作价值。" },
          ],
        }],
      }),
    });

    expect(campaign.generation.mode).toBe("llm");
    expect(campaign.degradedReasons).toContain("llm_narration_unavailable");
    expect(campaign.outputs[0]!.timeline.map((clip) => clip.candidateId)).toEqual([
      expect.stringContaining("_2"),
      expect.stringContaining("_3"),
    ]);
  });

  test("rejects result claims when selected candidates have no proof or payoff evidence", async () => {
    const { job, portrait, brief } = arrangeWithoutResultEvidence();
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, {
      strategize: async ({ candidates }) => ({
        provider: "test", model: "strategy-model",
        outputs: [{
          angle: "探索过程", hypothesis: "环境推进能建立观看期待", targetPlatform: "douyin",
          candidateIds: [candidates[0]!.id, candidates[1]!.id], hook: "先看探索如何推进",
          storyline: ["建立期待", "推进过程"], caption: "探索路线逐步展开", cta: brief.cta,
          narration: [
            { candidateId: candidates[0]!.id, text: "这一段已经证明关键任务顺利完成。" },
            { candidateId: candidates[1]!.id, text: "最终结果验证了这条路线的价值。" },
          ],
        }],
      }),
    });

    expect(campaign.generation.mode).toBe("llm");
    expect(campaign.degradedReasons).toContain("llm_narration_unavailable");
    expect(campaign.outputs[0]!.narration!.map((item) => item.text).join("")).not.toMatch(/证明|验证|结果/);
  });

  test("rejects narration that directly repeats candidate copy", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, {
      strategize: async ({ candidates }) => ({
        provider: "test", model: "strategy-model",
        outputs: [{
          angle: "残局决策", hypothesis: "解释过程能提高关注", targetPlatform: "douyin",
          candidateIds: [candidates[0]!.id], hook: "残局从这里改变",
          storyline: ["建立悬念"], caption: "关键判断值得复盘", cta: brief.cta,
          narration: [{ candidateId: candidates[0]!.id, text: candidates[0]!.title }],
        }],
      }),
    });

    expect(campaign.generation.mode).toBe("deterministic");
    expect(campaign.degradedReasons).toContain("llm_strategy_validation_failed");
    expect(campaign.outputs[0]!.cta).toBe(brief.cta);
  });

  test("rejects a strategy that abandons the confirmed CTA", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, {
      strategize: async ({ candidates }) => ({
        provider: "test", model: "strategy-model",
        outputs: [{
          angle: "残局决策", hypothesis: "解释过程能提高关注", targetPlatform: "douyin",
          candidateIds: [candidates[0]!.id], hook: "残局从这里改变",
          storyline: ["建立悬念"], caption: "关键判断值得复盘", cta: "点击购买",
          narration: [{ candidateId: candidates[0]!.id, text: "真正值得关注的是残局中的判断方式。" }],
        }],
      }),
    });

    expect(campaign.generation.mode).toBe("deterministic");
    expect(campaign.degradedReasons).toContain("llm_strategy_validation_failed");
    expect(campaign.outputs[0]!.cta).toBe(brief.cta);
  });

  test("does not imply proof or verified results when fallback candidates have no result role", async () => {
    const { job, portrait, brief } = arrangeWithoutResultEvidence();
    const campaign = await planCampaign(
      { jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id },
      { strategize: async () => null },
    );
    const output = campaign.outputs[0]!;
    const script = output.narration!.map((item) => item.text).join("");

    expect(output.timeline.every((clip) => clip.role !== "proof" && clip.role !== "payoff")).toBe(true);
    expect(output.narration!.map((item) => item.candidateId)).toEqual(
      output.timeline.map((clip) => clip.candidateId),
    );
    expect(output.narration!.at(-1)!.text).toContain(brief.cta);
    expect(script).not.toMatch(/证明|回应|结果已验证|得到验证|可验证的结果|关键价值|完成承接|自然承接/);
  });

  test("rejects unknown candidate IDs from the LLM and falls back deterministically", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, {
      strategize: async () => ({
        outputs: [{ angle: "伪造", hypothesis: "伪造", targetPlatform: "douyin", candidateIds: ["candidate_outside_job"], hook: "伪造", storyline: [], caption: "伪造", cta: brief.cta }],
      }),
    });

    expect(campaign.generation.mode).toBe("deterministic");
    expect(campaign.degradedReasons).toContain("llm_strategy_validation_failed");
    expect(campaign.outputs[0]!.timeline.every((clip) => clip.sourceAssetId === "video_asset_1")).toBe(true);
  });

  test("supports three outputs while respecting the minimum duration", async () => {
    const { job, portrait, brief } = arrange(3);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, { strategize: async () => null });

    expect(campaign.outputs).toHaveLength(3);
    expect(new Set(campaign.outputs.map((output) => output.hook)).size).toBe(3);
    expect(campaign.outputs.every((output) => output.durationTargetMs >= 8_000 && output.durationTargetMs <= 30_000)).toBe(true);
  });

  test("marks campaign and candidates stale when the source portrait becomes stale", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, { strategize: async () => null });
    const { markVideoPortraitStale } = await import("../../src/video/portrait/store");
    markVideoPortraitStale(portrait.id, "evidence_changed");

    expect(refreshCampaignPlanStaleness(campaign.id)).toMatchObject({ status: "stale", staleReason: "portrait_stale" });
    const { listCampaignCandidates } = await import("../../src/video/candidates/store");
    expect(listCampaignCandidates({ creativeBriefId: brief.id }).every((candidate) => candidate.status === "stale")).toBe(true);
  });
});
