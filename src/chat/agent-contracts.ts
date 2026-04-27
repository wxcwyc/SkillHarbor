import type { ChatAgentType } from "./intent-schema";
import type { LoadedProjectSkill } from "./types";

export type ChildAgentContract = {
  agentType: ChatAgentType;
  targetId: string;
  role: string;
  requiredSlots: string[];
  outputKinds: string[];
  allowedTools: string[];
  routingHints: string[];
  handoffMode: "direct" | "skill";
};

export type ChildAgentContractSummary = Pick<
  ChildAgentContract,
  | "agentType"
  | "targetId"
  | "requiredSlots"
  | "outputKinds"
  | "allowedTools"
  | "handoffMode"
  | "routingHints"
>;

export function buildChildAgentContract(
  params:
    | {
        agentType: Exclude<ChatAgentType, "skill_task">;
      }
    | {
        agentType: "skill_task";
        skill: Pick<LoadedProjectSkill, "id" | "name" | "description" | "requiresTools">;
      }
): ChildAgentContract {
  switch (params.agentType) {
    case "browser_crawl":
      return {
        agentType: "browser_crawl",
        targetId: "browser_crawl",
        role: "Analyze a seed page, ask clarifying questions, and run a bounded public crawl.",
        requiredSlots: ["seedUrl"],
        outputKinds: ["report", "table", "json"],
        allowedTools: ["browser.extract", "browser.crawl"],
        routingHints: ["多页面", "子链接", "分页", "列表页", "批量"],
        handoffMode: "direct"
      };
    case "browser_extract":
      return {
        agentType: "browser_extract",
        targetId: "browser_extract",
        role: "Extract and summarize a single public webpage.",
        requiredSlots: ["url"],
        outputKinds: ["report"],
        allowedTools: ["browser.extract"],
        routingHints: ["链接页面", "单页", "页面总结", "网页摘要", "网页正文"],
        handoffMode: "direct"
      };
    case "report":
      return {
        agentType: "report",
        targetId: "report",
        role: "Generate a structured markdown report from the user's topic.",
        requiredSlots: [],
        outputKinds: ["report"],
        allowedTools: ["llm.report"],
        routingHints: ["报告", "研判", "分析文档", "研究报告"],
        handoffMode: "direct"
      };
    case "chat":
      return {
        agentType: "chat",
        targetId: "chat",
        role: "Answer generic conversation requests.",
        requiredSlots: [],
        outputKinds: ["chat"],
        allowedTools: ["llm.chat"],
        routingHints: ["解释", "聊聊", "介绍", "是什么"],
        handoffMode: "direct"
      };
    case "skill_task":
      return {
        agentType: "skill_task",
        targetId: params.skill.id,
        role: params.skill.description || `Execute skill ${params.skill.name}.`,
        requiredSlots: [],
        outputKinds: ["chat", "report", "list", "table"],
        allowedTools: params.skill.requiresTools,
        routingHints: [params.skill.id, params.skill.name],
        handoffMode: "skill"
      };
  }
}

export function summarizeChildAgentContract(contract: ChildAgentContract): ChildAgentContractSummary {
  return {
    agentType: contract.agentType,
    targetId: contract.targetId,
    requiredSlots: contract.requiredSlots,
    outputKinds: contract.outputKinds,
    allowedTools: contract.allowedTools,
    routingHints: contract.routingHints,
    handoffMode: contract.handoffMode
  };
}
