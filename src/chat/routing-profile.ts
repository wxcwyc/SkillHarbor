import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export type AssistantRoutingRule = {
  target: "chat" | "browser_extract" | "browser_crawl" | "report" | "skill_task";
  when: string;
  avoid?: string;
};

export type AssistantRoutingProfile = {
  id: string;
  notes: string[];
  rules: AssistantRoutingRule[];
};

const DEFAULT_ROUTING_PROFILE: AssistantRoutingProfile = {
  id: "skillharbor-routing",
  notes: [
    "优先继承会话上下文，不重复索要已给实体（链接、仓库、页面）。",
    "输入不完整时先最小化追问，再执行。",
    "保持 agent 与 skill 边界明确，避免单一硬编码路径。"
  ],
  rules: [
    {
      target: "browser_crawl",
      when: "用户需要多页面/列表/批量抓取并结构化输出。"
    },
    {
      target: "browser_extract",
      when: "用户需要单个公开页面提取或打开某个候选链接。"
    },
    {
      target: "report",
      when: "用户明确要求分析报告、研究报告或长文结构化输出。"
    },
    {
      target: "skill_task",
      when: "请求与某个项目 skill 的能力边界高度吻合。"
    },
    {
      target: "chat",
      when: "用户在讨论方案、比较取舍、解释原因。",
      avoid: "除非用户明确要求执行，否则不要强制切 execution。"
    }
  ]
};

function resolveRoutingConfigPath() {
  if (process.env.SKILLHARBOR_ROUTING_PATH?.trim()) {
    return process.env.SKILLHARBOR_ROUTING_PATH.trim();
  }

  return path.join(process.cwd(), "config", "assistant-routing.json");
}

export function loadAssistantRoutingProfile(): AssistantRoutingProfile {
  const configPath = resolveRoutingConfigPath();
  if (!existsSync(configPath)) {
    return DEFAULT_ROUTING_PROFILE;
  }

  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<AssistantRoutingProfile>;
    if (
      typeof parsed.id === "string" &&
      Array.isArray(parsed.notes) &&
      Array.isArray(parsed.rules)
    ) {
      const rules = parsed.rules
        .filter((rule): rule is AssistantRoutingRule =>
          Boolean(
            rule &&
            typeof rule.target === "string" &&
            typeof rule.when === "string" &&
            (rule.avoid === undefined || typeof rule.avoid === "string")
          )
        )
        .filter((rule) =>
          rule.target === "chat" ||
          rule.target === "browser_extract" ||
          rule.target === "browser_crawl" ||
          rule.target === "report" ||
          rule.target === "skill_task"
        );

      if (rules.length > 0) {
        return {
          id: parsed.id,
          notes: parsed.notes.filter((note): note is string => typeof note === "string"),
          rules
        };
      }
    }
  } catch {
    return DEFAULT_ROUTING_PROFILE;
  }

  return DEFAULT_ROUTING_PROFILE;
}
