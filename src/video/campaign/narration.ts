import type { CreativeBrief } from "../brief/types";
import {
  channelOperationStrategy,
  defaultOperationCta,
  objectiveLabel,
  platformLabel,
} from "../brief/presentation";
import type { CampaignCandidate } from "../candidates/types";
import type { VideoPortrait } from "../portrait/types";
import type { VideoSource } from "../types";
import { recordCampaignGenerationTrace } from "./generation-trace-store";
import { campaignTextPreview, logCampaign } from "./log";

export const CAMPAIGN_NARRATION_PROMPT_VERSION = "narration-v8";
const MAX_CHINESE_VOICEOVER_CHARS_PER_SECOND = 4.4;

export type CampaignNarrationItem = {
  candidateId: string;
  text: string;
};

export type CampaignNarrationValidationCode =
  | "SCHEMA_INVALID"
  | "SEGMENT_COUNT_MISMATCH"
  | "SEGMENT_ORDER_MISMATCH"
  | "VOICEOVER_LENGTH_INVALID"
  | "CTA_MISSING"
  | "UNSUPPORTED_CLAIM"
  | "EMPTY_NARRATION"
  | "DUPLICATED_NARRATION"
  | "GENERIC_HOOK"
  | "SHOT_BY_SHOT_DESCRIPTION"
  | "INTERNAL_LANGUAGE";

export type CampaignNarrationValidationError = {
  code: CampaignNarrationValidationCode;
  message: string;
  segmentId?: string;
};

export type CampaignNarrationInput = {
  candidates: CampaignCandidate[];
  portrait: VideoPortrait;
  brief: CreativeBrief;
  angle: string;
  targetPlatform: VideoSource;
  outputLanguage?: "zh-CN" | "en-US";
};

export type CampaignNarrationWriterInput = CampaignNarrationInput & {
  correctionReasons: string[];
  validationErrors: CampaignNarrationValidationError[];
  previousOutput: CampaignNarrationItem[] | null;
  previousFullNarration?: string;
  previousRawResponse?: string;
  previousParsedResponse?: unknown;
  clipBudgets: Array<{
    candidateId: string;
    durationMs: number;
    minimumVoiceoverChars: number;
    maximumVoiceoverChars: number;
    minimumVoiceoverWords: number;
    maximumVoiceoverWords: number;
    maxChineseChars: number;
  }>;
};

export type CampaignNarrationWriterResult = {
  narration?: CampaignNarrationItem[] | null;
  fullNarration?: string | null;
  model?: string;
  renderedPrompt?: string;
  rawResponse?: string;
  parsedResponse?: unknown;
  inputSnapshot?: unknown;
  providerError?: string;
};

export type CampaignNarrationWriter = (
  input: CampaignNarrationWriterInput,
) => Promise<CampaignNarrationItem[] | CampaignNarrationWriterResult | null>;

export type CampaignNarrationGeneration = {
  status: "succeeded" | "failed" | "degraded";
  mode: "llm" | "deterministic";
  promptVersion: string;
  attemptCount: number;
  validationErrors: CampaignNarrationValidationError[];
};

export type CampaignNarrationOperatingContext = {
  channel: string;
  outputLanguage: string;
  operationGoal: string;
  operationStrategy: string;
  audience: string;
  tone: string;
  cta: string;
};

const INTERNAL_STRATEGY_LANGUAGE = [
  "关键价值",
  "完成承接",
  "自然承接",
  "价值推进",
  "支撑表达",
  "眼前变化",
  "运营目标",
  "目标受众",
  "逐渐清晰",
  "留下落点",
  "别把它当",
  "你就懂了",
  "味道就出来了",
  "一点点被你走出来",
  "这份会带路的",
];

