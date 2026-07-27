import type { CreativeBrief } from "../brief/types";
import type { CampaignCandidate } from "../candidates/types";
import type { VideoPortrait } from "../portrait/types";
import type { VideoSource } from "../types";

export type CampaignNarrationItem = {
  candidateId: string;
  text: string;
};

export type CampaignNarrationInput = {
  candidates: CampaignCandidate[];
  portrait: VideoPortrait;
  brief: CreativeBrief;
  angle: string;
  targetPlatform: VideoSource;
};

export type CampaignNarrationWriterInput = CampaignNarrationInput & {
  correctionReasons: string[];
  clipBudgets: Array<{
    candidateId: string;
    durationMs: number;
    maxChineseChars: number;
  }>;
};

export type CampaignNarrationWriter = (
  input: CampaignNarrationWriterInput,
) => Promise<CampaignNarrationItem[] | null>;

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
];

const RESULT_CLAIMS = /证明|证实|验证|任务完成|完成任务|取得胜利|成功通关|击败|反杀|获胜/;
const PUNCTUATION = /[\s，。！？；：、“”‘’《》（）()【】\[\]…—-]/g;

function normalized(value: string) {
  return value.replace(PUNCTUATION, "").toLowerCase();
}

function contentLength(value: string) {
  return [...value.replace(PUNCTUATION, "")].length;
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
  return Math.max(16, Math.floor(durationSeconds * 6));
}

function compact(value: string, maxLength: number) {
  const text = value.trim().replace(/\s+/g, "");
  if ([...text].length <= maxLength) return text;
  return `${[...text].slice(0, Math.max(1, maxLength - 1)).join("")}…`;
}

function eventExcerpt(value: string, preferredLength: number) {
  const text = value.trim().replace(/\s+/g, "");
  const length = [...text].length;
  return compact(text, Math.min(preferredLength, Math.max(4, length - 1)));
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

export function campaignNarrationCta(portrait: VideoPortrait, brief: CreativeBrief) {
  const configured = brief.cta.trim().replace(/[。！？]+$/g, "");
  if (!configured || /引导.*关注|继续关注相关内容|关注相关内容/.test(configured)) {
    const entity = portrait.contentIdentity.entityName.trim();
    return entity
      ? `想看更多《${compact(entity, 12)}》实机内容，记得关注`
      : "想看更多这类实机内容，记得关注";
  }
  return configured;
}

export function buildDeterministicNarration(input: CampaignNarrationInput): CampaignNarrationItem[] {
  const { candidates, portrait, brief } = input;
  const entity = portrait.contentIdentity.entityName.trim();
  const subject = entity ? `《${compact(entity, 12)}》` : "这段视频";
  const cta = campaignNarrationCta(portrait, brief);

  return candidates.map((candidate, index) => {
    const maxChars = narrationCharacterBudget(candidate);
    const isFirst = index === 0;
    const isLast = index === candidates.length - 1;
    const event = eventExcerpt(candidate.title, isFirst ? 22 : 16);
    let body: string;

    if (isFirst) {
      body = `${subject}没有硬凑高光，${event}先把探索感立住`;
    } else if (isLast) {
      body = `${event}，这一程在高处收住`;
    } else if (candidate.role === "transition") {
      body = `${event}，空间转换让路线更有层次`;
    } else if (candidate.role === "proof") {
      body = `${event}，把这一段的看点落到画面上`;
    } else {
      body = `${event}，这条路线不靠战斗也有代入感`;
    }

    return {
      candidateId: candidate.id,
      text: fitSentence(body, maxChars, isLast ? cta : ""),
    };
  });
}

export function validateCampaignNarration(input: {
  narration: CampaignNarrationItem[];
  candidates: CampaignCandidate[];
  portrait: VideoPortrait;
  brief: CreativeBrief;
}): { ok: true } | { ok: false; reasons: string[] } {
  const reasons: string[] = [];
  const { narration, candidates, brief } = input;

  if (narration.length !== candidates.length) {
    reasons.push("解说段数必须与片段数一致");
    return { ok: false, reasons };
  }

  const hasResultEvidence = candidates.some((candidate) => candidate.role === "proof" || candidate.role === "payoff");
  narration.forEach((item, index) => {
    const candidate = candidates[index];
    if (!candidate || item.candidateId !== candidate.id) {
      reasons.push(`第 ${index + 1} 段没有对应当前片段`);
      return;
    }
    if (!item.text.trim() || !/[\u3400-\u9fff]/.test(item.text)) {
      reasons.push(`第 ${index + 1} 段必须是有效中文`);
    }
    const banned = INTERNAL_STRATEGY_LANGUAGE.find((term) => item.text.includes(term));
    if (banned) reasons.push(`第 ${index + 1} 段包含内部策略语言“${banned}”`);
    if (contentLength(item.text) > narrationCharacterBudget(candidate)) {
      reasons.push(`第 ${index + 1} 段超过片段可承载字数`);
    }
    const text = normalized(item.text);
    for (const source of [candidate.title, candidate.reason]) {
      const copy = normalized(source);
      if (copy.length >= 6 && (text === copy || text.includes(copy))) {
        reasons.push(`第 ${index + 1} 段直接复述了片段说明`);
        break;
      }
    }
  });

  const script = narration.map((item) => item.text).join("");
  if (!hasResultEvidence && RESULT_CLAIMS.test(script)) reasons.push("缺少结果证据却声称结果已发生");
  if (repeatedLongPhrase(narration.map((item) => item.text))) {
    reasons.push("多段解说重复同一抽象表达，必须改用各片段的具体视觉锚点");
  }
  const expectedCta = campaignNarrationCta(input.portrait, brief);
  if (expectedCta && !narration.at(-1)?.text.includes(expectedCta)) {
    reasons.push("结尾没有落实确认的行动引导");
  }

  return reasons.length ? { ok: false, reasons: [...new Set(reasons)] } : { ok: true };
}

export async function generateCampaignNarration(
  input: CampaignNarrationInput,
  writer?: CampaignNarrationWriter,
): Promise<{ narration: CampaignNarrationItem[]; mode: "llm" | "deterministic"; degradedReason?: string }> {
  if (writer) {
    let correctionReasons: string[] = [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const narration = await writer({
        ...input,
        correctionReasons,
        clipBudgets: input.candidates.map((candidate) => ({
          candidateId: candidate.id,
          durationMs: candidate.endMs - candidate.startMs,
          maxChineseChars: narrationCharacterBudget(candidate),
        })),
      }).catch(() => null);
      if (!narration) {
        correctionReasons = ["模型未返回可解析的解说"];
        continue;
      }
      const validation = validateCampaignNarration({
        narration,
        candidates: input.candidates,
        portrait: input.portrait,
        brief: input.brief,
      });
      if (validation.ok) return { narration, mode: "llm" };
      correctionReasons = validation.reasons;
    }
  }

  return {
    narration: buildDeterministicNarration(input),
    mode: "deterministic",
    degradedReason: writer ? "llm_narration_validation_failed" : "llm_narration_unavailable",
  };
}
