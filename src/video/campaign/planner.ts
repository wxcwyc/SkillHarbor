import { requestProviderStructuredJson } from "../../llm/provider";
import { creativeFocusLabel, objectiveLabel, platformLabel } from "../brief/presentation";
import { refreshCreativeBriefStaleness } from "../brief/service";
import type { CreativeBrief } from "../brief/types";
import { generateCampaignCandidates } from "../candidates/service";
import type { CampaignCandidate } from "../candidates/types";
import { resolveContentProfile } from "../content-profiles";
import { getVideoOpsJob } from "../job-store";
import { getVideoPortrait } from "../portrait/store";
import type { VideoPortrait } from "../portrait/types";
import type { VideoSource } from "../types";
import { createCampaignPlan } from "./store";
import type { CampaignOutputPlan, CampaignTimelineClip, CreateCampaignPlanInput } from "./types";
import { createOutputPlansForCampaign } from "../output-plan/store";
import { resolveVideoOpsLlmConnection } from "../llm-connection";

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
};

function configuredStrategist(): CampaignPlannerDependencies["strategize"] {
  const connection = resolveVideoOpsLlmConnection();
  if (!connection) return undefined;
  const model = connection.model;
  return async (input) => {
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
        "输出 JSON {outputs:[{angle,hypothesis,targetPlatform,candidateIds,hook,storyline,narration:[{candidateId,text}],caption,cta}]}。",
        "narration 必须为中文，并严格按 candidateIds 顺序，为整条成片写一套连续的运营解说：开头建立钩子，中段完成价值推进，以证据证明或情绪推进支撑表达，段落之间自然承接，结尾落到 CTA。",
        "解说必须服务 CreativeBrief 的运营目标、目标受众、目标平台和表达语气，适合作为画面字幕和 AI 配音。",
        "禁止逐镜头复述候选画面，禁止把 candidate 的 title/reason 依次改写成流水账，禁止编造视频中未发生的事实。",
        "不得创造或修改候选 ID、时间、来源资产和证据。输出数量必须等于 Brief.outputCount。",
      ].join("\n"),
      usageSource: "llm.video_campaign",
    });
    if (!result.ok || !result.data?.outputs) return null;
    return { outputs: result.data.outputs, provider: "openai", model: result.model ?? model };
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

