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
    evidencePriority: number;
    score: number;
    directTerms: string[];
    supportingTerms: string[];
  } = {
    contentType: "unknown",
    evidencePriority: 0,
    score: 0,
    directTerms: [],
    supportingTerms: [],
  };

  for (const entry of KEYWORDS) {
    const directTerms = entry.terms.filter((term) => directEvidence.includes(term.toLowerCase()));
    const supportingTerms = entry.terms.filter((term) => supportingContext.includes(term.toLowerCase()));
    const directIsSufficient = entry.contentType === "short_drama"
      ? directTerms.length >= 2
      : directTerms.length > 0;
    const supportingIsSufficient = entry.contentType === "short_drama"
      ? supportingTerms.length >= 2
      : supportingTerms.length > 0;
    const evidencePriority = directIsSufficient ? 2 : supportingIsSufficient ? 1 : 0;
    const score = evidencePriority > 0 ? directTerms.length + supportingTerms.length * 0.5 : 0;
    const isBetter = evidencePriority > best.evidencePriority ||
      (evidencePriority === best.evidencePriority && directTerms.length > best.directTerms.length) ||
      (
        evidencePriority === best.evidencePriority &&
        directTerms.length === best.directTerms.length &&
        score > best.score
      );
    if (isBetter) {
      best = { contentType: entry.contentType, evidencePriority, score, directTerms, supportingTerms };
    }
  }

  const profile = resolveContentProfile(best.contentType);
  return {
    contentType: best.contentType,
    confidence: best.score > 0 ? Math.min(0.95, 0.45 + best.score * 0.15) : 0.1,
    selectedProfileId: profile?.id,
    reasons: [
      ...best.directTerms.map((term) => `视频证据命中关键词：${term}`),
      ...best.supportingTerms.map((term) => `补充资料命中关键词：${term}`),
    ],
  };
}
