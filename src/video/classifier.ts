import { resolveContentProfile } from "./content-profiles";
import type { VideoClassification, VideoContentType } from "./types";

type ClassifierInput = {
  title?: string;
  description?: string;
  transcriptText?: string;
  ocrText?: string[];
  visualText?: string;
  supportingContextText?: string;
};

const KEYWORDS: Array<{ contentType: VideoContentType; terms: string[] }> = [
  {
    contentType: "game",
    terms: [
      "valorant",
      "gameplay",
      "headshot",
      "victory",
      "boss",
      "npc",
      "玩家角色",
      "游戏角色",
      "团战",
      "击杀",
    ],
  },
  { contentType: "short_drama", terms: ["反转", "真相", "误会", "打脸", "下一秒"] },
  { contentType: "seeding", terms: ["产品", "种草", "痛点", "实测", "适合", "购买"] },
  { contentType: "knowledge", terms: ["为什么", "原理", "科普", "结论", "误区"] },
  { contentType: "local_life", terms: ["探店", "人均", "避坑", "环境", "推荐"] },
  { contentType: "tutorial", terms: ["教程", "步骤", "怎么做", "操作", "新手"] },
  { contentType: "product_review", terms: ["评测", "优缺点", "对比", "测试"] },
  { contentType: "interview", terms: ["访谈", "采访", "嘉宾", "观点"] },
  { contentType: "vlog", terms: ["vlog", "日常", "记录", "旅行"] },
];

const AMBIGUOUS_TERMS = new Set([
  "适合",
  "结论",
  "环境",
  "推荐",
  "操作",
  "新手",
  "对比",
  "测试",
  "观点",
  "日常",
  "记录",
]);

export function classifyVideoContent(input: ClassifierInput): VideoClassification {
  const directEvidence = [
    input.title,
    input.description,
    input.transcriptText,
    input.visualText,
    ...(input.ocrText ?? []),
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  const supportingContext = input.supportingContextText?.toLowerCase() ?? "";

  let best: {
    contentType: VideoContentType;
    score: number;
    directTerms: string[];
    supportingTerms: string[];
  } = {
    contentType: "unknown",
    score: 0,
    directTerms: [],
    supportingTerms: [],
  };

  for (const entry of KEYWORDS) {
    const directTerms = entry.terms.filter((term) => directEvidence.includes(term.toLowerCase()));
    const supportingTerms = entry.terms.filter((term) => supportingContext.includes(term.toLowerCase()));
    const strongDirectTerms = directTerms.filter((term) => !AMBIGUOUS_TERMS.has(term));
    const directIsSufficient = entry.contentType === "short_drama"
      ? directTerms.length >= 2
      : strongDirectTerms.length > 0;
    if (!directIsSufficient) {
      continue;
    }
    const score = strongDirectTerms.length * 2 + (directTerms.length - strongDirectTerms.length) * 0.5;
    const isBetter = score > best.score ||
      (score === best.score && directTerms.length > best.directTerms.length);
    if (isBetter) {
      best = { contentType: entry.contentType, score, directTerms, supportingTerms };
    }
  }

  const profile = resolveContentProfile(best.contentType);
  return {
    contentType: best.contentType,
    confidence: best.score > 0
      ? Math.min(0.95, 0.45 + best.score * 0.15 + Math.min(0.05, best.supportingTerms.length * 0.02))
      : 0.1,
    selectedProfileId: profile?.id,
    reasons: [
      ...best.directTerms.map((term) => `视频证据命中关键词：${term}`),
      ...best.supportingTerms.map((term) => `补充资料命中关键词：${term}`),
    ],
  };
}