const EDITORIAL_ROOM_LANGUAGE = [
  { pattern: /把(?:入口|空间|路线|层次).{0,8}(?:立住|收紧|拉开|铺开)/, label: "把空间或入口立住/收紧/拉开" },
  { pattern: /(?:地方|路线|空间).{0,8}(?:走明白|讲明白)/, label: "把地方或路线走明白" },
  { pattern: /高低差.{0,8}(?:立住|建立)/, label: "用高低差立住内容" },
  { pattern: /形成方向感|完成空间叙事/, label: "抽象空间分析" },
];

const RESULT_CLAIMS = /证明|证实|验证|任务完成|完成任务|取得胜利|成功通关|击败|反杀|获胜/;
const PUNCTUATION = /[\s，。！？；：、“”‘’《》（）()【】\[\]…—-]/g;

function normalized(value: string) {
  return value.replace(PUNCTUATION, "").toLowerCase();
}

function contentLength(value: string) {
  return [...value.replace(PUNCTUATION, "")].length;
}

export function alignFullNarrationToCandidates(
  fullNarration: string,
  candidates: Pick<CampaignCandidate, "id" | "startMs" | "endMs">[],
): CampaignNarrationItem[] {
  const text = fullNarration.trim();
  if (!text || candidates.length === 0) return [];
  if (candidates.length === 1) return [{ candidateId: candidates[0]!.id, text }];

  const characters = [...text];
  const latinCount = text.match(/[A-Za-z]/g)?.length ?? 0;
  const hanCount = text.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  const boundaryPattern = latinCount > hanCount ? /[.!?;,\s]/ : /[。！？；，]/;
  const durations = candidates.map((candidate) => Math.max(1, candidate.endMs - candidate.startMs));
  const totalDuration = durations.reduce((sum, duration) => sum + duration, 0);
  const boundaries: number[] = [0];
  let elapsedDuration = 0;
  const canKeepEveryCueNonEmpty = characters.length >= candidates.length;

  for (let index = 0; index < candidates.length - 1; index += 1) {
    elapsedDuration += durations[index]!;
    const ideal = Math.round((elapsedDuration / totalDuration) * characters.length);
    const minimum = boundaries.at(-1)! + (canKeepEveryCueNonEmpty ? 1 : 0);
    const maximum = characters.length - (canKeepEveryCueNonEmpty ? candidates.length - index - 1 : 0);
    let boundary = Math.max(minimum, Math.min(maximum, ideal));
    for (let distance = 0; distance <= 12; distance += 1) {
      const after = boundary + distance;
      const before = boundary - distance;
      if (after <= maximum && boundaryPattern.test(characters[after - 1] ?? "")) {
        boundary = after;
        break;
      }
      if (before >= minimum && boundaryPattern.test(characters[before - 1] ?? "")) {
        boundary = before;
        break;
      }
    }
    boundaries.push(boundary);
  }
  boundaries.push(characters.length);

  return candidates.map((candidate, index) => ({
    candidateId: candidate.id,
    text: characters.slice(boundaries[index], boundaries[index + 1]).join(""),
  }));
}

function repeatedLongPhrase(values: string[]) {
  const normalizedValues = values.map(normalized);
  for (let leftIndex = 0; leftIndex < normalizedValues.length; leftIndex += 1) {
    const left = [...normalizedValues[leftIndex]!];
    for (let offset = 0; offset <= left.length - 8; offset += 1) {
      const phrase = left.slice(offset, offset + 8).join("");
      if (normalizedValues.some((value, rightIndex) => rightIndex !== leftIndex && value.includes(phrase))) {
        return phrase;
      }
    }
  }
  return "";
}

export function narrationCharacterBudget(candidate: Pick<CampaignCandidate, "startMs" | "endMs">) {
  const durationSeconds = Math.max(1, (candidate.endMs - candidate.startMs) / 1_000);
  return Math.max(20, Math.floor(durationSeconds * MAX_CHINESE_VOICEOVER_CHARS_PER_SECOND));
}

