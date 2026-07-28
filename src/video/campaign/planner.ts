import { requestProviderStructuredJson } from "../../llm/provider";
import { creativeFocusLabel, objectiveLabel, platformLabel } from "../brief/presentation";
import { refreshCreativeBriefStaleness } from "../brief/service";
import type { CreativeBrief } from "../brief/types";
import { generateCampaignCandidates } from "../candidates/service";
import type { CampaignCandidate } from "../candidates/types";
import { resolveContentProfile } from "../content-profiles";
import { listEvidenceRecords } from "../evidence/store";
import { getVideoOpsJob } from "../job-store";
import { getVideoPortrait } from "../portrait/store";
import type { VideoPortrait } from "../portrait/types";
import type { VideoSource } from "../types";
import { createCampaignPlan } from "./store";
import type { CampaignOutputPlan, CampaignTimelineClip, CreateCampaignPlanInput } from "./types";
import { createOutputPlansForCampaign } from "../output-plan/store";
import { resolveVideoOpsLlmConnection } from "../llm-connection";
import {
  campaignNarrationCta,
  generateCampaignNarration,
  validateCampaignNarration,
  type CampaignNarrationWriter,
} from "./narration";
import { campaignTextPreview, logCampaign } from "./log";

export type CampaignStrategyOutput = {
  angle: string;
  hypothesis: string;
  targetPlatform: VideoSource;
  candidateIds: string[];
  hook: string;
  storyline: string[];
  narration?: Array<{
    candidateId: string;
    text: string;
  }>;
  caption: string;
  cta: string;
};

type CampaignStrategyResult = {
  outputs: CampaignStrategyOutput[];
  provider?: string;
  model?: string;
};

type CampaignStrategyInput = {
  portrait: VideoPortrait;
  brief: CreativeBrief;
  candidates: CampaignCandidate[];
  platformRules: unknown;
};

type CampaignPlannerDependencies = {
  strategize?: (input: CampaignStrategyInput) => Promise<CampaignStrategyResult | null>;
  narrate?: CampaignNarrationWriter;
};

function configuredStrategist(): CampaignPlannerDependencies["strategize"] {
  const connection = resolveVideoOpsLlmConnection();
  if (!connection) return undefined;
  const model = connection.model;
  return async (input) => {
    logCampaign("info", "strategy.provider.started", {
      portraitId: input.portrait.id,
      briefId: input.brief.id,
      model,
      candidateCount: input.candidates.length,
      outputCount: input.brief.outputCount,
    });
    const result = await requestProviderStructuredJson<{ outputs?: CampaignStrategyOutput[] }>({
      portrait: {
        id: input.portrait.id,
        version: input.portrait.version,
        summary: input.portrait.summary,
        structure: input.portrait.structure,
        integrityConstraints: input.portrait.integrityConstraints,
        risks: input.portrait.risks,
      },
      brief: input.brief,
      candidates: input.candidates.map((candidate) => ({
        id: candidate.id,
        sourceAssetId: candidate.sourceAssetId,
        startMs: candidate.startMs,
        endMs: candidate.endMs,
        role: candidate.role,
        title: candidate.title,
        reason: candidate.reason,
        evidenceIds: candidate.evidenceIds,
        objectiveScore: candidate.objectiveScore,
        riskFlags: candidate.riskFlags,
      })),
      platformRules: input.platformRules,
    }, {
      connection,
      systemPrompt: [
        "你是视频运营策略规划器。只可使用输入中提供的 candidate id、平台和事实。",
        `本次 CreativeBrief：运营目标=${objectiveLabel(input.brief.objective)}；目标受众=${input.brief.audience}；目标平台=${input.brief.targetPlatforms.map(platformLabel).join("、")}；表达语气=${input.brief.tone}；CTA=${input.brief.cta}。`,
        "输出 JSON {outputs:[{angle,hypothesis,targetPlatform,candidateIds,hook,storyline,caption,cta}]}。",
        "这里只负责选择和排序候选片段，不写解说文案。候选顺序应形成开场、推进和收束。",
        "不得创造或修改候选 ID、时间、来源资产和证据。输出数量必须等于 Brief.outputCount。",
      ].join("\n"),
      usageSource: "llm.video_campaign",
    });
    if (!result.ok || !result.data?.outputs) {
      logCampaign("warn", "strategy.provider.failed", {
        portraitId: input.portrait.id,
        briefId: input.brief.id,
        model,
        connectionState: result.connectionState,
        error: result.error ?? "missing_outputs",
      });
      return null;
    }
    logCampaign("info", "strategy.provider.completed", {
      portraitId: input.portrait.id,
      briefId: input.brief.id,
      model: result.model ?? model,
      outputCount: result.data.outputs.length,
      outputs: result.data.outputs.map((output) => ({
        angle: campaignTextPreview(output.angle ?? ""),
        platform: output.targetPlatform,
        candidateCount: Array.isArray(output.candidateIds) ? output.candidateIds.length : 0,
      })),
    });
    return { outputs: result.data.outputs, provider: "openai", model: result.model ?? model };
  };
}

