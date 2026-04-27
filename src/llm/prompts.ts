export function buildSummaryPrompt(input: {
  title: string;
  source: string;
  description: string;
}) {
  return `请用中文总结 ${input.title}（来源：${input.source}）。原始描述：${input.description}`;
}

export function buildItemDetailPrompt(input: {
  title: string;
  source: string;
  description: string;
  quickStartCandidates: string[];
}) {
  return [
    `请根据以下原始材料，用中文提炼 ${input.title}（来源：${input.source}）的价值。`,
    "返回 JSON，字段必须是：valueProposition, projectIdeas, reasonsToWatch, bestFor, quickStart。",
    "要求：",
    "- valueProposition: 1 句，先讲它能带来什么结果，要像产品价值陈述，不要空话。",
    "- projectIdeas: 3 到 5 条，写清楚基于它能做出的项目或产品方向。",
    "- reasonsToWatch: 3 条短句，每条都要像“值得点开继续看”的理由，简洁、生动、可略带画面感，但不能编造。",
    "- bestFor: 2 到 4 条，指出适合什么人或团队。",
    "- quickStart: 2 到 4 条，优先使用给定的 quickStartCandidates，必要时再补充。",
    "- 必须尽量利用 README、root files、key files 里的事实来判断，不要复述“候选项”“快速了解相关能力”这类空话。",
    "- 如果信息不足，宁可保守地说清楚已知用途，也不要编造不存在的能力。",
    `quickStartCandidates: ${JSON.stringify(input.quickStartCandidates)}`,
    `原始材料：${input.description}`
  ].join("\n");
}

export function buildRerankPrompt(query: string) {
  return `请根据中文查询进行重排：${query}`;
}