export function narrationCharacterRange(candidate: Pick<CampaignCandidate, "startMs" | "endMs">) {
  const maximumVoiceoverChars = narrationCharacterBudget(candidate);
  return {
    minimumVoiceoverChars: Math.max(12, Math.min(20, Math.floor(maximumVoiceoverChars * 0.5))),
    maximumVoiceoverChars,
  };
}

function narrationCharacterRangeForLanguage(
  candidate: Pick<CampaignCandidate, "startMs" | "endMs">,
  outputLanguage: "zh-CN" | "en-US" = "zh-CN",
) {
  const range = narrationCharacterRange(candidate);
  return outputLanguage === "en-US"
    ? {
        minimumVoiceoverChars: range.minimumVoiceoverChars * 2,
        maximumVoiceoverChars: range.maximumVoiceoverChars * 2,
      }
    : range;
}

function narrationWordRange(candidate: Pick<CampaignCandidate, "startMs" | "endMs">) {
  const durationSeconds = Math.max(1, (candidate.endMs - candidate.startMs) / 1_000);
  return {
    minimumVoiceoverWords: Math.max(4, Math.floor(durationSeconds * 0.6)),
    maximumVoiceoverWords: Math.max(6, Math.floor(durationSeconds * 2.85)),
  };
}

function englishWordCount(value: string) {
  return value.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
}

function compact(value: string, maxLength: number) {
  const text = value.trim().replace(/\s+/g, "");
  if ([...text].length <= maxLength) return text;
  return [...text].slice(0, Math.max(1, maxLength)).join("");
}

function ensureSentence(value: string) {
  const text = value.trim().replace(/[。！？]+$/g, "");
  return text ? `${text}。` : "";
}

function fitSentence(value: string, maxChars: number, suffix = "") {
  const cleanSuffix = suffix.trim();
  const suffixLength = contentLength(cleanSuffix);
  const bodyBudget = Math.max(1, maxChars - suffixLength);
  const body = compact(value.replace(/[。！？]+$/g, ""), bodyBudget);
  return `${ensureSentence(body)}${cleanSuffix ? ensureSentence(cleanSuffix) : ""}`;
}

function fitEnglishSentence(value: string, maxChars: number, suffix = "") {
  const cleanSuffix = suffix.trim();
  const suffixText = cleanSuffix ? (/[.!?]$/.test(cleanSuffix) ? cleanSuffix : `${cleanSuffix}.`) : "";
  const bodyBudget = Math.max(1, maxChars - suffixText.length - (suffixText ? 1 : 0));
  const source = value.trim().replace(/[.!?]+$/g, "");
  let body = source;
  if (body.length > bodyBudget) {
    body = body.slice(0, bodyBudget);
    const lastSpace = body.lastIndexOf(" ");
    if (lastSpace > Math.floor(bodyBudget * 0.6)) body = body.slice(0, lastSpace);
  }
  const bodyText = body ? `${body}.` : "";
  return [bodyText, suffixText].filter(Boolean).join(" ");
}

export function campaignNarrationCta(
  portrait: VideoPortrait,
  brief: CreativeBrief,
  targetPlatform: VideoSource = brief.targetPlatforms[0] ?? "unknown",
  outputLanguage: "zh-CN" | "en-US" = "zh-CN",
) {
  if (outputLanguage === "en-US") {
    if (brief.objective === "conversion") return "Check the product page for current options and pricing.";
    if (brief.objective === "seeding") return "Save this and look it up when you want to learn more.";
    if (brief.objective === "education") return "Save this and follow for more clear explanations.";
    if (targetPlatform === "youtube") return "Subscribe for more videos like this.";
    return "Follow for more videos like this.";
  }
  const configured = brief.cta.trim().replace(/[。！？]+$/g, "");
  if (!configured || /引导.*关注|继续关注相关内容|关注相关内容|引导了解完整信息/.test(configured)) {
    return defaultOperationCta(
      targetPlatform,
      brief.objective,
      compact(portrait.contentIdentity.entityName, 8),
    );
  }
  return configured;
}