export function configuredCampaignNarrator(): CampaignNarrationWriter | undefined {
  const connection = resolveVideoOpsLlmConnection();
  if (!connection) return undefined;
  return async (input) => {
    const timelineUnits = new Map(input.portrait.timelineUnits.map((unit) => [unit.id, unit]));
    const referenceMaterials = listEvidenceRecords({ jobId: input.portrait.jobId })
      .filter((record) => record.isActive && record.adoptionState !== "rejected")
      .slice(0, 4)
      .map((record) => ({
        sourceTitle: record.sourceTitle,
        sourceUrl: record.sourceUrl,
        factKind: record.factKind,
        trustLevel: record.trustLevel,
        contextOnly: true,
        text: [...record.text.trim()].slice(0, 1_200).join(""),
      }));
    const result = await requestProviderStructuredJson<{ narration?: Array<{ candidateId: string; text: string }> }>({
      videoPortrait: {
        summary: input.portrait.summary,
        contentIdentity: input.portrait.contentIdentity,
        suitableUses: input.portrait.operationalAssessment?.suitableUses ?? [],
        unsuitableUses: input.portrait.operationalAssessment?.unsuitableUses ?? [],
        integrityConstraints: input.portrait.integrityConstraints,
        risks: input.portrait.risks,
      },
      referenceMaterials,
      creativeBrief: {
        objective: objectiveLabel(input.brief.objective),
        audience: input.brief.audience,
        targetPlatform: platformLabel(input.targetPlatform),
        tone: input.brief.tone,
        cta: campaignNarrationCta(input.portrait, input.brief),
        angle: input.angle,
        requiredExpressions: input.brief.requiredExpressions,
        forbiddenExpressions: input.brief.forbiddenExpressions,
      },
      orderedClips: input.candidates.map((candidate, index) => ({
        order: index + 1,
        candidateId: candidate.id,
        durationMs: candidate.endMs - candidate.startMs,
        maxChineseChars: input.clipBudgets[index]?.maxChineseChars,
        role: candidate.role,
        event: candidate.title,
        editorialUse: candidate.reason,
        portraitUnits: candidate.portraitTimelineUnitIds
          .map((unitId) => timelineUnits.get(unitId))
          .filter((unit) => Boolean(unit))
          .map((unit) => ({
            summary: unit!.summary,
            outcome: unit!.outcome,
            bestUse: unit!.bestUse,
            recommendedUses: unit!.recommendedUses ?? [],
            contentTags: unit!.contentTags ?? [],
            eventTags: unit!.eventTags ?? [],
            emotionTags: unit!.emotionTags ?? [],
            operationalTags: unit!.operationalTags ?? [],
            editHint: unit!.editHint,
            notGoodFor: unit!.notGoodFor ?? [],
          })),
        evidenceIds: candidate.evidenceIds,
        riskFlags: candidate.riskFlags,
      })),
      correctionReasons: input.correctionReasons,
    }, {
      connection,
      systemPrompt: [
        "你是熟悉游戏、产品和知识内容的中文短视频主编。根据已确定的片段顺序，写一套让真实观众愿意继续看的连续解说。",
        "先在内部确定一个具体、可由当前画面支撑的观点。整套解说是一条连续口播，不是给每个片段各写一句互不相关的点评。",
        "开场直接给出值得继续看的观察，中段用不同画面细节推进同一观点，结尾收住观点并自然带出指定 CTA；不要强行制造反差、悬念或高潮。",
        "输出 JSON {narration:[{candidateId,text}]}，顺序和数量必须与 orderedClips 完全一致。",
        "解说不是逐镜头描述，也不是运营报告。优先使用观众能直接看到的具体信息，例如地点、物体、空间变化、人物状态或动作结果，但不要为了塞入视觉锚点而重复画面说明。",
        "videoPortrait 是本次创作的主依据；portraitUnits 提供对应片段的用途、标签和剪辑建议，必须用于判断该段在整条叙事中的作用。",
        "referenceMaterials 是用户确认或外部来源的背景，只能用于确认作品名称、世界观或官方定位，不能用来声称画面中出现了未被视频证据验证的玩法或剧情。",
        "不要把 event 或 editorialUse 改写成流水账；不要连续重复 suitableUses、angle 或同一句抽象卖点。要让不了解内部策略的观众一听就懂。",
        "文案必须服务运营目标：开场先给观众一个值得继续看的判断，中段解释画面为什么值得看，结尾留下明确记忆点。不要使用“玩家控制角色……”式分析报告句型。",
        "把观众收益说具体：告诉观众这段画面能看懂什么、发现什么或感受到什么，再用画面中的地点、动作或结果支撑。不要把空间、构图和剪辑手法本身当成卖点。",
        "使用日常口语和短句。不要写影评、策划案或抽象审美分析，禁止“把入口立住、把空间收紧、把空间拉开、地方怎么被走明白、路线怎么被走明白、高低差把某物立住、形成方向感、完成空间叙事”等表达。",
        "不要使用“别把它当、你就懂了、味道就出来了、一点点被你走出来、记住这份”等短视频套话，也不要用“不是某物、它更像某物”去猜测画面对象的功能。",
        "尊重 orderedClips 的实际顺序；如果片段不是时间顺序，不得使用“接着、随后、最终”等词伪造连续过程。",
        "只使用视频画像、片段事件和可靠资料中能够支持的事实；禁止把未出现的战斗、任务、胜利、玩法或剧情写进文案。",
        "每段必须是自然、克制、可直接配音的中文口语，控制在 maxChineseChars 的 70% 至 85%，绝不超过上限。",
        "每一段都必须以完整句子结束。不得输出等待补全的转折、比较或判断，例如“它更像”“真正重要的是”“但问题在于”。系统不会截断或替你补写超限句子。",
        "禁止出现“关键价值、完成承接、自然承接、价值推进、支撑表达、运营目标、目标受众、逐渐清晰、留下落点”等模板化表达。",
        "最后一段必须包含 creativeBrief.cta。收到 correctionReasons 时逐项修正，不要解释。",
      ].join("\n"),
      usageSource: "llm.video_campaign_narration",
    });
    if (!result.ok || !Array.isArray(result.data?.narration)) {
      logCampaign("warn", "narration.provider.failed", {
        portraitId: input.portrait.id,
        briefId: input.brief.id,
        angle: input.angle,
        model: connection.model,
        connectionState: result.connectionState,
        error: result.error ?? "missing_narration",
        correctionReasons: input.correctionReasons,
      });
    } else {
      logCampaign("info", "narration.provider.completed", {
        portraitId: input.portrait.id,
        briefId: input.brief.id,
        angle: input.angle,
        model: result.model ?? connection.model,
        segmentCount: result.data.narration.length,
        segments: result.data.narration.map((item) => ({
          candidateId: typeof item?.candidateId === "string" ? item.candidateId : "",
          preview: typeof item?.text === "string" ? campaignTextPreview(item.text) : "",
        })),
      });
    }
    return result.ok && Array.isArray(result.data?.narration)
      ? result.data.narration.map((item) => ({
        candidateId: typeof item?.candidateId === "string" ? item.candidateId : "",
        text: typeof item?.text === "string" ? item.text.trim() : "",
      }))
      : null;
  };
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))];
}

