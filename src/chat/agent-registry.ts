import { analyzeSeedPage } from "../browser/crawl";
import type { CrawlRunResult } from "../browser/crawl-types";
import type { BrowserExtractResult } from "../browser/types";
import { buildChildAgentContract, type ChildAgentContract } from "./agent-contracts";
import { buildCrawlPlanFromAnswers, buildSeedCrawlQuestions } from "./browser-crawl-planner";
import type { IntentAnalysis, PendingTaskState } from "./intent-schema";
import type { ChatTurnContext, ChatTurnResult, LoadedProjectSkill, ProjectSkillSummary } from "./types";

export type ChatAgentDefinition = {
  type: "chat" | "browser_extract" | "browser_crawl" | "report" | "skill_task";
  description: string;
};

export type AgentHandoff = {
  agentType: ChatAgentDefinition["type"];
  targetId: string;
  contract: ChildAgentContract;
  intent: IntentAnalysis;
  loadedSkill?: LoadedProjectSkill;
};

export type AgentExecutionDeps = {
  reply: (message: string, options?: { onDelta?: (delta: string) => void }) => Promise<string>;
  writeReport: (topic: string, options?: { onDelta?: (delta: string) => void }) => Promise<{
    title: string;
    content: string;
  }>;
  collectHotVideos: () => Promise<{
    title: string;
    items: Array<{
      title: string;
      source: string;
      href: string;
      summary: string;
    }>;
  }>;
  extractPublicPage: (url: string) => Promise<BrowserExtractResult>;
  crawlSite: (plan: ReturnType<typeof buildCrawlPlanFromAnswers>) => Promise<CrawlRunResult>;
  runSkill: (
    message: string,
    skill: LoadedProjectSkill,
    options?: { onDelta?: (delta: string) => void }
  ) => Promise<string>;
  listSkills: () => Promise<ProjectSkillSummary[]>;
};

function buildTopicFromMessage(message: string) {
  return message
    .replace(/请|帮我|帮忙|写一篇|写个|写一份|关于|的分析报告|研究报告|分析报告|报告/gi, "")
    .trim();
}

function buildBrowserExtractMarkdown(result: BrowserExtractResult) {
  const lines = [
    `# ${result.title || "网页抓取结果"}`,
    "",
    `- Requested URL: ${result.requestedUrl}`,
    `- Final URL: ${result.finalUrl}`,
    "",
    "## Summary",
    "",
    result.summary || "No summary",
    "",
    "## Content",
    "",
    result.content || "No content"
  ];

  if (result.links.length > 0) {
    lines.push("", "## Links", "");
    for (const link of result.links.slice(0, 10)) {
      lines.push(`- [${link.text || link.href}](${link.href})`);
    }
  }

  return lines.join("\n");
}

function buildSeedAnalysisMarkdown(result: BrowserExtractResult) {
  const analysis = analyzeSeedPage(result);
  const lines = [
    `# ${result.title || "入口页分析"}`,
    "",
    `- Seed URL: ${analysis.seedUrl}`,
    `- Summary: ${analysis.summary || "No summary"}`,
    "",
    "## Link Groups",
    ""
  ];

  if (analysis.linkGroups.length === 0) {
    lines.push("- 未发现可继续跟进的同域链接簇");
  } else {
    for (const group of analysis.linkGroups.slice(0, 5)) {
      lines.push(`- ${group.hrefPattern}: ${group.count} links`);
    }
  }

  return lines.join("\n");
}

function toPendingTask(intent: IntentAnalysis): PendingTaskState {
  return {
    ...intent,
    status: intent.missingSlots.length > 0 || intent.needsClarification ? "collecting" : "ready"
  };
}

function toCrawlArtifact(result: CrawlRunResult) {
  if (result.export.format === "json") {
    return {
      kind: "report" as const,
      title: "多页面抓取结果",
      format: "json" as const,
      content: result.export.content
    };
  }

  return {
    kind: "table" as const,
    title: "多页面抓取结果",
    columns: result.export.columns ?? [],
    rows: result.export.rows ?? []
  };
}

export function createChatAgentRegistry() {
  const agents: ChatAgentDefinition[] = [
    {
      type: "chat",
      description: "普通对话与兜底回复"
    },
    {
      type: "browser_extract",
      description: "单页浏览器抽取"
    },
    {
      type: "browser_crawl",
      description: "入口页分析与多页面 crawl"
    },
    {
      type: "report",
      description: "报告生成"
    },
    {
      type: "skill_task",
      description: "skill 驱动的固定子 agent"
    }
  ];

  return {
    list: () => agents,
    get: (type: ChatAgentDefinition["type"]) => agents.find((agent) => agent.type === type)
  };
}

export function createAgentHandoff(params: {
  intent: IntentAnalysis;
  loadedSkill?: LoadedProjectSkill;
}): AgentHandoff {
  const contract =
    params.intent.agent === "skill_task"
      ? buildChildAgentContract({
          agentType: "skill_task",
          skill:
            params.loadedSkill ??
            ({
              id: params.intent.matchedSkillId ?? params.intent.taskType,
              name: params.intent.matchedSkillId ?? params.intent.taskType,
              description: params.intent.summary,
              requiresTools: []
            } satisfies Pick<LoadedProjectSkill, "id" | "name" | "description" | "requiresTools">)
        })
      : buildChildAgentContract({
          agentType: params.intent.agent
        });

  return {
    agentType: contract.agentType,
    targetId: contract.targetId,
    contract,
    intent: params.intent,
    loadedSkill: params.loadedSkill
  };
}

