import { requestProviderStructuredJson } from "../../llm/provider";
import {
  channelOperationStrategy,
  objectiveLabel,
  platformLabel,
} from "../brief/presentation";
import { getCreativeBrief } from "../brief/store";
import { logCampaign } from "../campaign/log";
import { getCampaignPlan } from "../campaign/store";
import { listEvidenceRecords } from "../evidence/store";
import { resolveVideoOpsLlmConnection } from "../llm-connection";
import { getVideoPortrait } from "../portrait/store";
import type { VideoSource } from "../types";
import { getOutputPlan, updateOutputPlan } from "./store";
import type { OutputLanguage, OutputPlan } from "./types";

export const PUBLICATION_PROMPT_VERSION = "publication-v1";

export type PublicationPackage = {
  platform: string;
  operationGoal: string;
  primaryTitle: string;
  alternativeTitles: string[];
  coverText: string;
  description: string;
  tags: string[];
  pinnedComment: string;
  missingInformation: string[];
};

export type PublicationValidationError = {
  code: string;
  message: string;
};

export type PublicationLimits = {
  titleMinChars: number;
  titleMaxChars: number;
  coverTextMaxChars: number;
  descriptionMaxChars: number;
  tagMinCount: number;
  tagMaxCount: number;
};

const PLATFORM_LIMITS: Partial<Record<VideoSource, PublicationLimits>> = {
  xiaohongshu: { titleMinChars: 12, titleMaxChars: 24, coverTextMaxChars: 12, descriptionMaxChars: 300, tagMinCount: 5, tagMaxCount: 10 },
  douyin: { titleMinChars: 8, titleMaxChars: 30, coverTextMaxChars: 12, descriptionMaxChars: 300, tagMinCount: 3, tagMaxCount: 8 },
  tiktok: { titleMinChars: 8, titleMaxChars: 60, coverTextMaxChars: 18, descriptionMaxChars: 300, tagMinCount: 3, tagMaxCount: 8 },
  bilibili: { titleMinChars: 8, titleMaxChars: 40, coverTextMaxChars: 14, descriptionMaxChars: 500, tagMinCount: 5, tagMaxCount: 10 },
  youtube: { titleMinChars: 8, titleMaxChars: 70, coverTextMaxChars: 16, descriptionMaxChars: 500, tagMinCount: 5, tagMaxCount: 10 },
  shipinhao: { titleMinChars: 8, titleMaxChars: 30, coverTextMaxChars: 12, descriptionMaxChars: 300, tagMinCount: 3, tagMaxCount: 8 },
};

const DEFAULT_LIMITS: PublicationLimits = {
  titleMinChars: 8,
  titleMaxChars: 40,
  coverTextMaxChars: 14,
  descriptionMaxChars: 400,
  tagMinCount: 3,
  tagMaxCount: 10,
};

function textLength(value: string) {
  return [...value.trim()].length;
}