const OPERATION_GOALS: Record<string, string> = {
  growth: "提高目标受众的完播率和关注转化",
  conversion: "帮助目标受众理解可验证价值并采取进一步了解或购买行动",
  seeding: "建立真实可信的内容兴趣并促进收藏、搜索或进一步了解",
  education: "让目标受众准确理解并记住核心知识",
  entertainment: "提高观看完成度、互动意愿和内容传播",
  brand: "建立清晰、可信且可记忆的品牌认知",
};

export function campaignNarrationOperatingContext(
  portrait: VideoPortrait,
  brief: CreativeBrief,
  targetPlatform: VideoSource,
  outputLanguage: "zh-CN" | "en-US" = "zh-CN",
): CampaignNarrationOperatingContext {
  const tone = brief.tone.trim() === "清晰、紧凑、基于视频证据"
    ? "自然、紧凑、有信息量"
    : brief.tone;
  return {
    channel: platformLabel(targetPlatform),
    outputLanguage: outputLanguage === "en-US" ? "English" : "简体中文",
    operationGoal: OPERATION_GOALS[brief.objective] ?? objectiveLabel(brief.objective),
    operationStrategy: brief.operationStrategy?.trim() || channelOperationStrategy(targetPlatform, brief.objective),
    audience: brief.audience,
    tone,
    cta: campaignNarrationCta(portrait, brief, targetPlatform, outputLanguage),
  };
}

export function buildDeterministicNarration(input: CampaignNarrationInput): CampaignNarrationItem[] {
  const { candidates, portrait, brief } = input;
  if (input.outputLanguage === "en-US") {
    const cta = campaignNarrationCta(portrait, brief, input.targetPlatform, "en-US");
    return candidates.map((candidate, index) => {
      const isFirst = index === 0;
      const isLast = index === candidates.length - 1;
      const body = isFirst
        ? "This game combines exploration with a larger world that develops over time"
        : isLast
          ? "The journey leaves more of its survival and progression systems to discover"
          : "Its locations connect the journey instead of serving as isolated scenery";
      return {
        candidateId: candidate.id,
        text: fitEnglishSentence(
          body,
          narrationCharacterBudget(candidate) * 2,
          isLast ? cta : "",
        ),
      };
    });
  }
  const entity = portrait.contentIdentity.entityName.trim();
  const subject = entity ? `《${compact(entity, 12)}》` : "这段视频";
  const cta = campaignNarrationCta(portrait, brief, input.targetPlatform);
  const primaryUse = compact(
    portrait.operationalAssessment?.suitableUses[0] ?? input.angle ?? "内容看点",
    14,
  );

  return candidates.map((candidate, index) => {
    const maxChars = narrationCharacterBudget(candidate);
    const isFirst = index === 0;
    const isLast = index === candidates.length - 1;
    let body: string;

    if (isFirst) {
      body = `${subject}这段实机，先从${primaryUse}进入它的世界`;
    } else if (isLast) {
      body = "最后让画面停在这一段最完整的探索余韵里";
    } else if (candidate.role === "transition") {
      body = "一次空间切换，把观看节奏带到下个区域";
    } else if (candidate.role === "proof") {
      body = "画面在这里给出支撑观点的具体细节";
    } else {
      body = "不同区域被串成一条路线，探索节奏也更完整";
    }

    return {
      candidateId: candidate.id,
      text: fitSentence(body, maxChars, isLast ? cta : ""),
    };
  });
}

