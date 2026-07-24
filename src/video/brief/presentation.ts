const FOCUS_LABELS: Record<string, string> = {
  action: "关键过程",
  background: "环境展示",
  conflict: "冲突推进",
  context: "背景信息",
  emotion: "情绪张力",
  environment: "场景氛围",
  hook: "开场吸引",
  payoff: "结果呈现",
  proof: "事实证明",
  setup: "内容建立",
  skill: "操作技巧",
  transition: "空间转换",
  turning_point: "关键转折",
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
  direct: "通用渠道",
  local: "本地输出",
  unknown: "待定渠道",
};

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
