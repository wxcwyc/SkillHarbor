import type { VideoObjective, VideoSource } from "../types";

const FOCUS_LABELS: Record<string, string> = {
  action: "过程推进",
  background: "环境展示",
  conflict: "冲突与问题",
  context: "必要背景",
  emotion: "情绪体验",
  environment: "环境与世界观",
  hook: "开场吸引力",
  payoff: "结果或收尾",
  proof: "事实或效果",
  setup: "背景建立",
  skill: "操作与技巧",
  transition: "场景切换",
  turning_point: "关键变化",
};

export const OBJECTIVE_LABELS: Record<string, string> = {
  growth: "涨粉引流",
  conversion: "转化成交",
  seeding: "种草推荐",
  education: "知识传递",
  entertainment: "娱乐传播",
  brand: "品牌认知",
};

export const PLATFORM_LABELS: Record<string, string> = {
  youtube: "YouTube",
  bilibili: "B站",
  tiktok: "TikTok",
  douyin: "抖音",
  xiaohongshu: "小红书",
  shipinhao: "视频号",
  direct: "通用渠道",
  local: "本地输出",
  unknown: "待定渠道",
};

const CHANNEL_OPERATION_STRATEGIES: Record<VideoSource, string> = {
  douyin: "前段快速给出具体看点，围绕同一内容角度持续增加信息，结尾自然引导关注后续同类内容；避免空泛喊话和脱离事实的高光包装。",
  tiktok: "快速建立明确的内容看点，保持短句和清晰节奏，围绕同一体验持续推进观点，结尾采用轻量互动或关注引导。",
  xiaohongshu: "先给出具体发现，中段解释可收藏的观察或体验，保持真实克制并降低营销感，结尾自然引导收藏或讨论。",
  shipinhao: "开场直接说明内容价值，表达清晰可信并兼顾熟人传播语境，结尾自然引导关注。",
  youtube: "开场明确观看收益，中段用完整信息展开观点，兼顾信息密度和叙事连贯，结尾引导订阅或观看后续内容。",
  bilibili: "尊重受众对内容细节和事实依据的要求，用具体观察持续推进，允许适度专业表达，结尾自然引导讨论或关注。",
  direct: "开场说明具体观看价值，中段围绕已确认信息推进内容观点，结尾执行指定行动引导。",
  local: "开场说明具体观看价值，中段围绕已确认信息推进内容观点，结尾执行指定行动引导。",
  unknown: "开场说明具体观看价值，中段围绕已确认信息推进内容观点，结尾执行指定行动引导。",
};

const OBJECTIVE_OPERATION_STRATEGIES: Record<VideoObjective, string> = {
  growth: "持续提供目标受众愿意追看的明确价值，强化账号内容定位和后续内容期待，推动关注或订阅。",
  conversion: "降低目标用户的购买疑虑，明确产品价值、适用条件和当前行动理由，推动进入商品页、咨询、领取权益或完成购买。",
  seeding: "从真实使用场景、适用人群和差异化价值建立兴趣，减少营销感，推动收藏、搜索或进一步了解。",
  education: "先明确观众要解决的问题，再给出准确、易记、可执行的信息，推动收藏并继续学习。",
  entertainment: "快速建立情绪或冲突期待，持续提供变化和回报，推动看完、互动和分享。",
  brand: "清楚传达品牌定位、核心价值和差异化认知，让目标受众形成稳定、可信的记忆。",
};

function platformAction(value: string) {
  if (value === "youtube") return "订阅频道";
  if (value === "bilibili") return "关注并追更";
  return "关注我";
}

export function channelOperationStrategy(value: string, objective: VideoObjective | string = "growth") {
  const channel = PLATFORM_LABELS[value] ?? PLATFORM_LABELS.unknown;
  const objectiveStrategy = OBJECTIVE_OPERATION_STRATEGIES[objective as VideoObjective] ?? OBJECTIVE_OPERATION_STRATEGIES.growth;
  const channelStrategy = CHANNEL_OPERATION_STRATEGIES[value as VideoSource] ?? CHANNEL_OPERATION_STRATEGIES.unknown;
  return `${objectiveStrategy}${channel}表达要求：${channelStrategy}`;
}

export function defaultOperationCta(value: string, objective: VideoObjective | string, entityName = "") {
  if (objective === "conversion") {
    return "符合这些需求的，可以进入商品页查看当前规格和价格";
  }
  const action = platformAction(value);
  const entity = entityName.trim();
  if (objective === "seeding") return `${action}，继续看更多真实体验和适用建议`;
  if (objective === "education") return `${action}，继续学习更多实用内容`;
  if (objective === "entertainment") return `${action}，继续看更多精彩内容`;
  if (objective === "brand") return `${action}，继续了解更多品牌内容`;
  return entity ? `${action}，继续看更多《${entity}》内容` : `${action}，继续看更多相关内容`;
}

export function creativeFocusLabel(value: string) {
  const normalized = value.trim();
  if (!normalized) return "";
  return FOCUS_LABELS[normalized] ?? normalized
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function objectiveLabel(value: string) {
  return OBJECTIVE_LABELS[value] ?? value;
}

export function platformLabel(value: string) {
  return PLATFORM_LABELS[value] ?? value;
}