export function validateCampaignNarration(input: {
  narration: CampaignNarrationItem[];
  fullNarration?: string;
  candidates: CampaignCandidate[];
  portrait: VideoPortrait;
  brief: CreativeBrief;
  targetPlatform?: VideoSource;
  outputLanguage?: "zh-CN" | "en-US";
}): { ok: true } | { ok: false; reasons: string[]; errors: CampaignNarrationValidationError[] } {
  const errors: CampaignNarrationValidationError[] = [];
  const { narration, candidates, brief } = input;
  const add = (code: CampaignNarrationValidationCode, message: string, segmentId?: string) => {
    errors.push({ code, message, ...(segmentId ? { segmentId } : {}) });
  };

  if (narration.length !== candidates.length) {
    add("SEGMENT_COUNT_MISMATCH", "解说段数必须与片段数一致");
    return { ok: false, reasons: errors.map((error) => error.message), errors };
  }

  const hasResultEvidence = candidates.some((candidate) => candidate.role === "proof" || candidate.role === "payoff");
  narration.forEach((item, index) => {
    const candidate = candidates[index];
    if (!candidate || item.candidateId !== candidate.id) {
      add("SEGMENT_ORDER_MISMATCH", `第 ${index + 1} 段没有对应当前片段`, item.candidateId);
      return;
    }
    const hanCharacters = item.text.match(/[\u3400-\u9fff]/g)?.length ?? 0;
    const latinCharacters = item.text.match(/[A-Za-z]/g)?.length ?? 0;
    const textIsValid = input.outputLanguage === "en-US"
      ? latinCharacters >= 8 && latinCharacters >= hanCharacters * 2
      : hanCharacters > 0;
    if (!item.text.trim() || !textIsValid) {
      add("EMPTY_NARRATION", `第 ${index + 1} 段必须是有效${input.outputLanguage === "en-US" ? "英文" : "中文"}`, candidate.id);
    }
    const banned = INTERNAL_STRATEGY_LANGUAGE.find((term) => item.text.includes(term));
    if (banned) add("INTERNAL_LANGUAGE", `第 ${index + 1} 段包含内部策略语言“${banned}”`, candidate.id);
    const editorialPhrase = EDITORIAL_ROOM_LANGUAGE.find(({ pattern }) => pattern.test(item.text));
    if (editorialPhrase) {
      add("INTERNAL_LANGUAGE", `第 ${index + 1} 段包含不自然的编辑室表达“${editorialPhrase.label}”`, candidate.id);
    }
    if (!input.fullNarration) {
      if (input.outputLanguage === "en-US") {
        const range = narrationWordRange(candidate);
        const words = englishWordCount(item.text);
        if (words < range.minimumVoiceoverWords || words > range.maximumVoiceoverWords) {
          add(
            "VOICEOVER_LENGTH_INVALID",
            `第 ${index + 1} 段允许 ${range.minimumVoiceoverWords}-${range.maximumVoiceoverWords} 个英文单词，实际 ${words} 个`,
            candidate.id,
          );
        }
      } else {
        const range = narrationCharacterRange(candidate);
        const length = contentLength(item.text);
        if (length > range.maximumVoiceoverChars) {
          add(
            "VOICEOVER_LENGTH_INVALID",
            `第 ${index + 1} 段允许 ${range.minimumVoiceoverChars}-${range.maximumVoiceoverChars} 字，实际 ${length} 字`,
            candidate.id,
          );
        } else if (length < range.minimumVoiceoverChars) {
          add(
            "VOICEOVER_LENGTH_INVALID",
            `第 ${index + 1} 段少于片段要求的 ${range.minimumVoiceoverChars} 字`,
            candidate.id,
          );
        }
      }
    }
    const text = normalized(item.text);
    for (const source of [candidate.title, candidate.reason]) {
      const copy = normalized(source);
      if (copy.length >= 6 && (text === copy || text.includes(copy))) {
        add("SHOT_BY_SHOT_DESCRIPTION", `第 ${index + 1} 段直接复述了片段说明`, candidate.id);
        break;
      }
    }
  });

  const script = narration.map((item) => item.text).join("");
  if (input.fullNarration) {
    if (input.outputLanguage === "en-US") {
      const ranges = candidates.map(narrationWordRange);
      const minimum = ranges.reduce((sum, range) => sum + range.minimumVoiceoverWords, 0);
      const maximum = ranges.reduce((sum, range) => sum + range.maximumVoiceoverWords, 0);
      const words = englishWordCount(input.fullNarration);
      if (words < minimum || words > maximum) {
        add("VOICEOVER_LENGTH_INVALID", `完整口播允许 ${minimum}-${maximum} 个英文单词，实际 ${words} 个`);
      }
    } else {
      const ranges = candidates.map(narrationCharacterRange);
      const minimum = ranges.reduce((sum, range) => sum + range.minimumVoiceoverChars, 0);
      const maximum = ranges.reduce((sum, range) => sum + range.maximumVoiceoverChars, 0);
      const length = contentLength(input.fullNarration);
      if (length < minimum || length > maximum) {
        add("VOICEOVER_LENGTH_INVALID", `完整口播允许 ${minimum}-${maximum} 字，实际 ${length} 字`);
      }
    }
  }
  if (!hasResultEvidence && RESULT_CLAIMS.test(script)) {
    add("UNSUPPORTED_CLAIM", "缺少结果证据却声称结果已发生");
  }
  if (!input.fullNarration && repeatedLongPhrase(narration.map((item) => item.text))) {
    add("DUPLICATED_NARRATION", "多段解说重复同一抽象表达，必须改用各片段的具体视觉锚点");
  }
  if (narration.filter((item) => /(?:这里可以看到|接下来|这个镜头|这一段|画面中)/.test(item.text)).length >= 2) {
    add("SHOT_BY_SHOT_DESCRIPTION", "多段解说采用逐镜头报告句式，未形成连续口播");
  }
  if (/^(?:这段视频|这段实机).{0,12}(?:带你|先从|主要|展示)/.test(narration[0]?.text.trim() ?? "")) {
    add("GENERIC_HOOK", "开场是通用介绍，没有给出具体观察或观看收益", narration[0]?.candidateId);
  }
  if (/^(?:喜欢[^。！？]{0,24}的[，,]|这作(?:[，,]|值得|主打|最))/.test(narration[0]?.text.trim() ?? "")) {
    add("GENERIC_HOOK", "第一句话省略了必要主语或使用“这作”等压缩指代，需改成完整口语", narration[0]?.candidateId);
  }
  const expectedCta = campaignNarrationCta(
    input.portrait,
    brief,
    input.targetPlatform,
    input.outputLanguage ?? "zh-CN",
  );
  if (expectedCta && !narration.at(-1)?.text.includes(expectedCta)) {
    add("CTA_MISSING", "结尾没有落实确认的行动引导", narration.at(-1)?.candidateId);
  }

  const uniqueErrors = errors.filter((error, index) => (
    errors.findIndex((candidate) => (
      candidate.code === error.code &&
      candidate.message === error.message &&
      candidate.segmentId === error.segmentId
    )) === index
  ));
  return uniqueErrors.length
    ? { ok: false, reasons: uniqueErrors.map((error) => error.message), errors: uniqueErrors }
    : { ok: true };
}