function persistCampaign(input: CreateCampaignPlanInput) {
  const campaign = createCampaignPlan(input);
  createOutputPlansForCampaign(campaign);
  return campaign;
}

function duration(candidates: CampaignCandidate[]) {
  return candidates.reduce((sum, candidate) => sum + candidate.endMs - candidate.startMs, 0);
}

function toTimeline(candidate: CampaignCandidate): CampaignTimelineClip {
  return {
    candidateId: candidate.id,
    sourceAssetId: candidate.sourceAssetId,
    videoPortraitId: candidate.videoPortraitId,
    portraitTimelineUnitIds: [...candidate.portraitTimelineUnitIds],
    evidenceIds: [...candidate.evidenceIds],
    startMs: candidate.startMs,
    endMs: candidate.endMs,
    role: candidate.role,
    title: candidate.title,
    reason: candidate.reason,
    riskFlags: [...candidate.riskFlags],
  };
}

function riskNotes(candidates: CampaignCandidate[], brief: CreativeBrief) {
  return unique([...brief.forbiddenExpressions, ...candidates.flatMap((candidate) => candidate.riskFlags)]);
}

function recommendedVoice(brief: CreativeBrief) {
  if (brief.objective === "growth" || brief.objective === "entertainment") {
    return { language: "zh-CN" as const, voice: "coral", speed: 1.08 };
  }
  if (brief.objective === "conversion" || brief.objective === "seeding") {
    return { language: "zh-CN" as const, voice: "nova", speed: 1 };
  }
  if (brief.objective === "education") {
    return { language: "zh-CN" as const, voice: "sage", speed: 0.95 };
  }
  return { language: "zh-CN" as const, voice: "alloy", speed: 0.95 };
}

