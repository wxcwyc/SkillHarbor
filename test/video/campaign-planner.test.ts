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
import { __resetOutputPlanStoreForTests, listOutputPlans } from "../../src/video/output-plan/store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, createVideoPortrait, getVideoPortrait } from "../../src/video/portrait/store";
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
  __resetOutputPlanStoreForTests();
  __resetEvidenceStoreForTests();
});

function arrange(
  outputCount: 1 | 2 | 3 = 2,
  outputLanguage: "zh-CN" | "en-US" = "zh-CN",
  contentType: CreateVideoPortraitInput["contentIdentity"]["contentType"] = "game",
  objective: "growth" | "education" = "growth",
) {
  const job = createVideoOpsJob({ sourceAssetIds: ["video_asset_1"] });
  const input = portraitInput(job.id);
  input.contentIdentity.contentType = contentType;
  const portrait = createVideoPortrait(input);
  confirmVideoPortrait(portrait.id);
  const brief = createCreativeBrief({
    jobId: job.id, videoPortraitId: portrait.id, objective, targetPlatforms: ["douyin", "tiktok"],
    outputLanguage,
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
  test("blocks online campaign planning until the current slice revision is materialized", async () => {
    const { job, portrait, brief } = arrange(1);

    await expect(planCampaign(
      { jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id },
      { resolveAssetInputType: () => "url" },
    )).rejects.toThrow("segment_not_ready");
  });

  test("generates publication packaging from the completed output narration", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign(
      { jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id },
      {
        strategize: async () => null,
        publish: async (input) => ({
          model: "publication-test",
          value: {
            platform: input.platform,
            operationGoal: input.operationGoal,
            primaryTitle: "一场残局反杀如何完成判断",
            alternativeTitles: ["残局阶段最值得关注的决策过程", "从遭遇强敌到完成反杀的关键判断"],
            coverText: "残局判断",
            description: "围绕残局中的判断与操作，说明这段内容为什么值得竞技玩家关注。",
            tags: ["Valorant", "残局判断", "竞技游戏"],
            pinnedComment: "你在残局里会先处理哪个威胁？",
            missingInformation: [],
          },
        }),
      },
    );

    const [outputPlan] = listOutputPlans({ campaignId: campaign.id });
    expect(outputPlan?.delivery).toMatchObject({
      title: "一场残局反杀如何完成判断",
      coverText: "残局判断",
      pinnedComment: "你在残局里会先处理哪个威胁？",
      generation: { status: "succeeded", model: "publication-test" },
    });
  });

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
    llmMocks.requestStructuredJson.mockImplementation(async (payload, options) => {
      if (options.usageSource === "llm.video_campaign_narration") {
        return {
          ok: true,
          model: "strategy-model",
          rawContent: "{\"narration\":\"raw\"}",
          data: { responseType: "missing_narration" },
        };
      }
      return {
        ok: true,
        model: "strategy-model",
        rawContent: "{\"outputs\":\"raw\"}",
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
      };
    });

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
    const narratorCalls = llmMocks.requestStructuredJson.mock.calls.filter(([, callOptions]) => (
      callOptions.usageSource === "llm.video_campaign_narration"
    ));
    const chineseNarratorCalls = narratorCalls.filter(([payload]) => payload.creativeBrief.outputLanguage === "简体中文");
    expect(chineseNarratorCalls[0]?.[0]).not.toHaveProperty("previousRawResponse");
    expect(chineseNarratorCalls[0]?.[0]).not.toHaveProperty("previousParsedResponse");
    expect(chineseNarratorCalls[0]?.[1].systemPrompt).not.toContain("previousRawResponse");
    expect(chineseNarratorCalls[0]?.[1].systemPrompt).not.toContain("previousParsedResponse");
    expect(chineseNarratorCalls[1]?.[0]).toMatchObject({
      previousRawResponse: "{\"narration\":\"raw\"}",
      previousParsedResponse: expect.any(Object),
    });
    expect(chineseNarratorCalls[1]?.[1].systemPrompt).toContain("previousRawResponse");
    expect(chineseNarratorCalls[1]?.[1].systemPrompt).toContain("previousParsedResponse");
    expect(narratorCall?.[1].systemPrompt).toContain("把这些片段当作一条已经剪好的完整视频");
    expect(narratorCall?.[1].systemPrompt).toContain("像一个真正了解该内容品类的朋友");
    expect(narratorCall?.[1].systemPrompt).toContain("先判断内容实体、具体品类和核心体验");
    expect(narratorCall?.[1].systemPrompt).toContain("优先介绍可信资料已经确认的游戏类型、核心玩法循环");
    expect(narratorCall?.[1].systemPrompt).toContain("clipSelectionAngle 只是选片角度，不是口播主题");
    expect(narratorCall?.[1].systemPrompt).toContain("orderedClips 只用于确认成片顺序和配音时长");
    expect(narratorCall?.[1].systemPrompt).toContain("输出 JSON {contentAngle, audienceValue, fullNarration}");
    expect(narratorCall?.[1].systemPrompt).not.toContain("由画面支撑的具体看点");
    expect(narratorCall?.[1].systemPrompt).not.toContain("主体自然介绍画面中真实出现的内容");
    expect(narratorCall?.[1].systemPrompt).not.toContain("必须说明具体画面依据");
    expect(narratorCall?.[1].systemPrompt).not.toContain("videoPortrait 和片段可见证据优先");
    expect(narratorCall?.[1].systemPrompt).not.toContain("每段字数");
    expect(narratorCall?.[1].systemPrompt).not.toContain("{narration:");
    expect(narratorCall?.[1].systemPrompt).toContain("当前发布渠道是抖音");
    expect(narratorCall?.[1].systemPrompt).not.toContain("中文短视频主编");
    expect(narratorCall?.[1].systemPrompt).toContain("提高目标受众的完播率和关注转化");
    expect(narratorCall?.[1].systemPrompt).toContain("前段快速给出具体看点");
    expect(narratorCall?.[1].systemPrompt).toContain("别把它当、你就懂了、味道就出来了");
    expect(narratorCall?.[0]).toMatchObject({
      totalVoiceover: {
        durationMs: expect.any(Number),
        minimumVoiceoverChars: expect.any(Number),
        maximumVoiceoverChars: expect.any(Number),
        preferredMinimumVoiceoverChars: expect.any(Number),
        preferredMaximumVoiceoverChars: expect.any(Number),
        preferredMinimumVoiceoverWords: expect.any(Number),
        preferredMaximumVoiceoverWords: expect.any(Number),
      },
    });
    expect(narratorCall?.[1].systemPrompt).toContain("优先写到 totalVoiceover.preferredMinimum");
    expect(narratorCall?.[0]).toMatchObject({
      entityContext: {
        identity: portrait.contentIdentity,
        contentProfile: {
          id: "content.game.default",
          name: "游戏内容",
          baseProfileIds: expect.arrayContaining(["genre.rpg.default"]),
        },
        trustedKnowledge: [
          expect.objectContaining({
            sourceTitle: "官方背景",
            text: "该游戏强调战术判断与团队配合。",
          }),
        ],
      },
      videoPortrait: {
        summary: portrait.summary,
        structure: portrait.structure,
        selection: portrait.selection,
        guidance: portrait.guidance,
        valueMap: portrait.valueMap,
        clipOpportunities: portrait.clipOpportunities,
        integrityConstraints: portrait.integrityConstraints,
        missingContext: portrait.missingContext,
        riskBoundaries: portrait.riskBoundaries,
        quality: portrait.quality,
        timelineUnits: expect.arrayContaining([
          expect.objectContaining({ id: "unit_hook", summary: "突然遭遇强敌" }),
        ]),
      },
      creativeBrief: {
        channel: "抖音",
        outputLanguage: "简体中文",
        operationGoal: "提高目标受众的完播率和关注转化",
        operationStrategy: expect.stringContaining("前段快速给出具体看点"),
        audience: brief.audience,
        tone: brief.tone,
        cta: brief.cta,
        clipSelectionAngle: "残局决策",
      },
    });
    expect(narratorCall?.[0].videoPortrait).toEqual(getVideoPortrait(portrait.id));
    expect(narratorCall?.[0].orderedClips).toEqual(expect.arrayContaining([
      expect.objectContaining({
        minimumVoiceoverChars: expect.any(Number),
        maximumVoiceoverChars: expect.any(Number),
      }),
    ]));
    expect(narratorCall?.[0].orderedClips[0]).not.toHaveProperty("event");
    expect(narratorCall?.[0].orderedClips[0]).not.toHaveProperty("editorialUse");
    expect(narratorCall?.[0].orderedClips[0]).not.toHaveProperty("portraitUnits");
    expect(narratorCall?.[0].orderedClips[0]).not.toHaveProperty("evidenceIds");
    expect(narratorCall?.[0].orderedClips[0]).not.toHaveProperty("riskFlags");
  });

  test("builds brief-aware fallback narration without repeating candidate titles or reasons", async () => {
    const { job, portrait, brief } = arrange(2);
    const campaign = await planCampaign(
      { jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id },
      { strategize: async () => null },
    );

    for (const output of campaign.outputs) {
      const script = output.narration!.map((item) => item.text).join("");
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
        [output.timeline[0]!.candidateId],
      );
    }
    expect(campaign.outputs[0]!.narration).not.toEqual(campaign.outputs[1]!.narration);
  });

  test("keeps clip plans but marks the campaign for review when configured narration repeatedly fails", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign(
      { jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id },
      {
        strategize: async () => null,
        narrate: async () => null,
      },
    );

    expect(campaign).toMatchObject({
      status: "needs_review",
      needsReviewReason: "narration_generation_failed",
      degradedReasons: expect.arrayContaining(["llm_narration_validation_failed"]),
    });
    expect(campaign.outputs[0]).toMatchObject({
      timeline: expect.any(Array),
      narration: [],
      narrationGeneration: {
        status: "failed",
        mode: "llm",
      },
    });
  });

  test("keeps the campaign ready when only a secondary narration language fails", async () => {
    const { job, portrait, brief } = arrange(1, "zh-CN");
    const campaign = await planCampaign(
      { jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id },
      {
        strategize: async () => null,
        narrate: async (input) => (
          input.outputLanguage === "zh-CN"
            ? {
                fullNarration: "《Valorant》的残局不只看枪法，真正拉开差距的是每一步选择。先稳住局面，再利用节奏调整争取主动，最后把前面的判断转成能复盘的思路。关注后继续学习残局思路",
              }
            : null
        ),
      },
    );

    expect(campaign.outputs[0]?.narrationGeneration?.validationErrors).toEqual([]);
    expect(campaign.outputs[0]?.narrationGeneration).toMatchObject({ status: "succeeded" });
    expect(campaign.outputs[0]?.narrationVariants?.["en-US"]?.narrationGeneration.status).toBe("failed");
    expect(campaign.status).toBe("ready");
    expect(campaign.needsReviewReason).toBeUndefined();
    expect(campaign.degradedReasons).toContain("llm_narration_validation_failed");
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
      expect(output.voice).toEqual({ language: "zh-CN", voice: "coral", speed: 1.05 });
      expect(output).toMatchObject({
        voiceoverMode: "commentary",
        originalVolume: 0.85,
        voiceoverVolume: 0.9,
        voiceoverStrategy: {
          source: "system",
          version: "voiceover-policy-v1",
          contentType: "game",
          objective: "growth",
        },
      });
      expect(output.timeline.length).toBeGreaterThan(0);
      expect(output.narration).toHaveLength(1);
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

  test("keeps trusted knowledge audio original without generating narration", async () => {
    const { job, portrait, brief } = arrange(1, "zh-CN", "knowledge", "education");
    const narrate = vi.fn();

    const campaign = await planCampaign(
      { jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id },
      { strategize: async () => null, narrate },
    );

    expect(campaign.status).toBe("ready");
    expect(campaign.outputs[0]).toMatchObject({
      voiceoverMode: "original",
      narration: [],
      fullNarration: "",
      originalVolume: 1,
      voiceoverVolume: 0,
    });
    expect(narrate).not.toHaveBeenCalled();
    expect(listOutputPlans({ campaignId: campaign.id })[0]?.timeline.narration).toEqual([]);
  });

  test("uses the operating brief language for narration and the default voice", async () => {
    const { job, portrait, brief } = arrange(1, "en-US");
    const campaign = await planCampaign(
      { jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id },
      { strategize: async () => null },
    );

    expect(campaign.outputs[0]?.voice).toEqual({ language: "en-US", voice: "coral", speed: 1.05 });
    expect(campaign.outputs[0]?.fullNarration).toMatch(/[A-Za-z]{8}/);
    expect(campaign.outputs[0]?.fullNarration).not.toMatch(/[\u3400-\u9fff]/);
  });

  test("creates independent Chinese and English narration variants from the same confirmed plan", async () => {
    const { job, portrait, brief } = arrange(1, "zh-CN");
    const campaign = await planCampaign(
      { jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id },
      { strategize: async () => null },
    );

    const variants = (campaign.outputs[0] as typeof campaign.outputs[0] & {
      narrationVariants?: Record<string, { fullNarration: string }>;
    })?.narrationVariants;
    expect(variants?.["zh-CN"]?.fullNarration).toMatch(/[\u3400-\u9fff]/);
    expect(variants?.["en-US"]?.fullNarration).toMatch(/[A-Za-z]{8}/);
    expect(campaign.outputs[0]?.fullNarration).toBe(variants?.["zh-CN"]?.fullNarration);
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
            { candidateId: candidates[1]!.id, text: "先看残局里的这次判断，如何改变后续操作空间。" },
            { candidateId: candidates[2]!.id, text: `随后的操作把判断落实为可复盘的过程。${brief.cta}。` },
          ],
        }],
      }),
    });

    expect(campaign.generation).toEqual({ mode: "llm", provider: "test", model: "strategy-model" });
    expect(campaign.outputs[0]).toMatchObject({ angle: "残局决策拆解", caption: "残局不是只看枪法" });
    expect(campaign.outputs[0]!.narration).toEqual([
      { candidateId: campaign.outputs[0]!.timeline[0]!.candidateId, text: "先看残局里的这次判断，如何改变后续操作空间。" },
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

  test("keeps the confirmed CTA when the strategy model rewrites it", async () => {
    const { job, portrait, brief } = arrange(1);
    const campaign = await planCampaign({ jobId: job.id, videoPortraitId: portrait.id, creativeBriefId: brief.id }, {
      strategize: async ({ candidates }) => ({
        provider: "test", model: "strategy-model",
        outputs: [{
          angle: "残局决策", hypothesis: "解释过程能提高关注", targetPlatform: "douyin",
          candidateIds: [candidates[0]!.id, candidates[1]!.id], hook: "残局从这里改变",
          storyline: ["建立悬念"], caption: "关键判断值得复盘", cta: "点击购买",
        }],
      }),
    });

    expect(campaign.generation.mode).toBe("llm");
    expect(campaign.degradedReasons).not.toContain("llm_strategy_validation_failed");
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
      [output.timeline[0]!.candidateId],
    );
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