function deterministicNarration(
  candidates: CampaignCandidate[],
  brief: CreativeBrief,
  output: { angle: string; targetPlatform: VideoSource },
) {
  const audience = brief.audience;
  const objective = objectiveLabel(brief.objective);
  const platform = platformLabel(output.targetPlatform);
  return candidates.map((candidate, index) => {
    const isResultRole = candidate.role === "proof" || candidate.role === "payoff";
    let text: string;
    if (candidates.length === 1) {
      text = isResultRole
        ? `真正值得${audience}关注的，是${output.angle}背后的关键价值；这一段用可验证的${candidate.role === "proof" ? "证据" : "结果"}支撑表达，在${platform}完成${objective}承接。${brief.cta}。`
        : `真正值得${audience}关注的，是${output.angle}背后的关键价值；围绕当前过程推进表达，在${platform}完成${objective}承接。${brief.cta}。`;
    } else if (index === 0) {
      text = `真正值得${audience}关注的，不只是眼前变化，而是${output.angle}背后的关键价值。`;
    } else if (index === candidates.length - 1) {
      text = isResultRole
        ? `这里用可验证的${candidate.role === "proof" ? "证据" : "结果"}支撑核心价值，也让这条${platform}内容完成${objective}承接。${brief.cta}。`
        : candidate.role === "transition"
          ? `这一段用自然承接完成${output.angle}的节奏收束，也让这条${platform}内容完成${objective}承接。${brief.cta}。`
          : `关键过程推进到这里，完成${output.angle}的节奏收束，也让这条${platform}内容完成${objective}承接。${brief.cta}。`;
    } else if (candidate.role === "proof") {
      text = "接下来用可验证的证据支撑核心价值，让表达不只停留在判断。";
    } else if (candidate.role === "payoff") {
      text = "接下来把前面的价值推进到可见结果，让情绪获得落点。";
    } else if (candidate.role === "transition") {
      text = "这一段负责自然承接前后内容，保持信息和情绪连续。";
    } else {
      text = "接下来继续推进关键价值与情绪，让前后内容自然承接。";
    }
    return { candidateId: candidate.id, text };
  });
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

function violatesNarrationBoundary(narration: Array<{ text: string }>, selected: CampaignCandidate[]) {
  const script = narration.map((item) => item.text).join("\n");
  const hasResultEvidence = selected.some((candidate) => candidate.role === "proof" || candidate.role === "payoff");
  if (!hasResultEvidence && /证明|验证|证实|结果/.test(script)) return true;
  return narration.some((item, index) => {
    const candidate = selected[index];
    if (!candidate) return true;
    const text = item.text.replace(/\s+/g, "");
    return [candidate.title, candidate.reason]
      .map((value) => value.trim().replace(/\s+/g, ""))
      .filter(Boolean)
      .some((source) => text === source || (source.length >= 6 && text.includes(source)));
  });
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
      narration: deterministicNarration(selected, brief, { angle, targetPlatform: platform }),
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
  if (!Array.isArray(strategy.outputs) || strategy.outputs.length !== brief.outputCount) return null;
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const outputs: CampaignOutputPlan[] = [];
  const selectedSets: Set<string>[] = [];
  for (const [index, output] of strategy.outputs.entries()) {
    if (!output || !output.angle?.trim() || !output.hypothesis?.trim() || !output.hook?.trim() || !output.caption?.trim() || !output.cta?.trim()) return null;
    if (output.cta.trim() !== brief.cta.trim()) return null;
    if (!brief.targetPlatforms.includes(output.targetPlatform) || !Array.isArray(output.candidateIds) || output.candidateIds.length === 0) return null;
    const ids = unique(output.candidateIds);
    if (ids.length !== output.candidateIds.length || ids.some((id) => !byId.has(id))) return null;
    const selected = ids.map((id) => byId.get(id)!);
    const narration = Array.isArray(output.narration)
      ? output.narration.map((item) => ({
        candidateId: typeof item?.candidateId === "string" ? item.candidateId : "",
        text: typeof item?.text === "string" ? item.text.trim() : "",
      }))
      : deterministicNarration(selected, brief, { angle: output.angle, targetPlatform: output.targetPlatform });
    if (
      narration.length !== selected.length ||
      narration.some((item, narrationIndex) => item.candidateId !== ids[narrationIndex] || !item.text || !/[\u3400-\u9fff]/.test(item.text)) ||
      new Set(narration.map((item) => item.candidateId)).size !== ids.length ||
      violatesNarrationBoundary(narration, selected)
    ) return null;
    const selectedDuration = duration(selected);
    if (selectedDuration < brief.durationRangeMs.min || selectedDuration > brief.durationRangeMs.max) return null;
    const currentSet = new Set(ids);
    for (const previous of selectedSets) {
      const intersection = [...currentSet].filter((id) => previous.has(id)).length;
      const union = new Set([...currentSet, ...previous]).size;
      if (union > 0 && intersection / union > brief.maxCrossOutputOverlap && candidates.length > 1) return null;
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
  return outputs;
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
  if (candidates.length === 0) {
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
  const strategicOutputs = strategy ? validateStrategy(strategy, candidates, brief) : null;
  const outputs = strategicOutputs ?? deterministicOutputs(candidates, brief);
  const degradedReasons = strategicOutputs
    ? []
    : [strategy ? "llm_strategy_validation_failed" : "llm_unavailable_deterministic_campaign"];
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
  return persistCampaign(inputPlan);
}
