import { resolveContentProfile } from "./content-profiles";
import type { VideoClassification, VideoContentType } from "./types";

type ClassifierInput = {
  title?: string;
  description?: string;
  transcriptText?: string;
  ocrText?: string[];
};

const KEYWORDS: Array<{ contentType: VideoContentType; terms: string[] }> = [
  { contentType: "game", terms: ["valorant", "headshot", "victory", "boss", "团战", "击杀"] },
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
  const haystack = [
    input.title,
    input.description,
    input.transcriptText,
    ...(input.ocrText ?? []),
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();

  let best: { contentType: VideoContentType; score: number; terms: string[] } = {
    contentType: "unknown",
    score: 0,
    terms: [],
  };

  for (const entry of KEYWORDS) {
    const matched = entry.terms.filter((term) => haystack.includes(term.toLowerCase()));
    if (matched.length > best.score) {
      best = { contentType: entry.contentType, score: matched.length, terms: matched };
    }
  }

  const profile = resolveContentProfile(best.contentType);
  return {
    contentType: best.contentType,
    confidence: best.score > 0 ? Math.min(0.95, 0.45 + best.score * 0.15) : 0.1,
    selectedProfileId: profile?.id,
    reasons: best.terms.map((term) => `matched keyword: ${term}`),
  };
}
