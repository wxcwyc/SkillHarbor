import { requestProviderStructuredJson } from "../../llm/provider";
import { getVideoAsset } from "../asset-store";
import { channelOperationStrategy, creativeFocusLabel, objectiveLabel, platformLabel } from "../brief/presentation";
import { refreshCreativeBriefStaleness } from "../brief/service";
import type { CreativeBrief } from "../brief/types";
import { generateCampaignCandidates } from "../candidates/service";
import type { CampaignCandidate } from "../candidates/types";
import { resolveContentProfile } from "../content-profiles";
import { listEvidenceRecords } from "../evidence/store";
import { getVideoOpsJob } from "../job-store";
import { findMaterializationJob } from "../materialization/store";
import { computeSliceSetRevision } from "../materialization/revision";
import { getVideoPortrait } from "../portrait/store";
import { generatePortraitSlices } from "../slices/service";
import { listPortraitSlices } from "../slices/store";
import type { VideoPortrait } from "../portrait/types";
import type { VideoSource } from "../types";
import { createCampaignPlan } from "./store";
import type {
  CampaignNarrationLanguage,
  CampaignNarrationVariant,
  CampaignOutputPlan,
  CampaignTimelineClip,
  CreateCampaignPlanInput,
} from "./types";
import { generateOutputPlanPublication, type PublicationWriter } from "../output-plan/publication";
import { createOutputPlansForCampaign, listOutputPlans } from "../output-plan/store";
import { resolveVideoOpsLlmConnection } from "../llm-connection";
import {
  CAMPAIGN_NARRATION_PROMPT_VERSION,
  campaignNarrationCta,
  campaignNarrationOperatingContext,
  generateCampaignNarration,
  validateCampaignNarration,
  type CampaignNarrationWriter,
} from "./narration";
import { campaignTextPreview, logCampaign } from "./log";
import { recommendVoiceoverPolicy } from "../voiceover/policy";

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
  cta?: string;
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
  publish?: PublicationWriter;
  resolveAssetInputType?: (assetId: string) => "url" | "upload" | undefined;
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
        `本次 CreativeBrief：运营目标=${objectiveLabel(input.brief.objective)}；目标受众=${input.brief.audience}；目标平台=${input.brief.targetPlatforms.map(platformLabel).join("、")}；渠道运营策略=${input.brief.operationStrategy?.trim() || channelOperationStrategy(input.brief.targetPlatforms[0] ?? "unknown", input.brief.objective)}；表达语气=${input.brief.tone}；CTA=${input.brief.cta}。`,
        "输出 JSON {outputs:[{angle,hypothesis,targetPlatform,candidateIds,hook,storyline,caption}]}。",
        "这里只负责选择和排序候选片段，不写解说文案。候选顺序应形成开场、推进和收束。",
        "不要生成或修改 CTA；服务端会使用 CreativeBrief 中已经确认的 CTA。",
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
    const operatingContext = campaignNarrationOperatingContext(
      input.portrait,
      input.brief,
      input.targetPlatform,
      input.outputLanguage,
    );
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
    const contentProfile = resolveContentProfile(input.portrait.contentIdentity.contentType);
    const totalDurationMs = input.clipBudgets.reduce((sum, item) => sum + item.durationMs, 0);
    const totalDurationSeconds = totalDurationMs / 1_000;
    const requestPayload = {
      promptVersion: CAMPAIGN_NARRATION_PROMPT_VERSION,
      entityContext: {
        identity: input.portrait.contentIdentity,
        contentProfile: contentProfile ? {
          id: contentProfile.id,
          name: contentProfile.name,
          baseProfileIds: contentProfile.baseProfileIds,
          operatingStructure: contentProfile.operatingStructure,
          valueDimensions: contentProfile.portrait.valueDimensions,
          recommendedRecognition: contentProfile.portrait.recommendedRecognition,
          disabledRecognition: contentProfile.portrait.disabledRecognition,
          riskRules: contentProfile.portrait.riskRules,
        } : null,
        trustedKnowledge: referenceMaterials,
      },
      videoPortrait: input.portrait,
      creativeBrief: {
        channel: operatingContext.channel,
        outputLanguage: operatingContext.outputLanguage,
        operationGoal: operatingContext.operationGoal,
        operationStrategy: operatingContext.operationStrategy,
        audience: operatingContext.audience,
        tone: operatingContext.tone,
        cta: operatingContext.cta,
        clipSelectionAngle: input.angle,
        requiredExpressions: input.brief.requiredExpressions,
        forbiddenExpressions: input.brief.forbiddenExpressions,
      },
      totalVoiceover: {
        durationMs: totalDurationMs,
        minimumVoiceoverChars: input.clipBudgets.reduce((sum, item) => sum + item.minimumVoiceoverChars, 0),
        maximumVoiceoverChars: input.clipBudgets.reduce((sum, item) => sum + item.maximumVoiceoverChars, 0),
        minimumVoiceoverWords: input.clipBudgets.reduce((sum, item) => sum + item.minimumVoiceoverWords, 0),
        maximumVoiceoverWords: input.clipBudgets.reduce((sum, item) => sum + item.maximumVoiceoverWords, 0),
        preferredMinimumVoiceoverChars: Math.max(1, Math.floor(totalDurationSeconds * 3.6)),
        preferredMaximumVoiceoverChars: Math.max(1, Math.floor(totalDurationSeconds * 4.4)),
        preferredMinimumVoiceoverWords: Math.max(1, Math.floor(totalDurationSeconds * 2.2)),
        preferredMaximumVoiceoverWords: Math.max(1, Math.floor(totalDurationSeconds * 2.75)),
      },
      orderedClips: input.candidates.map((candidate, index) => ({
        order: index + 1,
        candidateId: candidate.id,
        durationMs: candidate.endMs - candidate.startMs,
        minimumVoiceoverChars: input.clipBudgets[index]?.minimumVoiceoverChars,
        maximumVoiceoverChars: input.clipBudgets[index]?.maximumVoiceoverChars,
        minimumVoiceoverWords: input.clipBudgets[index]?.minimumVoiceoverWords,
        maximumVoiceoverWords: input.clipBudgets[index]?.maximumVoiceoverWords,
        maxChineseChars: input.clipBudgets[index]?.maxChineseChars,
      })),
      correctionReasons: input.correctionReasons,
      validationErrors: input.validationErrors,
      previousOutput: input.previousOutput,
      previousFullNarration: input.previousFullNarration,
      ...(input.previousRawResponse !== undefined
        ? { previousRawResponse: input.previousRawResponse }
        : {}),
      ...(input.previousParsedResponse !== undefined
        ? { previousParsedResponse: input.previousParsedResponse }
        : {}),
    };
    const systemPrompt = [
      `你是熟悉游戏、产品和知识内容的短视频解说运营主编，当前发布渠道是${operatingContext.channel}。`,
      "必须严格执行本次请求传入的运营目标和渠道运营策略，不得自行套用其他平台的表达方式。",
      "【本次运营配置】",
      `发布渠道：${operatingContext.channel}`,
      `输出语言：${operatingContext.outputLanguage}`,
      `运营目标：${operatingContext.operationGoal}`,
      `渠道运营策略：${operatingContext.operationStrategy}`,
      `目标受众：${operatingContext.audience}`,
      `内容语气：${operatingContext.tone}`,
      `指定 CTA：${operatingContext.cta}`,
      "【任务】",
      "把这些片段当作一条已经剪好的完整视频，创作一篇从头到尾连续的完整口播。",
      "像一个真正了解该内容品类的朋友，自然地向目标受众介绍它为什么值得关注；不要像分析师讲镜头，也不要假装亲自玩过或体验过。",
      "【理解顺序】",
      "第一步，根据 entityContext 先判断内容实体、具体品类和核心体验。游戏内容要先理解游戏类型、核心玩法循环和目标玩家；产品、知识及其他内容采用对应品类的理解方式。",
      "第二步，优先介绍可信资料已经确认的游戏类型、核心玩法循环、长期目标和目标玩家价值；产品、知识及其他内容同样优先介绍其品类价值与使用收益。",
      "第三步，把 videoPortrait 作为完整的上游内容理解，用它判断这批素材适合承载上述介绍中的哪一部分，以及哪些说法需要避免。",
      "第四步，结合发布渠道、运营目标和目标受众，确定一个 contentAngle 与 audienceValue。口播主题是实体为什么值得目标受众关注，不是素材中的地点、移动过程或镜头连接。",
      "creativeBrief.clipSelectionAngle 只是选片角度，不是口播主题。不得把“关键过程、内容建立、空间转换”等选片标签直接扩写成解说。",
      "orderedClips 只用于确认成片顺序和配音时长，不能把每个片段变成一个独立解说主题。",
      "可信资料中已经确认的品类、背景、核心玩法或产品能力可以直接用于介绍。当前素材没有出现的能力，要说成该实体本身的玩法或后续可关注内容，不要说成当前片段已经发生。",
      "只写一次开场、一次主体和一次结尾。开场像朋友推荐一样，直接说明目标用户为什么可能喜欢它；主体介绍类型、核心循环和区别于同类内容的价值，再用当前素材自然带到本次可见的一面；结尾形成清晰印象并自然包含指定 CTA。",
      "第一句话必须主语明确、语义完整并适合直接朗读。不要用“喜欢某类内容的，这作值得看”这类省略句，也不要用“这作”代替具体作品或内容名称。",
      "不要逐片段报幕，不要使用“这里可以看到、接下来、这个镜头、这一段、画面中”等逐镜头句式。",
      "不得依次解释地点、动作、构图或场景连接，也不得把素材分析结果改写成口播。",
      "不得只写“很好看、细节很丰富、氛围很强”等空泛结论，要让目标受众明确理解内容类型、核心体验和关注价值。",
      "使用自然、日常、可直接配音的口语，听起来像朋友介绍，而不是游戏评测报告。",
      "禁止把“空间、视线、动线、外沿、路线推进、承接、收束”等分析或编辑词汇当作面向观众的核心表达。",
      "禁止编辑室术语、模型分析术语、运营报告语言和未经证据支持的推断。",
      "不要使用“别把它当、你就懂了、味道就出来了、一点点被你走出来、记住这份”等短视频套话。",
      "尊重 orderedClips 的实际顺序；如果片段不是源视频时间顺序，不得使用“接着、随后、最终”等词伪造连续过程。",
      ...(input.outputLanguage === "en-US"
        ? [
            "完整英文口播必须严格处于 totalVoiceover.minimumVoiceoverWords 与 totalVoiceover.maximumVoiceoverWords 之间；按英文单词计数，不按字符计数。",
            "在硬性范围内，优先写到 totalVoiceover.preferredMinimumVoiceoverWords 与 totalVoiceover.preferredMaximumVoiceoverWords 之间，使配音覆盖约九成成片时长，同时保留自然开头和结尾余量。",
            "每秒最多约 2.7 个英文单词。重试时必须先压缩到词数上限以内，再检查 CTA；不得用更长的同义改写替代压缩。",
          ]
        : [
            "完整中文口播字数必须处于 totalVoiceover.minimumVoiceoverChars 与 totalVoiceover.maximumVoiceoverChars 之间，不得用空话凑字数。",
            "在硬性范围内，优先写到 totalVoiceover.preferredMinimumVoiceoverChars 与 totalVoiceover.preferredMaximumVoiceoverChars 之间，使配音覆盖约九成成片时长，同时保留自然开头和结尾余量。",
          ]),
      "输出 JSON {contentAngle, audienceValue, fullNarration}。contentAngle 是本次介绍角度，audienceValue 是观众看完获得的具体价值；fullNarration 必须是一篇完整口播且包含 creativeBrief.cta。",
      ...(input.correctionReasons.length
        ? ["本次是重试。结合 validationErrors、previousFullNarration、previousRawResponse 和 previousParsedResponse 中可用的信息，重写完整口播并逐项修正错误，不要解释。只输出合法 JSON。"]
        : ["只输出合法 JSON，不要输出解释。"]),
    ].join("\n");
    const result = await requestProviderStructuredJson<{
      contentAngle?: string;
      audienceValue?: string;
      fullNarration?: string;
    }>(requestPayload, {
      connection,
      systemPrompt,
      usageSource: "llm.video_campaign_narration",
    });
    if (!result.ok || typeof result.data?.fullNarration !== "string") {
      logCampaign("warn", "narration.provider.failed", {
        portraitId: input.portrait.id,
        briefId: input.brief.id,
        angle: input.angle,
        model: connection.model,
        connectionState: result.connectionState,
        error: result.error ?? "missing_full_narration",
        correctionReasons: input.correctionReasons,
      });
    } else {
      logCampaign("info", "narration.provider.completed", {
        portraitId: input.portrait.id,
        briefId: input.brief.id,
        angle: input.angle,
        model: result.model ?? connection.model,
        contentAngle: result.data.contentAngle,
        audienceValue: result.data.audienceValue,
        characters: [...result.data.fullNarration].length,
        preview: campaignTextPreview(result.data.fullNarration),
      });
    }
    const fullNarration = result.ok && typeof result.data?.fullNarration === "string"
      ? result.data.fullNarration.trim()
      : null;
    return {
      narration: null,
      fullNarration,
      model: result.model ?? connection.model,
      renderedPrompt: systemPrompt,
      rawResponse: result.rawContent,
      parsedResponse: result.data,
      inputSnapshot: requestPayload,
      providerError: result.ok ? undefined : result.error ?? "missing_full_narration",
    };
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
    materializedSegmentId: candidate.materializedSegmentId,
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