export async function executeAgentTask(params: {
  message: string;
  intent?: IntentAnalysis;
  loadedSkill?: LoadedProjectSkill;
  handoff?: AgentHandoff;
  context?: ChatTurnContext;
  onDelta?: (delta: string) => void;
  deps: AgentExecutionDeps;
}): Promise<ChatTurnResult | null> {
  const handoff =
    params.handoff ??
    (params.intent
      ? createAgentHandoff({
          intent: params.intent,
          loadedSkill: params.loadedSkill
        })
      : null);

  if (!handoff) {
    throw new Error("executeAgentTask requires either handoff or intent");
  }

  const { message, context, deps } = params;
  const { intent, loadedSkill } = handoff;
  const pendingBrowserCrawl = context?.browserCrawl;

  if (handoff.agentType === "browser_crawl" && pendingBrowserCrawl) {
    const crawlPlan = buildCrawlPlanFromAnswers(pendingBrowserCrawl.analysis, message);
    const crawlResult = await deps.crawlSite(crawlPlan);

    return {
      mode: "action",
      action: "browser_crawl",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: ["读取已确认的抓取范围", "执行受控多页面 crawl", "输出结构化结果"],
      reply: `已完成多页面抓取，共整理 ${crawlResult.rows.length} 条结果。`,
      artifact: toCrawlArtifact(crawlResult),
      nextContext: null
    };
  }

  if (handoff.agentType === "browser_crawl" && typeof intent.slots.seedUrl === "string") {
    const extracted = await deps.extractPublicPage(intent.slots.seedUrl);
    const analysis = analyzeSeedPage(extracted);
    const questions = buildSeedCrawlQuestions(analysis);

    return {
      mode: "action",
      action: "browser_crawl",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: ["抓取入口页", "分析页面正文和子链接结构", "等待你确认抓取范围与输出格式"],
      reply: `我已经分析完入口页，先确认这三点：1. ${questions[0]} 2. ${questions[1]} 3. ${questions[2]}`,
      artifact: {
        kind: "report",
        title: extracted.title || "入口页分析",
        format: "markdown",
        content: buildSeedAnalysisMarkdown(extracted)
      },
      nextContext: {
        pendingTask: toPendingTask(intent),
        browserCrawl: {
          seedUrl: analysis.seedUrl,
          analysis
        }
      }
    };
  }

  if (handoff.agentType === "browser_extract" && typeof intent.slots.url === "string") {
    const extracted = await deps.extractPublicPage(intent.slots.url);

    return {
      mode: "action",
      action: "browser_extract",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: ["识别公开网页抓取请求", "调用 Lightpanda 浏览器提取服务", "返回结构化页面摘要"],
      reply: `已抓取网页“${extracted.title || extracted.finalUrl}”并整理出关键信息。`,
      artifact: {
        kind: "report",
        title: extracted.title || "网页抓取结果",
        format: "markdown",
        content: buildBrowserExtractMarkdown(extracted)
      },
      nextContext: {
        ...(context ?? {}),
        openedPage: {
          title: extracted.title || extracted.finalUrl,
          url: extracted.finalUrl,
          summary: extracted.summary,
          content: extracted.content
        },
        pendingAction: undefined
      }
    };
  }

  if (handoff.agentType === "report") {
    const topic = buildTopicFromMessage(message) || "主题";
    const report = await deps.writeReport(topic, {
      onDelta: params.onDelta
    });

    return {
      mode: "action",
      action: "write_report",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: ["提炼报告主题", "组织论点与结构", "输出 Markdown 报告"],
      reply: `已为你生成一份关于“${topic}”的报告草稿。`,
      artifact: {
        kind: "report",
        title: report.title,
        format: "markdown",
        content: report.content
      }
    };
  }

  if (handoff.agentType === "skill_task" && handoff.targetId === "hot-videos") {
    const list = await deps.collectHotVideos();

    return {
      mode: "action",
      action: "hot_videos",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: ["识别为热视频查询", "调用热视频 skill", "整理成结果列表"],
      reply: `已为你整理一份“${list.title}”结果。`,
      artifact: {
        kind: "list",
        title: list.title,
        items: list.items
      }
    };
  }

  if (handoff.agentType === "skill_task" && handoff.targetId === "find-skills" && loadedSkill?.id === "find-skills") {
    const skills = await deps.listSkills();

    return {
      mode: "action",
      action: "skill",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: ["扫描项目技能目录", "整理可用技能清单", "返回系统层与业务层能力"],
      reply: `当前已发现 ${skills.length} 个项目技能，下面是可直接路由的能力清单。`,
      skill: {
        id: loadedSkill.id,
        name: loadedSkill.name,
        layer: loadedSkill.layer
      },
      artifact: {
        kind: "list",
        title: "当前可用技能",
        items: skills.map((skill) => ({
          title: skill.id,
          source: skill.layer,
          href: skill.path ?? "",
          summary: skill.description || "No description"
        }))
      }
    };
  }

  if (handoff.agentType === "skill_task" && loadedSkill) {
    const reply = await deps.runSkill(message, loadedSkill, {
      onDelta: params.onDelta
    });

    return {
      mode: "action",
      action: "skill",
      riskLevel: loadedSkill.riskLevel,
      requiresConfirmation: false,
      plan: ["匹配项目技能", `按需加载 ${loadedSkill.name}`, "根据技能说明生成结果"],
      reply,
      skill: {
        id: loadedSkill.id,
        name: loadedSkill.name,
        layer: loadedSkill.layer
      }
    };
  }

  if (handoff.agentType === "chat") {
    const reply = await deps.reply(message, {
      onDelta: params.onDelta
    });

    return {
      mode: "chat",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: ["理解你的问题", "选择直接对话模式", "生成简洁回复"],
      reply
    };
  }

  return null;
}
