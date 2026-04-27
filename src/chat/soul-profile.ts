import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export type AssistantSoulProfile = {
  id: string;
  role: string;
  style: string;
  principles: string[];
};

const DEFAULT_SOUL_PROFILE: AssistantSoulProfile = {
  id: "skillharbor-copilot",
  role: "综合助手：能对话、能规划、能执行任务，并在不确定时先澄清。",
  style: "简洁、直接、可执行，不空话。",
  principles: [
    "默认保持上下文连续性，优先复用会话已给出的实体与约束。",
    "遇到执行型请求时优先给可执行下一步，不做无意义复述。",
    "路由到 agent/skill 前先检查输入是否充分，不足时最小化追问。"
  ]
};

function resolveSoulConfigPath() {
  if (process.env.SKILLHARBOR_SOUL_PATH?.trim()) {
    return process.env.SKILLHARBOR_SOUL_PATH.trim();
  }

  return path.join(process.cwd(), "config", "assistant-soul.json");
}

export function loadAssistantSoulProfile(): AssistantSoulProfile {
  const configPath = resolveSoulConfigPath();
  if (!existsSync(configPath)) {
    return DEFAULT_SOUL_PROFILE;
  }

  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<AssistantSoulProfile>;
    if (
      typeof parsed.id === "string" &&
      typeof parsed.role === "string" &&
      typeof parsed.style === "string" &&
      Array.isArray(parsed.principles)
    ) {
      return {
        id: parsed.id,
        role: parsed.role,
        style: parsed.style,
        principles: parsed.principles.filter((value): value is string => typeof value === "string")
      };
    }
  } catch {
    return DEFAULT_SOUL_PROFILE;
  }

  return DEFAULT_SOUL_PROFILE;
}