function deterministicOutputs(candidates: CampaignCandidate[], brief: CreativeBrief): CampaignOutputPlan[] {
  const sorted = [...candidates].sort((left, right) => (right.objectiveScore - right.riskScore * 0.25) - (left.objectiveScore - left.riskScore * 0.25));
  if (sorted.length === 0) return [];
  const perOutput = brief.outputCount === 1 ? sorted.length : Math.max(1, Math.ceil(sorted.length / brief.outputCount));
  const used = new Map<string, number>();
  return Array.from({ length: brief.outputCount }, (_, index) => {
    const rotated = [...sorted.slice(index), ...sorted.slice(0, index)];
    const selected: CampaignCandidate[] = [];
    for (const candidate of rotated) {
      if (selected.length >= perOutput && duration(selected) >= brief.durationRangeMs.min) break;
      if (duration([...selected, candidate]) > brief.durationRangeMs.max && selected.length > 0) continue;
      selected.push(candidate);
    }
    const angleKey = brief.focusPoints[index % Math.max(brief.focusPoints.length, 1)] ?? selected[0]!.role;
    const angleBase = creativeFocusLabel(angleKey);
    const angle = `${angleBase}视角`;
    const reused = selected.filter((candidate) => (used.get(candidate.id) ?? 0) > 0);
    for (const candidate of selected) used.set(candidate.id, (used.get(candidate.id) ?? 0) + 1);
    const platform = brief.targetPlatforms[index % brief.targetPlatforms.length]!;
    return {
      id: `campaign_output_${index + 1}`,
      angle,
      hypothesis: `${angle}更容易让${brief.audience}完成${objectiveLabel(brief.objective)}目标`,
      targetPlatform: platform,
      durationTargetMs: duration(selected),
      timeline: selected.map(toTimeline),
      hook: `${selected[0]!.title}：从${angleBase}切入`,
      storyline: selected.map((candidate) => candidate.role),
      narration: [],
      voice: recommendedVoice(brief),
      caption: `${angleBase}决定了这段内容的价值`,
      cta: brief.cta,
      riskNotes: riskNotes(selected, brief),
      diversityNotes: reused.length > 0 ? [`复用 ${reused.map((candidate) => candidate.title).join("、")}，因为其为同源高价值核心片段`] : [],
    };
  });
}