function normalizedTag(value: string) {
  return value.trim().replace(/^#+/, "").toLocaleLowerCase();
}

export function publicationLimits(platform: VideoSource): PublicationLimits {
  return PLATFORM_LIMITS[platform] ?? DEFAULT_LIMITS;
}

export function validatePublicationPackage(
  value: PublicationPackage,
  input: {
    platform: VideoSource;
    outputLanguage: OutputLanguage;
    unsupportedClaims: string[];
    allowedEntities?: string[];
    knownFactText?: string;
  },
) {
  const errors: PublicationValidationError[] = [];
  const limits = publicationLimits(input.platform);
  const titleLength = textLength(value.primaryTitle);
  if (titleLength < limits.titleMinChars || titleLength > limits.titleMaxChars) {
    errors.push({ code: "TITLE_LENGTH_INVALID", message: `主标题长度应为 ${limits.titleMinChars}-${limits.titleMaxChars} 字符` });
  }
  if (value.alternativeTitles.length !== 2) {
    errors.push({ code: "ALTERNATIVE_TITLE_COUNT_INVALID", message: "必须提供两个备选标题" });
  }
  for (const [index, title] of value.alternativeTitles.entries()) {
    const length = textLength(title);
    if (length < limits.titleMinChars || length > limits.titleMaxChars) {
      errors.push({ code: "TITLE_LENGTH_INVALID", message: `备选标题 ${index + 1} 长度应为 ${limits.titleMinChars}-${limits.titleMaxChars} 字符` });
    }
  }
  const distinctTitles = new Set(
    [value.primaryTitle, ...value.alternativeTitles].map((item) => item.trim().toLocaleLowerCase()),
  );
  if (distinctTitles.size !== 3) {
    errors.push({ code: "DUPLICATED_TITLE", message: "主标题和备选标题必须采用不同角度" });
  }
  if (!value.coverText.trim() || textLength(value.coverText) > limits.coverTextMaxChars) {
    errors.push({ code: "COVER_TEXT_LENGTH_INVALID", message: `封面文案不能为空且不得超过 ${limits.coverTextMaxChars} 字符` });
  }
  if (!value.description.trim() || textLength(value.description) > limits.descriptionMaxChars) {
    errors.push({ code: "DESCRIPTION_LENGTH_INVALID", message: `描述不能为空且不得超过 ${limits.descriptionMaxChars} 字符` });
  }
  if (value.tags.length < limits.tagMinCount || value.tags.length > limits.tagMaxCount) {
    errors.push({ code: "TAG_COUNT_INVALID", message: `标签数量应为 ${limits.tagMinCount}-${limits.tagMaxCount} 个` });
  }
  const normalizedTags = value.tags.map(normalizedTag).filter(Boolean);
  if (new Set(normalizedTags).size !== normalizedTags.length) {
    errors.push({ code: "DUPLICATED_TAG", message: "标签不得重复" });
  }
  const genericTags = new Set(["热门", "爆款", "上热门", "流量密码", "热搜", "必看"]);
  if (normalizedTags.some((tag) => genericTags.has(tag))) {
    errors.push({ code: "GENERIC_TAG", message: "标签包含过泛或无关热门词" });
  }
  if (!value.pinnedComment.trim()) {
    errors.push({ code: "PINNED_COMMENT_MISSING", message: "置顶评论不能为空" });
  }
  const languageText = [
    value.primaryTitle,
    ...value.alternativeTitles,
    value.coverText,
    value.description,
    value.pinnedComment,
  ].join("\n");
  const hanCharacters = languageText.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  const latinCharacters = languageText.match(/[A-Za-z]/g)?.length ?? 0;
  const languageMatches = input.outputLanguage === "en-US"
    ? latinCharacters >= 8 && latinCharacters >= hanCharacters * 2
    : hanCharacters >= 4;
  if (!languageMatches) {
    errors.push({
      code: "OUTPUT_LANGUAGE_MISMATCH",
      message: `发布内容必须使用${input.outputLanguage === "en-US" ? "英文" : "中文"}`,
    });
  }
  const generatedText = [
    value.primaryTitle,
    ...value.alternativeTitles,
    value.coverText,
    value.description,
    ...value.tags,
    value.pinnedComment,
  ].join("\n");
  for (const claim of input.unsupportedClaims.map((item) => item.trim()).filter(Boolean)) {
    if (generatedText.includes(claim)) {
      errors.push({ code: "UNSUPPORTED_CLAIM", message: `发布内容使用了禁止或未经确认的信息：${claim}` });
    }
  }
  const allowedEntities = new Set((input.allowedEntities ?? []).map((item) => item.trim()).filter(Boolean));
  for (const match of generatedText.matchAll(/《([^》]+)》/g)) {
    if (allowedEntities.size && !allowedEntities.has(match[1]!.trim())) {
      errors.push({ code: "UNSUPPORTED_ENTITY", message: `发布内容使用了未经确认的实体：${match[1]}` });
    }
  }
  const knownFactText = input.knownFactText ?? "";
  for (const match of generatedText.matchAll(/\d+(?:\.\d+)?%?/g)) {
    if (knownFactText && !knownFactText.includes(match[0])) {
      errors.push({ code: "UNSUPPORTED_DATA", message: `发布内容使用了未经确认的数据：${match[0]}` });
    }
  }
  return errors.length ? { ok: false as const, errors } : { ok: true as const, errors: [] };
}

type PublicationWriterInput = {
  outputPlan: OutputPlan;
  platform: string;
  outputLanguage: OutputLanguage;
  operationGoal: string;
  operationStrategy: string;
  targetAudience: string;
  accountPositioning: string;
  tone: string;
  cta: string;
  videoTopic: string;
  videoSummary: string;
  videoTranscript: string;
  entities: Array<{ name: string; type: string }>;
  verifiedFacts: string[];
  unsupportedClaims: string[];
  limits: PublicationLimits;
  correctionErrors: PublicationValidationError[];
  previousOutput?: PublicationPackage;
};

export type PublicationWriter = (
  input: PublicationWriterInput,
) => Promise<{ value: PublicationPackage | null; model?: string }>;

function stringArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean)
    : [];
}

