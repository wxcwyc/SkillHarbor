import { buildItemDetailPrompt, buildSummaryPrompt } from "./prompts";

export type SummaryInput = {
  title: string;
  source: string;
  description: string;
};

export type SummaryOutput = {
  summary: string;
  useCases: string[];
  recommendationReason: string;
  prompt: string;
};

export type ItemDetailInput = {
  title: string;
  source: string;
  description: string;
  quickStartCandidates: string[];
};

export type ItemDetailOutput = {
  valueProposition: string;
  projectIdeas: string[];
  reasonsToWatch: string[];
  bestFor: string[];
  quickStart: string[];
  prompt: string;
};

export function buildChineseSummary(input: SummaryInput): SummaryOutput {
  const prompt = buildSummaryPrompt(input);

  return {
    summary: `${input.title} 是一个来自 ${input.source} 的候选项，适合用来快速了解相关能力。`,
    useCases: [
      `用于研究 ${input.title} 的实际适用场景`,
      `用于筛选是否值得进一步收藏或测试`
    ],
    recommendationReason: `因为它与查询意图相关，并且包含 ${input.description.toLowerCase().includes("codex") ? "codex" : "关键信息"}。`,
    prompt
  };
}

export function buildChineseItemDetail(input: ItemDetailInput): ItemDetailOutput {
  const prompt = buildItemDetailPrompt(input);
  const quickStart = input.quickStartCandidates.filter(Boolean).slice(0, 4);

  return {
    valueProposition: `${input.title} 更像一个可直接拿来验证方向的能力底座，而不是只适合围观的仓库。`,
    projectIdeas: [
      `围绕 ${input.title} 包一层更贴近你业务的自动化工具或控制台。`,
      `把 ${input.title} 接进现有研发流程，替掉一部分重复验证和手工编排。`,
      `基于 ${input.title} 做成更易上手的内部模板、脚手架或演示产品。`
    ],
    reasonsToWatch: [
      "它已经不是停留在概念图上的项目，而是能直接试装、试跑、试改造。",
      "如果你正想判断这类能力能不能落地，它能帮你少走很多前期验证弯路。",
      "对需要快速做原型的人来说，这类仓库往往比一篇长文章更有参考价值。"
    ],
    bestFor: [
      "正在寻找更高杠杆工具的独立开发者或小团队",
      "想快速评估开源项目是否值得引入的工程负责人"
    ],
    quickStart:
      quickStart.length > 0
        ? quickStart
        : ["先打开 README，看项目目标、安装方式和最小示例是否贴近你的场景。"],
    prompt
  };
}