function preserveValidRetrySegments(
  narration: CampaignNarrationItem[],
  previousOutput: CampaignNarrationItem[] | null,
  previousErrors: CampaignNarrationValidationError[],
) {
  if (!previousOutput || previousErrors.length === 0 || previousErrors.some((error) => !error.segmentId)) {
    return narration;
  }
  const rejectedIds = new Set(previousErrors.map((error) => error.segmentId!));
  const previousById = new Map(previousOutput.map((item) => [item.candidateId, item]));
  return narration.map((item) => (
    rejectedIds.has(item.candidateId)
      ? item
      : previousById.get(item.candidateId) ?? item
  ));
}

export async function generateCampaignNarration(
  input: CampaignNarrationInput,
  writer?: CampaignNarrationWriter,
): Promise<{
  narration: CampaignNarrationItem[];
  fullNarration: string;
  mode: "llm" | "deterministic" | "failed";
  degradedReason?: string;
  attemptCount: number;
  validationErrors: CampaignNarrationValidationError[];
}> {
  if (writer) {
    let correctionReasons: string[] = [];
    let validationErrors: CampaignNarrationValidationError[] = [];
    let previousOutput: CampaignNarrationItem[] | null = null;
    let previousFullNarration: string | undefined;
    let previousRawResponse: string | undefined;
    let previousParsedResponse: unknown;
    const requestId = `narration_request_${Math.random().toString(36).slice(2, 10)}`;
    const operatingContext = campaignNarrationOperatingContext(
      input.portrait,
      input.brief,
      input.targetPlatform,
      input.outputLanguage,
    );
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const previousValidationErrors = validationErrors;
      logCampaign("info", "narration.attempt.started", {
        portraitId: input.portrait.id,
        briefId: input.brief.id,
        angle: input.angle,
        attempt: attempt + 1,
        candidateCount: input.candidates.length,
        correctionReasons,
      });
      let writerResult: CampaignNarrationWriterResult = { narration: null };
      try {
        const response = await writer({
          ...input,
          correctionReasons,
          validationErrors,
          previousOutput,
          previousFullNarration,
          previousRawResponse,
          previousParsedResponse,
          clipBudgets: input.candidates.map((candidate) => ({
            candidateId: candidate.id,
            durationMs: candidate.endMs - candidate.startMs,
            ...narrationCharacterRangeForLanguage(candidate, input.outputLanguage),
            ...narrationWordRange(candidate),
            maxChineseChars: narrationCharacterBudget(candidate),
          })),
        });
        writerResult = Array.isArray(response) ? { narration: response } : response ?? { narration: null };
      } catch (error) {
        writerResult.providerError = error instanceof Error ? error.message : "unknown_error";
        logCampaign("warn", "narration.writer.failed", {
          portraitId: input.portrait.id,
          briefId: input.brief.id,
          angle: input.angle,
          attempt: attempt + 1,
          error: error instanceof Error ? error.message : "unknown_error",
        });
      }
      previousRawResponse = writerResult.rawResponse;
      previousParsedResponse = writerResult.parsedResponse;
      const returnedFullNarration = writerResult.fullNarration?.trim() || "";
      const returnedNarration = returnedFullNarration
        ? alignFullNarrationToCandidates(returnedFullNarration, input.candidates)
        : writerResult.narration;
      if (!returnedNarration) {
        validationErrors = [{
          code: "SCHEMA_INVALID",
          message: writerResult.providerError
            ? `模型响应不可用：${writerResult.providerError}`
            : "模型未返回可解析的解说",
        }];
        correctionReasons = validationErrors.map((error) => error.message);
        recordCampaignGenerationTrace({
          requestId,
          jobId: input.portrait.jobId,
          portraitId: input.portrait.id,
          briefId: input.brief.id,
          promptVersion: CAMPAIGN_NARRATION_PROMPT_VERSION,
          channel: operatingContext.channel,
          operationGoal: operatingContext.operationGoal,
          operationStrategy: operatingContext.operationStrategy,
          model: writerResult.model,
          inputSnapshot: writerResult.inputSnapshot,
          renderedPrompt: writerResult.renderedPrompt,
          rawResponse: writerResult.rawResponse,
          parsedResponse: writerResult.parsedResponse,
          validationErrors,
          retryCount: attempt,
          finalStatus: attempt === 2 ? "failed" : "rejected",
        });
        logCampaign("warn", "narration.attempt.empty", {
          portraitId: input.portrait.id,
          briefId: input.brief.id,
          angle: input.angle,
          attempt: attempt + 1,
        });
        continue;
      }
      const narration: CampaignNarrationItem[] = returnedFullNarration
        ? returnedNarration
        : preserveValidRetrySegments(returnedNarration, previousOutput, previousValidationErrors);
      previousOutput = narration;
      previousFullNarration = returnedFullNarration || narration.map((item) => item.text).join("");
      const validation = validateCampaignNarration({
        narration,
        ...(returnedFullNarration ? { fullNarration: returnedFullNarration } : {}),
        candidates: input.candidates,
        portrait: input.portrait,
        brief: input.brief,
        targetPlatform: input.targetPlatform,
        outputLanguage: input.outputLanguage,
      });
      if (validation.ok) {
        recordCampaignGenerationTrace({
          requestId,
          jobId: input.portrait.jobId,
          portraitId: input.portrait.id,
          briefId: input.brief.id,
          promptVersion: CAMPAIGN_NARRATION_PROMPT_VERSION,
          channel: operatingContext.channel,
          operationGoal: operatingContext.operationGoal,
          operationStrategy: operatingContext.operationStrategy,
          model: writerResult.model,
          inputSnapshot: writerResult.inputSnapshot,
          renderedPrompt: writerResult.renderedPrompt,
          rawResponse: writerResult.rawResponse,
          parsedResponse: writerResult.parsedResponse ?? narration,
          validationErrors: [],
          retryCount: attempt,
          finalStatus: "succeeded",
        });
        logCampaign("info", "narration.attempt.accepted", {
          portraitId: input.portrait.id,
          briefId: input.brief.id,
          angle: input.angle,
          attempt: attempt + 1,
          segments: narration.map((item, index) => ({
            candidateId: item.candidateId,
            characters: contentLength(item.text),
            budget: narrationCharacterBudget(input.candidates[index]!),
            preview: campaignTextPreview(item.text),
          })),
        });
        return {
          narration,
          fullNarration: returnedFullNarration || narration.map((item) => item.text).join(""),
          mode: "llm",
          attemptCount: attempt + 1,
          validationErrors: [],
        };
      }
      validationErrors = validation.errors;
      correctionReasons = validation.reasons;
      recordCampaignGenerationTrace({
        requestId,
        jobId: input.portrait.jobId,
        portraitId: input.portrait.id,
        briefId: input.brief.id,
        promptVersion: CAMPAIGN_NARRATION_PROMPT_VERSION,
        channel: operatingContext.channel,
        operationGoal: operatingContext.operationGoal,
        operationStrategy: operatingContext.operationStrategy,
        model: writerResult.model,
        inputSnapshot: writerResult.inputSnapshot,
        renderedPrompt: writerResult.renderedPrompt,
        rawResponse: writerResult.rawResponse,
        parsedResponse: writerResult.parsedResponse ?? narration,
        validationErrors,
        retryCount: attempt,
        finalStatus: attempt === 2 ? "failed" : "rejected",
      });
      logCampaign("warn", "narration.attempt.rejected", {
        portraitId: input.portrait.id,
        briefId: input.brief.id,
        angle: input.angle,
        attempt: attempt + 1,
        reasons: validation.reasons,
        segments: narration.map((item, index) => ({
          candidateId: item.candidateId,
          characters: contentLength(item.text),
          budget: input.candidates[index] ? narrationCharacterBudget(input.candidates[index]!) : null,
          preview: campaignTextPreview(item.text),
        })),
      });
    }
    logCampaign("error", "narration.failed", {
      portraitId: input.portrait.id,
      briefId: input.brief.id,
      angle: input.angle,
      validationErrors,
    });
    return {
      narration: [],
      fullNarration: "",
      mode: "failed",
      degradedReason: "llm_narration_validation_failed",
      attemptCount: 3,
      validationErrors,
    };
  }

  const fallback = buildDeterministicNarration(input);
  logCampaign("warn", "narration.fallback.used", {
    portraitId: input.portrait.id,
    briefId: input.brief.id,
    angle: input.angle,
    reason: writer ? "llm_narration_validation_failed" : "llm_narration_unavailable",
    segments: fallback.map((item) => ({
      candidateId: item.candidateId,
      preview: campaignTextPreview(item.text),
    })),
  });
  return {
    narration: fallback,
    fullNarration: fallback.map((item) => item.text).join(""),
    mode: "deterministic",
    degradedReason: "llm_narration_unavailable",
    attemptCount: 0,
    validationErrors: [],
  };
}