function validateStrategy(
  strategy: CampaignStrategyResult,
  candidates: CampaignCandidate[],
  brief: CreativeBrief,
) {
  const reject = (reason: string) => ({ outputs: null, reasons: [reason] });
  if (!Array.isArray(strategy.outputs) || strategy.outputs.length !== brief.outputCount) {
    return reject(`输出数量不符：期望 ${brief.outputCount}，实际 ${Array.isArray(strategy.outputs) ? strategy.outputs.length : 0}`);
  }
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const outputs: CampaignOutputPlan[] = [];
  const selectedSets: Set<string>[] = [];
  for (const [index, output] of strategy.outputs.entries()) {
    if (!output || !output.angle?.trim() || !output.hypothesis?.trim() || !output.hook?.trim() || !output.caption?.trim() || !output.cta?.trim()) {
      return reject(`第 ${index + 1} 个方案缺少必填策略字段`);
    }
    if (output.cta.trim() !== brief.cta.trim()) return reject(`第 ${index + 1} 个方案修改了已确认 CTA`);
    if (!brief.targetPlatforms.includes(output.targetPlatform)) return reject(`第 ${index + 1} 个方案使用了未确认的平台`);
    if (!Array.isArray(output.candidateIds) || output.candidateIds.length === 0) return reject(`第 ${index + 1} 个方案没有候选片段`);
    const ids = unique(output.candidateIds);
    if (ids.length !== output.candidateIds.length) return reject(`第 ${index + 1} 个方案包含重复候选片段`);
    if (ids.some((id) => !byId.has(id))) return reject(`第 ${index + 1} 个方案引用了未知候选片段`);
    const selected = ids.map((id) => byId.get(id)!);
    const narration = Array.isArray(output.narration)
      ? output.narration.map((item) => ({
        candidateId: typeof item?.candidateId === "string" ? item.candidateId : "",
        text: typeof item?.text === "string" ? item.text.trim() : "",
      }))
      : [];
    const selectedDuration = duration(selected);
    if (selectedDuration < brief.durationRangeMs.min || selectedDuration > brief.durationRangeMs.max) {
      return reject(`第 ${index + 1} 个方案时长 ${selectedDuration}ms 超出 ${brief.durationRangeMs.min}-${brief.durationRangeMs.max}ms`);
    }
    const currentSet = new Set(ids);
    for (const previous of selectedSets) {
      const intersection = [...currentSet].filter((id) => previous.has(id)).length;
      const union = new Set([...currentSet, ...previous]).size;
      if (union > 0 && intersection / union > brief.maxCrossOutputOverlap && candidates.length > 1) {
        return reject(`第 ${index + 1} 个方案与已有方案重复度超过 ${brief.maxCrossOutputOverlap}`);
      }
    }
    selectedSets.push(currentSet);
    outputs.push({
      id: `campaign_output_${index + 1}`,
      angle: output.angle.trim(),
      hypothesis: output.hypothesis.trim(),
      targetPlatform: output.targetPlatform,
      durationTargetMs: selectedDuration,
      timeline: selected.map(toTimeline),
      hook: output.hook.trim(),
      storyline: Array.isArray(output.storyline) ? output.storyline.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim()) : [],
      narration,
      voice: recommendedVoice(brief),
      caption: output.caption.trim(),
      cta: output.cta.trim(),
      riskNotes: riskNotes(selected, brief),
      diversityNotes: [],
    });
  }
  return { outputs, reasons: [] };
}

async function attachNarration(
  outputs: CampaignOutputPlan[],
  candidates: CampaignCandidate[],
  portrait: VideoPortrait,
  brief: CreativeBrief,
  writer?: CampaignNarrationWriter,
) {
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const degradedReasons: string[] = [];
  const narrated = await Promise.all(outputs.map(async (output) => {
    const selected = output.timeline.map((clip) => byId.get(clip.candidateId)).filter((item): item is CampaignCandidate => Boolean(item));
    const supplied = output.narration ?? [];
    const suppliedValidation = validateCampaignNarration({ narration: supplied, candidates: selected, portrait, brief });
    if (suppliedValidation.ok) return output;
    const generated = await generateCampaignNarration({
      candidates: selected,
      portrait,
      brief,
      angle: output.angle,
      targetPlatform: output.targetPlatform,
    }, writer);
    if (generated.degradedReason) degradedReasons.push(generated.degradedReason);
    return { ...output, narration: generated.narration };
  }));
  return { outputs: narrated, degradedReasons: unique(degradedReasons) };
}