function normalizeProviderPackage(value: Record<string, unknown> | null): PublicationPackage | null {
  if (!value) return null;
  const primaryTitle = value.primary_title ?? value.primaryTitle;
  const alternativeTitles = value.alternative_titles ?? value.alternativeTitles;
  const coverText = value.cover_text ?? value.coverText;
  const operationGoal = value.operation_goal ?? value.operationGoal;
  const pinnedComment = value.pinned_comment ?? value.pinnedComment;
  const missingInformation = value.missing_information ?? value.missingInformation;
  if (
    typeof value.platform !== "string"
    || typeof operationGoal !== "string"
    || typeof primaryTitle !== "string"
    || typeof coverText !== "string"
    || typeof value.description !== "string"
    || typeof pinnedComment !== "string"
  ) return null;
  return {
    platform: value.platform.trim(),
    operationGoal: operationGoal.trim(),
    primaryTitle: primaryTitle.trim(),
    alternativeTitles: stringArray(alternativeTitles),
    coverText: coverText.trim(),
    description: value.description.trim(),
    tags: stringArray(value.tags).map((item) => item.replace(/^#+/, "")),
    pinnedComment: pinnedComment.trim(),
    missingInformation: stringArray(missingInformation),
  };
}

export function configuredPublicationWriter(): PublicationWriter | undefined {
  const connection = resolveVideoOpsLlmConnection();
  if (!connection) return undefined;
  return async (input) => {
    const result = await requestProviderStructuredJson<Record<string, unknown>>({
      promptVersion: PUBLICATION_PROMPT_VERSION,
      publicationConfig: {
        platform: input.platform,
        outputLanguage: input.outputLanguage,
        operationGoal: input.operationGoal,
        operationStrategy: input.operationStrategy,
        targetAudience: input.targetAudience,
        accountPositioning: input.accountPositioning,
        tone: input.tone,
        cta: input.cta,
        limits: input.limits,
      },
      videoContent: {
        topic: input.videoTopic,
        summary: input.videoSummary,
        transcript: input.videoTranscript,
        entities: input.entities,
        verifiedFacts: input.verifiedFacts,
        unsupportedClaims: input.unsupportedClaims,
      },
      correctionErrors: input.correctionErrors,
      previousOutput: input.previousOutput,
    }, {
      connection,
      usageSource: "llm.video_publication",
      systemPrompt: [
        "你是熟悉短视频平台规则、用户点击心理和内容分发逻辑的视频发布运营专家。",
        "根据已经制作完成的视频，生成一套共同服务同一运营目标的发布包装：标题负责点击，封面文案负责快速识别价值，描述负责补充与承接行动，标签负责分类和搜索匹配，置顶评论负责互动或转化。",
        "严格使用 publicationConfig 中展开的平台、运营目标、运营策略、受众、语气和 CTA，不得只根据平台 ID 自行猜测。",
        "以 videoContent.transcript 和 summary 为本次成片实际表达；verifiedFacts 只补充已确认背景。不得把 unsupportedClaims 写成事实。",
        "主标题说明核心看点、观看收益或主要观点；另给两个角度明显不同的备选标题，不能只替换近义词。",
        "封面文案简短清楚且不重复完整标题。描述不得复制整段口播。标签覆盖核心主题、具体实体、目标受众或场景、搜索意图和平台内容分类，不得堆无关热门词。",
        "置顶评论必须根据运营目标行动：涨粉说明后续价值并引导平台对应的关注动作；种草引导表达需求、收藏或了解；转化回答关键疑虑并引导详情或咨询；传播提出容易回答的内容问题。",
        "所有字段遵守 publicationConfig.limits。输入不足时写入 missing_information，不得编造。",
        "输出语言必须与 publicationConfig.outputLanguage 一致。",
        "只输出合法 JSON：{platform,operation_goal,primary_title,alternative_titles,cover_text,description,tags,pinned_comment,missing_information}。",
        ...(input.correctionErrors.length
          ? ["上一次结果未通过校验。根据 correctionErrors 修正，保留准确事实，不要解释。"]
          : []),
      ].join("\n"),
    });
    return {
      value: result.ok ? normalizeProviderPackage(result.data ?? null) : null,
      model: result.model ?? connection.model,
    };
  };
}

function publicationContext(outputPlanId: string) {
  const outputPlan = getOutputPlan(outputPlanId);
  if (!outputPlan) throw new Error("Output plan not found");
  const campaign = getCampaignPlan(outputPlan.campaignId);
  if (!campaign) throw new Error("Campaign plan not found");
  const portrait = getVideoPortrait(campaign.videoPortraitId);
  if (!portrait) throw new Error("Video portrait not found");
  const brief = getCreativeBrief(campaign.creativeBriefId);
  if (!brief) throw new Error("Creative brief not found");
  const verifiedFacts = listEvidenceRecords({ jobId: portrait.jobId })
    .filter((record) => record.isActive && record.adoptionState !== "rejected")
    .slice(0, 6)
    .map((record) => record.text.trim())
    .filter(Boolean);
  return { outputPlan, portrait, brief, verifiedFacts };
}

export async function generateOutputPlanPublication(
  outputPlanId: string,
  expectedRevision: number,
  writer: PublicationWriter | undefined = configuredPublicationWriter(),
) {
  const { outputPlan, portrait, brief, verifiedFacts } = publicationContext(outputPlanId);
  if (outputPlan.revision !== expectedRevision) {
    throw new Error(`Output plan revision conflict: expected ${expectedRevision}, current ${outputPlan.revision}`);
  }
  const transcript = outputPlan.timeline.narration.map((item) => item.text.trim()).filter(Boolean).join("\n");
  if (!transcript) {
    const validationErrors = [{ code: "MISSING_NARRATION", message: "成片解说字幕尚未生成，无法同步发布内容" }];
    const preserved = updateOutputPlan(outputPlan.id, expectedRevision, {
      delivery: {
        ...outputPlan.delivery,
        generation: {
          status: "failed",
          promptVersion: PUBLICATION_PROMPT_VERSION,
          validationErrors,
        },
      },
    });
    if (!preserved) throw new Error("Output plan not found");
    return { outputPlan: preserved, status: "failed" as const };
  }
  const unsupportedClaims = [...new Set([
    ...brief.forbiddenExpressions,
    ...outputPlan.riskNotes,
    ...portrait.risks,
    ...portrait.integrityConstraints,
  ].map((item) => item.trim()).filter(Boolean))];
  const baseInput = {
    outputPlan,
    platform: platformLabel(outputPlan.targetPlatform),
    outputLanguage: outputPlan.activeLanguage,
    operationGoal: objectiveLabel(brief.objective),
    operationStrategy: brief.operationStrategy?.trim()
      || channelOperationStrategy(outputPlan.targetPlatform, brief.objective),
    targetAudience: brief.audience,
    accountPositioning: brief.accountPositioning?.trim()
      || "未提供；不得编造账号经历或资质，并在 missing_information 中列出账号定位",
    tone: brief.tone,
    cta: brief.cta,
    videoTopic: portrait.summary,
    videoSummary: [outputPlan.angle, outputPlan.hypothesis, outputPlan.caption].filter(Boolean).join("；"),
    videoTranscript: transcript,
    entities: [{
      name: portrait.contentIdentity.entityName,
      type: portrait.contentIdentity.entityType,
    }].filter((item) => item.name.trim()),
    verifiedFacts,
    unsupportedClaims,
    limits: publicationLimits(outputPlan.targetPlatform),
  };
  logCampaign("info", "publication.generation.started", {
    outputPlanId: outputPlan.id,
    revision: outputPlan.revision,
    platform: outputPlan.targetPlatform,
    objective: brief.objective,
    language: outputPlan.activeLanguage,
    transcriptCharacters: [...transcript].length,
  });

  let previousOutput: PublicationPackage | undefined;
  let validationErrors: PublicationValidationError[] = [];
  let model: string | undefined;
  if (writer) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await writer({
        ...baseInput,
        correctionErrors: validationErrors,
        previousOutput,
      });
      model = result.model ?? model;
      if (!result.value) {
        validationErrors = [{ code: "PROVIDER_FAILED", message: "发布包装模型未返回可解析结果" }];
        continue;
      }
      const packageValue = {
        ...result.value,
        missingInformation: [...new Set([
          ...result.value.missingInformation,
          ...(brief.accountPositioning?.trim() ? [] : ["账号定位"]),
        ])],
      };
      previousOutput = packageValue;
      const validation = validatePublicationPackage(packageValue, {
        platform: outputPlan.targetPlatform,
        outputLanguage: outputPlan.activeLanguage,
        unsupportedClaims,
        allowedEntities: baseInput.entities.map((item) => item.name),
        knownFactText: [
          baseInput.videoTopic,
          baseInput.videoSummary,
          baseInput.videoTranscript,
          ...baseInput.verifiedFacts,
        ].join("\n"),
      });
      if (validation.ok) {
        const updated = updateOutputPlan(outputPlan.id, expectedRevision, {
          delivery: {
            ...outputPlan.delivery,
            title: packageValue.primaryTitle,
            alternativeTitles: packageValue.alternativeTitles,
            coverText: packageValue.coverText,
            description: packageValue.description,
            tags: packageValue.tags,
            pinnedComment: packageValue.pinnedComment,
            missingInformation: packageValue.missingInformation,
            generation: {
              status: "succeeded",
              promptVersion: PUBLICATION_PROMPT_VERSION,
              model,
              validationErrors: [],
            },
          },
        });
        if (!updated) throw new Error("Output plan not found");
        logCampaign("info", "publication.generation.completed", {
          outputPlanId: outputPlan.id,
          revision: updated.revision,
          model,
          title: packageValue.primaryTitle,
          tagCount: packageValue.tags.length,
        });
        return { outputPlan: updated, status: "succeeded" as const };
      }
      validationErrors = validation.errors;
    }
  } else {
    validationErrors = [{ code: "PROVIDER_UNAVAILABLE", message: "发布包装模型未配置" }];
  }

  const preserved = updateOutputPlan(outputPlan.id, expectedRevision, {
    delivery: {
      ...outputPlan.delivery,
      generation: {
        status: "failed",
        promptVersion: PUBLICATION_PROMPT_VERSION,
        model,
        validationErrors,
      },
    },
  });
  if (!preserved) throw new Error("Output plan not found");
  logCampaign("warn", "publication.generation.failed", {
    outputPlanId: outputPlan.id,
    revision: preserved.revision,
    model,
    validationErrors,
  });
  return { outputPlan: preserved, status: "failed" as const };
}