function recommendedVoice(brief: CreativeBrief, language: CampaignNarrationLanguage = brief.outputLanguage) {
  if (brief.objective === "growth" || brief.objective === "entertainment") {
    return { language, voice: "coral", speed: 1.08 };
  }
  if (brief.objective === "conversion" || brief.objective === "seeding") {
    return { language, voice: "nova", speed: 1 };
  }
  if (brief.objective === "education") {
    return { language, voice: "sage", speed: 0.95 };
  }
  return { language, voice: "alloy", speed: 0.95 };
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
    const angle = angleBase || "素材重点";
    const reused = selected.filter((candidate) => (used.get(candidate.id) ?? 0) > 0);
    for (const candidate of selected) used.set(candidate.id, (used.get(candidate.id) ?? 0) + 1);
    const platform = brief.targetPlatforms[index % brief.targetPlatforms.length]!;
    return {
      id: `campaign_output_${index + 1}`,
      angle,
      hypothesis: `优先保留${angle}相关素材，服务${brief.audience}的${objectiveLabel(brief.objective)}目标`,
      targetPlatform: platform,
      durationTargetMs: duration(selected),
      timeline: selected.map(toTimeline),
      hook: `${selected[0]!.title}：从${angleBase}切入`,
      storyline: selected.map((candidate) => candidate.role),
      narration: [],
      voice: recommendedVoice(brief),
      caption: `${angle}方向的同源素材组合`,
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
    if (!output || !output.angle?.trim() || !output.hypothesis?.trim() || !output.hook?.trim() || !output.caption?.trim()) {
      return reject(`第 ${index + 1} 个方案缺少必填策略字段`);
    }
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
      cta: brief.cta,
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
    const languages: CampaignNarrationLanguage[] = ["zh-CN", "en-US"];
    const variants = await Promise.all(languages.map(async (outputLanguage): Promise<CampaignNarrationVariant> => {
      const policy = recommendVoiceoverPolicy({
        contentType: portrait.contentIdentity.contentType,
        confidence: portrait.contentIdentity.confidence,
        objective: brief.objective,
        language: outputLanguage,
      });
      if (policy.mode === "original") {
        return {
          language: outputLanguage,
          narration: [],
          fullNarration: "",
          narrationGeneration: {
            status: "succeeded",
            mode: "deterministic",
            promptVersion: CAMPAIGN_NARRATION_PROMPT_VERSION,
            attemptCount: 0,
            validationErrors: [],
          },
          voice: policy.voice,
        };
      }
      const supplied = outputLanguage === brief.outputLanguage ? output.narration ?? [] : [];
      const suppliedValidation = validateCampaignNarration({
        narration: supplied,
        candidates: selected,
        portrait,
        brief,
        targetPlatform: output.targetPlatform,
        outputLanguage,
      });
      if (suppliedValidation.ok) {
        const narration = policy.mode === "commentary" ? supplied.slice(0, 1) : supplied;
        return {
          language: outputLanguage,
          narration,
          fullNarration: policy.mode === "commentary"
            ? narration[0]?.text.trim() ?? ""
            : output.fullNarration?.trim() || narration.map((item) => item.text.trim()).join(""),
          narrationGeneration: output.narrationGeneration ?? {
            status: "succeeded",
            mode: "llm",
            promptVersion: CAMPAIGN_NARRATION_PROMPT_VERSION,
            attemptCount: 1,
            validationErrors: [],
          },
          voice: policy.voice,
        };
      }
      const generated = await generateCampaignNarration({
        candidates: selected,
        portrait,
        brief,
        angle: output.angle,
        targetPlatform: output.targetPlatform,
        outputLanguage,
      }, writer);
      if (generated.degradedReason) degradedReasons.push(generated.degradedReason);
      const narration = policy.mode === "commentary"
        ? generated.narration.slice(0, 1)
        : generated.narration;
      return {
        language: outputLanguage,
        narration,
        fullNarration: policy.mode === "commentary"
          ? narration[0]?.text.trim() ?? ""
          : generated.fullNarration,
        narrationGeneration: {
          status: generated.mode === "failed"
            ? "failed"
            : generated.mode === "deterministic"
              ? "degraded"
              : "succeeded",
          mode: generated.mode === "deterministic" ? "deterministic" : "llm",
          promptVersion: CAMPAIGN_NARRATION_PROMPT_VERSION,
          attemptCount: generated.attemptCount,
          validationErrors: generated.validationErrors,
        },
        voice: policy.voice,
      };
    }));
    const narrationVariants = Object.fromEntries(
      variants.map((variant) => [variant.language, variant]),
    ) as CampaignOutputPlan["narrationVariants"];
    const active = narrationVariants?.[brief.outputLanguage]!;
    const policy = recommendVoiceoverPolicy({
      contentType: portrait.contentIdentity.contentType,
      confidence: portrait.contentIdentity.confidence,
      objective: brief.objective,
      language: brief.outputLanguage,
    });
    return {
      ...output,
      narration: active.narration,
      fullNarration: active.fullNarration,
      narrationGeneration: active.narrationGeneration,
      narrationVariants,
      voice: active.voice,
      voiceoverMode: policy.mode,
      voiceoverStrategy: policy.strategy,
      originalVolume: policy.originalVolume,
      voiceoverVolume: policy.voiceoverVolume,
    };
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
  let slices = listPortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });
  if (slices.length === 0) {
    slices = generatePortraitSlices({ jobId: job.id, videoPortraitId: portrait.id });
  }
  const sliceSetRevision = computeSliceSetRevision(slices);
  const materializationJob = await findMaterializationJob({
    portraitId: portrait.id,
    sliceSetRevision,
  });
  const materializedSegmentIdBySliceId = materializationJob?.status === "ready"
    ? Object.fromEntries(materializationJob.slices
      .filter((slice) => slice.materializedSegmentId)
      .map((slice) => [slice.portraitSliceId, slice.materializedSegmentId!]))
    : undefined;
  const resolveAssetInputType = dependencies.resolveAssetInputType
    ?? ((assetId: string) => getVideoAsset(assetId)?.inputType);
  const onlineSlices = slices.filter((slice) => (
    slice.enabled !== false && resolveAssetInputType(slice.sourceAssetId) === "url"
  ));
  if (onlineSlices.some((slice) => !materializedSegmentIdBySliceId?.[slice.id])) {
    throw new Error("segment_not_ready");
  }
  const candidates = generateCampaignCandidates({
    ...input,
    materializedSegmentIdBySliceId,
  });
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
  const primaryNarrationFailed = outputs.some(
    (output) => output.narrationGeneration?.status === "failed",
  );
  const outputCountMatches = outputs.length === brief.outputCount;
  const inputPlan: CreateCampaignPlanInput = {
    jobId: job.id,
    status: outputCountMatches && !primaryNarrationFailed ? "ready" : "needs_review",
    needsReviewReason: !outputCountMatches
      ? "strategy_validation_failed"
      : primaryNarrationFailed
        ? "narration_generation_failed"
        : undefined,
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
  const publicationResults = await Promise.allSettled(
    listOutputPlans({ campaignId: campaign.id }).map((outputPlan) =>
      generateOutputPlanPublication(outputPlan.id, outputPlan.revision, dependencies.publish),
    ),
  );
  const publicationFailures = publicationResults.filter((result) =>
    result.status === "rejected"
    || (result.status === "fulfilled" && result.value.status === "failed"),
  ).length;
  if (publicationFailures) {
    logCampaign("warn", "publication.generation.incomplete", {
      jobId: job.id,
      campaignId: campaign.id,
      failedCount: publicationFailures,
      outputCount: campaign.outputs.length,
    });
  }
  logCampaign(degradedReasons.length ? "warn" : "info", "planning.completed", {
    jobId: job.id,
    campaignId: campaign.id,
    generationMode: campaign.generation.mode,
    outputCount: campaign.outputs.length,
    degradedReasons,
  });
  return campaign;
}