export async function planCampaign(
  input: { jobId: string; videoPortraitId: string; creativeBriefId: string },
  dependencies: CampaignPlannerDependencies = {},
) {
  const job = getVideoOpsJob(input.jobId);
  if (!job) throw new Error("VideoOps job not found");
  const portrait = getVideoPortrait(input.videoPortraitId);
  if (!portrait || portrait.status !== "confirmed" || portrait.jobId !== job.id) throw new Error("A confirmed portrait for this job is required");
  const brief = refreshCreativeBriefStaleness(input.creativeBriefId);
  if (!brief || brief.status !== "confirmed" || brief.videoPortraitId !== portrait.id || brief.videoPortraitVersion !== portrait.version) {
    throw new Error("A confirmed, current brief for this portrait is required");
  }
  const candidates = generateCampaignCandidates(input);
  logCampaign("info", "planning.started", {
    jobId: job.id,
    portraitId: portrait.id,
    portraitVersion: portrait.version,
    briefId: brief.id,
    briefVersion: brief.version,
    objective: brief.objective,
    targetPlatforms: brief.targetPlatforms,
    outputCount: brief.outputCount,
    candidateCount: candidates.length,
  });
  if (candidates.length === 0) {
    logCampaign("warn", "planning.stopped", {
      jobId: job.id,
      portraitId: portrait.id,
      briefId: brief.id,
      reason: "no_timed_candidates",
    });
    return persistCampaign({
      jobId: job.id, status: "needs_review", needsReviewReason: "no_timed_candidates",
      videoPortraitId: portrait.id, videoPortraitVersion: portrait.version,
      creativeBriefId: brief.id, creativeBriefVersion: brief.version,
      candidateIds: [], outputs: [], generation: { mode: "deterministic" }, degradedReasons: ["no_timed_candidates"],
    });
  }
  const profile = resolveContentProfile(portrait.contentIdentity.contentType);
  const strategist = dependencies.strategize ?? configuredStrategist();
  const strategy = strategist ? await strategist({ portrait, brief, candidates, platformRules: profile?.slicing.platformConstraints ?? {} }).catch(() => null) : null;
  const strategyValidation = strategy
    ? validateStrategy(strategy, candidates, brief)
    : { outputs: null, reasons: [strategist ? "模型未返回可解析策略" : "未配置策略模型"] };
  const strategicOutputs = strategyValidation.outputs;
  logCampaign(strategicOutputs ? "info" : "warn", "strategy.validation.completed", {
    jobId: job.id,
    portraitId: portrait.id,
    briefId: brief.id,
    accepted: Boolean(strategicOutputs),
    reasons: strategyValidation.reasons,
  });
  const selectedOutputs = strategicOutputs ?? deterministicOutputs(candidates, brief);
  const narrationResult = await attachNarration(
    selectedOutputs,
    candidates,
    portrait,
    brief,
    dependencies.narrate ?? configuredCampaignNarrator(),
  );
  const outputs = narrationResult.outputs;
  const degradedReasons = strategicOutputs
    ? []
    : [strategy ? "llm_strategy_validation_failed" : "llm_unavailable_deterministic_campaign"];
  degradedReasons.push(...narrationResult.degradedReasons);
  const inputPlan: CreateCampaignPlanInput = {
    jobId: job.id,
    status: outputs.length === brief.outputCount ? "ready" : "needs_review",
    needsReviewReason: outputs.length === brief.outputCount ? undefined : "strategy_validation_failed",
    videoPortraitId: portrait.id,
    videoPortraitVersion: portrait.version,
    creativeBriefId: brief.id,
    creativeBriefVersion: brief.version,
    candidateIds: candidates.map((candidate) => candidate.id),
    outputs,
    generation: strategicOutputs
      ? { mode: "llm", provider: strategy?.provider, model: strategy?.model }
      : { mode: "deterministic" },
    degradedReasons,
  };
  const campaign = persistCampaign(inputPlan);
  logCampaign(degradedReasons.length ? "warn" : "info", "planning.completed", {
    jobId: job.id,
    campaignId: campaign.id,
    generationMode: campaign.generation.mode,
    outputCount: campaign.outputs.length,
    degradedReasons,
  });
  return campaign;
}
