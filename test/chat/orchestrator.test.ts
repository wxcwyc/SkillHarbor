import path from "node:path";

import { describe, expect, test, vi } from "vitest";

import { runChatTurn } from "../../src/chat/orchestrator";
import { createInMemorySessionReferenceStore } from "../../src/chat/session-reference-store";
import { loadProjectSkills, loadSkillInstructions } from "../../src/chat/skill-loader";
import type { ChatTurnContext } from "../../src/chat/types";

async function createRealProjectSkillRegistry() {
  const skills = await loadProjectSkills({
    rootDir: path.resolve(process.cwd(), "skills")
  });

  return {
    async match(message: string) {
      if (message.includes("分析报告")) {
        return skills.find((skill) => skill.id === "write-report");
      }

      if (message.includes("最火的视频") || message.includes("热门视频") || message.includes("热视频")) {
        return skills.find((skill) => skill.id === "hot-videos");
      }

      return undefined;
    },
    async list() {
      return skills;
    },
    async getById(id: string) {
      const skill = skills.find((entry) => entry.id === id);
      return skill ? loadSkillInstructions(skill) : undefined;
    }
  };
}

describe("chat orchestrator", () => {
  test("lists available skills for skill discovery prompts", async () => {
    const result = await runChatTurn(
      {
        message: "现在有哪些 skill 可以用"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        skillRegistry: {
          async match() {
            return {
              id: "find-skills",
              name: "find-skills",
              description: "List project skills",
              layer: "system",
              triggers: ["skill"],
              path: "/tmp/skills/system/find-skills/SKILL.md",
              directory: "/tmp/skills/system/find-skills",
              resources: [],
              riskLevel: "low",
              requiresTools: [],
              metadata: {}
            };
          },
          async list() {
            return [
              {
                id: "find-skills",
                name: "find-skills",
                description: "List project skills",
                layer: "system",
                triggers: ["skill"],
                path: "/tmp/skills/system/find-skills/SKILL.md",
                directory: "/tmp/skills/system/find-skills",
                resources: [],
                riskLevel: "low",
                requiresTools: [],
                metadata: {}
              },
              {
                id: "hot-videos",
                name: "hot-videos",
                description: "Collect hot videos",
                layer: "business",
                triggers: ["最火的视频"],
                path: "/tmp/skills/business/hot-videos/SKILL.md",
                directory: "/tmp/skills/business/hot-videos",
                resources: [],
                riskLevel: "low",
                requiresTools: [],
                metadata: {}
              }
            ];
          },
          async getById() {
            return {
              id: "find-skills",
              name: "find-skills",
              description: "List project skills",
              layer: "system",
              triggers: ["skill"],
              path: "/tmp/skills/system/find-skills/SKILL.md",
              directory: "/tmp/skills/system/find-skills",
              resources: [],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              instructions: "# Find Skills"
            };
          }
        },
        runSkill: vi.fn(async () => "unused")
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("skill");
    expect(result.skill?.id).toBe("find-skills");
    expect(result.artifact?.kind).toBe("list");
    if (result.artifact?.kind !== "list") {
      throw new Error("Expected list artifact");
    }
    expect(result.artifact.items.some((item) => item.title === "hot-videos")).toBe(true);
  });

  test("routes planning prompts through the project skill registry", async () => {
    const runSkill = vi.fn(async (_message, skill) => `已通过 ${skill.name} 给出规划建议。`);
    const executeProjectSkill = vi.fn(async () => {
      throw new Error("prompt-only skills should not enter the executor");
    });

    const result = await runChatTurn(
      {
        message: "帮我规划一下这个 chat skill 系统怎么做"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        skillRegistry: {
          async match() {
            return {
              id: "planning-with-files",
              name: "planning-with-files",
              description: "Break tasks into files",
              layer: "system",
              triggers: ["规划"],
              path: "/tmp/skills/system/planning-with-files/SKILL.md",
              directory: "/tmp/skills/system/planning-with-files",
              resources: [],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              executionMode: "prompt"
            };
          },
          async list() {
            return [];
          },
          async getById() {
            return {
              id: "planning-with-files",
              name: "planning-with-files",
              description: "Break tasks into files",
              layer: "system",
              triggers: ["规划"],
              path: "/tmp/skills/system/planning-with-files/SKILL.md",
              directory: "/tmp/skills/system/planning-with-files",
              resources: [],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              executionMode: "prompt",
              instructions: "# Planning With Files\n\nCreate task_plan.md first."
            };
          }
        },
        runSkill,
        executeProjectSkill
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("skill");
    expect(result.reply).toContain("planning-with-files");
    expect(result.skill?.id).toBe("planning-with-files");
    expect(runSkill).toHaveBeenCalledTimes(1);
    expect(executeProjectSkill).not.toHaveBeenCalled();
  });

  test("routes handler-backed skills through the project skill executor instead of the prompt path", async () => {
    const runSkill = vi.fn(async () => "unused");
    const executeProjectSkill = vi.fn(async () => ({
      mode: "action" as const,
      action: "skill" as const,
      riskLevel: "low" as const,
      requiresConfirmation: false,
      plan: ["execute handler-backed skill"],
      reply: "handler-backed result",
      skill: {
        id: "executable-skill",
        name: "executable-skill",
        layer: "business" as const
      }
    }));

    const result = await runChatTurn(
      {
        message: "执行这个本地 skill"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        analyzeIntent: vi.fn(async () => ({
          agent: "skill_task" as const,
          taskType: "executable_skill",
          confidence: 0.98,
          riskLevel: "low" as const,
          summary: "执行这个本地 skill",
          slots: {},
          missingSlots: [],
          needsClarification: false,
          clarifyingQuestions: [],
          suggestedAction: "execute" as const,
          matchedSkillId: "executable-skill"
        })),
        skillRegistry: {
          async match() {
            return {
              id: "executable-skill",
              name: "executable-skill",
              description: "Runs a local handler",
              layer: "business",
              triggers: ["执行"],
              path: "/tmp/skills/business/executable-skill/SKILL.md",
              directory: "/tmp/skills/business/executable-skill",
              resources: ["/tmp/skills/business/executable-skill/handler.js"],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              entry: "handler.js",
              entryPath: "/tmp/skills/business/executable-skill/handler.js",
              executionMode: "handler"
            };
          },
          async list() {
            return [];
          },
          async getById() {
            return {
              id: "executable-skill",
              name: "executable-skill",
              description: "Runs a local handler",
              layer: "business",
              triggers: ["执行"],
              path: "/tmp/skills/business/executable-skill/SKILL.md",
              directory: "/tmp/skills/business/executable-skill",
              resources: ["/tmp/skills/business/executable-skill/handler.js"],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              entry: "handler.js",
              entryPath: "/tmp/skills/business/executable-skill/handler.js",
              executionMode: "handler",
              instructions: "# Executable Skill"
            };
          }
        },
        runSkill,
        executeProjectSkill
      }
    );

    expect(executeProjectSkill).toHaveBeenCalledTimes(1);
    expect(runSkill).not.toHaveBeenCalled();
    expect(result.reply).toBe("handler-backed result");
    expect(result.skill?.id).toBe("executable-skill");
  });

  test("requires confirmation before executing a high-risk handler-backed skill", async () => {
    const executeProjectSkill = vi.fn(async () => ({
      mode: "action" as const,
      action: "skill" as const,
      riskLevel: "high" as const,
      requiresConfirmation: false,
      plan: ["execute handler-backed skill"],
      reply: "should not execute yet",
      skill: {
        id: "dangerous-skill",
        name: "dangerous-skill",
        layer: "business" as const
      }
    }));

    const result = await runChatTurn(
      {
        message: "执行这个高风险本地 skill"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        analyzeIntent: vi.fn(async () => ({
          agent: "skill_task" as const,
          taskType: "dangerous_skill",
          confidence: 0.98,
          riskLevel: "high" as const,
          summary: "执行这个高风险本地 skill",
          slots: {},
          missingSlots: [],
          needsClarification: false,
          clarifyingQuestions: [],
          suggestedAction: "execute" as const,
          matchedSkillId: "dangerous-skill"
        })),
        skillRegistry: {
          async match() {
            return {
              id: "dangerous-skill",
              name: "dangerous-skill",
              description: "Runs a local handler",
              layer: "business",
              triggers: ["执行"],
              path: "/tmp/skills/business/dangerous-skill/SKILL.md",
              directory: "/tmp/skills/business/dangerous-skill",
              resources: ["/tmp/skills/business/dangerous-skill/handler.js"],
              riskLevel: "high",
              requiresTools: [],
              metadata: {},
              entry: "handler.js",
              entryPath: "/tmp/skills/business/dangerous-skill/handler.js",
              executionMode: "handler"
            };
          },
          async list() {
            return [];
          },
          async getById() {
            return {
              id: "dangerous-skill",
              name: "dangerous-skill",
              description: "Runs a local handler",
              layer: "business",
              triggers: ["执行"],
              path: "/tmp/skills/business/dangerous-skill/SKILL.md",
              directory: "/tmp/skills/business/dangerous-skill",
              resources: ["/tmp/skills/business/dangerous-skill/handler.js"],
              riskLevel: "high",
              requiresTools: [],
              metadata: {},
              entry: "handler.js",
              entryPath: "/tmp/skills/business/dangerous-skill/handler.js",
              executionMode: "handler",
              instructions: "# Dangerous Skill"
            };
          }
        },
        executeProjectSkill
      }
    );

    expect(executeProjectSkill).not.toHaveBeenCalled();
    expect(result.requiresConfirmation).toBe(true);
    expect(result.reply).toContain("高风险");
    expect(result.skill?.id).toBe("dangerous-skill");
  });

  test("routes handler-backed skills through the project skill executor", async () => {
    const executeProjectSkill = vi.fn(async () => ({
      mode: "action" as const,
      action: "skill" as const,
      riskLevel: "low" as const,
      requiresConfirmation: false,
      plan: ["execute handler-backed skill"],
      reply: "已通过本地 handler 执行。",
      skill: {
        id: "write-report",
        name: "write-report",
        layer: "business" as const
      }
    }));
    const runSkill = vi.fn(async () => "不应走到 prompt-only skill 路径");

    const result = await runChatTurn(
      {
        message: "写一篇 AI 代理分析报告"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        collectHotVideos: vi.fn(async () => ({
          title: "unused",
          items: []
        })),
        executeProjectSkill,
        runSkill,
        skillRegistry: {
          async match() {
            return {
              id: "write-report",
              name: "write-report",
              description: "Generate a report",
              layer: "business",
              triggers: ["写报告"],
              path: "/tmp/skills/business/write-report/SKILL.md",
              directory: "/tmp/skills/business/write-report",
              resources: ["/tmp/skills/business/write-report/handler.js"],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              entry: "handler.js",
              entryPath: "/tmp/skills/business/write-report/handler.js",
              executionMode: "handler"
            };
          },
          async list() {
            return [];
          },
          async getById() {
            return {
              id: "write-report",
              name: "write-report",
              description: "Generate a report",
              layer: "business",
              triggers: ["写报告"],
              path: "/tmp/skills/business/write-report/SKILL.md",
              directory: "/tmp/skills/business/write-report",
              resources: ["/tmp/skills/business/write-report/handler.js"],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              entry: "handler.js",
              entryPath: "/tmp/skills/business/write-report/handler.js",
              executionMode: "handler",
              instructions: "# Write Report"
            };
          }
        }
      }
    );

    expect(executeProjectSkill).toHaveBeenCalledTimes(1);
    expect(runSkill).not.toHaveBeenCalled();
    expect(result.mode).toBe("action");
    expect(result.reply).toContain("本地 handler");
    expect(result.skill?.id).toBe("write-report");
  });

  test("keeps skill checkpoint pending when confirmation has not been provided", async () => {
    const assistantMemoryStore = {
      observeFromMessage: vi.fn(),
      recall: vi.fn(() => [])
    };
    const result = await runChatTurn(
      {
        message: "我先看一下",
        context: {
          pendingAction: {
            kind: "skill_execution_plan",
            skillId: "scripted-skill",
            originalMessage: "执行复杂脚本",
            templateRaws: ["python3 scripts/step1.py", "python3 scripts/step2.py"],
            nextStep: 1,
            totalSteps: 2
          }
        }
      },
      {
        assistantMemoryStore,
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.requiresConfirmation).toBe(true);
    expect(result.reply).toContain("回复“确认”");
    expect(result.nextContext?.pendingAction?.kind).toBe("skill_execution_plan");
    expect(assistantMemoryStore.observeFromMessage).toHaveBeenCalledWith(
      "我先看一下",
      expect.objectContaining({
        matchedSkillId: "scripted-skill",
        agentType: "skill_task"
      })
    );
  });

  test("uses chat as the default observe agent type for normal turns", async () => {
    const assistantMemoryStore = {
      observeFromMessage: vi.fn(),
      recall: vi.fn(() => [])
    };
    const memoryStore = {
      observeFromMessage: vi.fn(),
      recall: vi.fn(() => ({
        city: "上海",
        cuisine: "川菜",
        budget: "100以内"
      }))
    };

    await runChatTurn(
      {
        message: "今晚吃什么"
      },
      {
        assistantMemoryStore,
        memoryStore,
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(assistantMemoryStore.observeFromMessage).toHaveBeenCalledWith(
      "今晚吃什么",
      expect.objectContaining({
        matchedSkillId: undefined,
        agentType: "chat"
      })
    );
  });

  test("continues skill checkpoint execution when user sends a plain confirmation message", async () => {
    const executeProjectSkill = vi.fn(async () => ({
      mode: "action" as const,
      action: "skill" as const,
      riskLevel: "low" as const,
      requiresConfirmation: false,
      plan: ["run next checkpoint"],
      reply: "checkpoint executed by plain confirm",
      skill: {
        id: "scripted-skill",
        name: "scripted-skill",
        layer: "business" as const
      }
    }));

    const result = await runChatTurn(
      {
        message: "继续",
        context: {
          pendingAction: {
            kind: "skill_execution_plan",
            skillId: "scripted-skill",
            originalMessage: "执行复杂脚本",
            templateRaws: ["python3 scripts/step1.py", "python3 scripts/step2.py"],
            nextStep: 1,
            totalSteps: 2
          }
        }
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        collectHotVideos: vi.fn(async () => ({
          title: "unused",
          items: []
        })),
        executeProjectSkill,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return {
              id: "scripted-skill",
              name: "scripted-skill",
              description: "Scripted multi-step skill",
              layer: "business",
              triggers: ["脚本"],
              path: "/tmp/skills/business/scripted-skill/SKILL.md",
              directory: "/tmp/skills/business/scripted-skill",
              resources: ["/tmp/skills/business/scripted-skill/scripts/step1.py"],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              entry: "scripts/step1.py",
              entryPath: "/tmp/skills/business/scripted-skill/scripts/step1.py",
              executionMode: "script",
              instructions: "# Scripted Skill",
              commandTemplates: []
            };
          }
        }
      }
    );

    expect(executeProjectSkill).toHaveBeenCalledTimes(1);
    expect(result.reply).toContain("checkpoint executed by plain confirm");
  });

  test("cancels skill checkpoint execution when user asks to stop", async () => {
    const result = await runChatTurn(
      {
        message: "取消",
        context: {
          pendingAction: {
            kind: "skill_execution_plan",
            skillId: "scripted-skill",
            originalMessage: "执行复杂脚本",
            templateRaws: ["python3 scripts/step1.py", "python3 scripts/step2.py"],
            nextStep: 1,
            totalSteps: 2
          }
        }
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.requiresConfirmation).toBe(false);
    expect(result.reply).toContain("已取消");
    expect(result.nextContext?.pendingAction).toBeUndefined();
  });

  test("continues skill checkpoint execution after explicit confirmation", async () => {
    const executeProjectSkill = vi.fn(async () => ({
      mode: "action" as const,
      action: "skill" as const,
      riskLevel: "low" as const,
      requiresConfirmation: false,
      plan: ["run next checkpoint"],
      reply: "checkpoint executed",
      skill: {
        id: "scripted-skill",
        name: "scripted-skill",
        layer: "business" as const
      }
    }));

    const result = await runChatTurn(
      {
        message: "确认",
        confirm: true,
        context: {
          pendingAction: {
            kind: "skill_execution_plan",
            skillId: "scripted-skill",
            originalMessage: "执行复杂脚本",
            templateRaws: ["python3 scripts/step1.py", "python3 scripts/step2.py"],
            nextStep: 1,
            totalSteps: 2
          }
        }
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        collectHotVideos: vi.fn(async () => ({
          title: "unused",
          items: []
        })),
        executeProjectSkill,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return {
              id: "scripted-skill",
              name: "scripted-skill",
              description: "Scripted multi-step skill",
              layer: "business",
              triggers: ["脚本"],
              path: "/tmp/skills/business/scripted-skill/SKILL.md",
              directory: "/tmp/skills/business/scripted-skill",
              resources: ["/tmp/skills/business/scripted-skill/scripts/step1.py"],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              entry: "scripts/step1.py",
              entryPath: "/tmp/skills/business/scripted-skill/scripts/step1.py",
              executionMode: "script",
              instructions: "# Scripted Skill",
              commandTemplates: []
            };
          }
        }
      }
    );

    expect(executeProjectSkill).toHaveBeenCalledTimes(1);
    expect(executeProjectSkill).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "执行复杂脚本"
      })
    );
    expect(result.reply).toContain("checkpoint executed");
    expect(result.skill?.id).toBe("scripted-skill");
  });

  test("returns normal chat replies for generic prompts", async () => {
    const result = await runChatTurn(
      {
        message: "帮我解释一下这个项目现在在做什么"
      },
      {
        reply: vi.fn(async () => "这是一个通用 chat copilot MVP。"),
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("chat");
    expect(result.runId).toBeTruthy();
    expect(result.runtime?.status).toBe("completed");
    expect(result.requiresConfirmation).toBe(false);
    expect(result.reply).toContain("chat copilot");
    expect(result.plan.length).toBeGreaterThan(0);
  });

  test("captures numbered generic chat directions into pending choice context", async () => {
    const reply = vi.fn(async () => "我建议先走 3 个方向：1. 补一轮公开数据与案例，先把外部信息补齐；2. 拆成 2 到 3 个可验证假设，避免直接重构；3. 最后再决定是否值得投入更重的调研或开发。");

    const result = await runChatTurn(
      {
        message: "这个方向下一步怎么推进"
      },
      {
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("chat");
    expect(result.nextContext?.pendingChoice?.options).toEqual([
      {
        label: "补一轮公开数据与案例",
        detail: "补一轮公开数据与案例，先把外部信息补齐"
      },
      {
        label: "拆成 2 到 3 个可验证假设",
        detail: "拆成 2 到 3 个可验证假设，避免直接重构"
      },
      {
        label: "最后再决定是否值得投入更重的调研或开发",
        detail: "最后再决定是否值得投入更重的调研或开发"
      }
    ]);
  });

  test("continues a generic chat choice by index without asking what the first direction means", async () => {
    const reply = vi.fn(async (message: string) => {
      expect(message).toContain("用户现在选择继续这个方向：补一轮公开数据与案例");
      expect(message).toContain("不要再追问“第一个方向是什么”");
      return "我先沿“补一轮公开数据与案例”继续展开：先确认信息源，再补案例样本，再整理约束。";
    });

    const result = await runChatTurn(
      {
        message: "按第一个方向继续",
        context: {
          pendingChoice: {
            sourceReply: "我建议先走 3 个方向：1. 补一轮公开数据与案例；2. 拆成 2 到 3 个可验证假设；3. 最后再决定是否值得投入更重的调研或开发。",
            options: [
              {
                label: "补一轮公开数据与案例",
                detail: "补一轮公开数据与案例"
              },
              {
                label: "拆成 2 到 3 个可验证假设",
                detail: "拆成 2 到 3 个可验证假设"
              },
              {
                label: "最后再决定是否值得投入更重的调研或开发",
                detail: "最后再决定是否值得投入更重的调研或开发"
              }
            ]
          }
        }
      },
      {
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("chat");
    expect(result.reply).toContain("补一轮公开数据与案例");
  });

  test("routes lifestyle recommendation prompts through the recommendation planner before generic chat", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const memoryStore = {
      observeFromMessage: vi.fn(),
      recall: vi.fn(() => ({
        city: "上海",
        cuisine: "川菜",
        budget: "100以内"
      }))
    };

    const result = await runChatTurn(
      {
        message: "今晚吃什么"
      },
      {
        memoryStore,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("chat");
    expect(result.reply).toContain("上海");
    expect(result.reply).toContain("川菜");
    expect(result.recommendation?.domain).toBe("food");
    expect(result.recommendation?.options).toHaveLength(3);
    expect(result.recommendation?.options[0]?.nextAction).toBe("refine_food_options");
    expect(result.nextContext?.pendingRecommendation?.domain).toBe("food");
    expect(result.debug?.routing?.decisionType).toBe("recommendation");
    expect(reply).not.toHaveBeenCalled();
  });

  test("refines a pending food recommendation when the user answers the follow-up question", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const memoryStore = {
      observeFromMessage: vi.fn(),
      recall: vi.fn(() => ({
        city: "上海",
        cuisine: "川菜",
        budget: "100以内"
      }))
    };

    const proposed = await runChatTurn(
      {
        message: "今晚吃什么"
      },
      {
        memoryStore,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    const refined = await runChatTurn(
      {
        message: "一个人吃，想快一点",
        context: proposed.nextContext ?? undefined
      },
      {
        memoryStore,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(refined.mode).toBe("chat");
    expect(refined.reply).toContain("一个人吃");
    expect(refined.reply).toContain("快一点");
    expect(refined.recommendation?.domain).toBe("food");
    expect(refined.recommendation?.options).toHaveLength(3);
    expect(refined.recommendation?.options[0]?.nextAction).toBe("search_food_options");
    expect(refined.debug?.routing?.decisionType).toBe("recommendation_refine");
    expect(reply).not.toHaveBeenCalled();
  });

  test("refines a pending travel recommendation when the user answers route details", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const memoryStore = {
      observeFromMessage: vi.fn(),
      recall: vi.fn(() => ({
        city: "上海",
        transport: "高铁",
        budget: "300以内"
      }))
    };

    const proposed = await runChatTurn(
      {
        message: "周末怎么出行比较合适"
      },
      {
        memoryStore,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    const refined = await runChatTurn(
      {
        message: "从上海去杭州，上午九点出发",
        context: proposed.nextContext ?? undefined
      },
      {
        memoryStore,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(refined.mode).toBe("chat");
    expect(refined.reply).toContain("上海去杭州");
    expect(refined.reply).toContain("上午九点");
    expect(refined.recommendation?.domain).toBe("travel");
    expect(refined.debug?.routing?.decisionType).toBe("recommendation_refine");
    expect(reply).not.toHaveBeenCalled();
  });

  test("refines a pending shopping recommendation when the user answers preference priorities", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const memoryStore = {
      observeFromMessage: vi.fn(),
      recall: vi.fn(() => ({
        shopping: "双肩包",
        budget: "500以内"
      }))
    };

    const proposed = await runChatTurn(
      {
        message: "最近想买点东西，有什么建议"
      },
      {
        memoryStore,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    const refined = await runChatTurn(
      {
        message: "更在意通勤和容量，外观其次",
        context: proposed.nextContext ?? undefined
      },
      {
        memoryStore,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(refined.mode).toBe("chat");
    expect(refined.reply).toContain("通勤");
    expect(refined.reply).toContain("容量");
    expect(refined.recommendation?.domain).toBe("shopping");
    expect(refined.debug?.routing?.decisionType).toBe("recommendation_refine");
    expect(reply).not.toHaveBeenCalled();
  });

  test("executes a refined recommendation option through the recommendation adapter", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const memoryStore = {
      observeFromMessage: vi.fn(),
      recall: vi.fn(() => ({
        city: "上海",
        cuisine: "川菜",
        budget: "100以内"
      }))
    };
    const recommendationAdapter = {
      execute: vi.fn(async () => ({
        title: "餐饮候选结果",
        items: [
          {
            title: "川菜快餐 A",
            source: "mock-food",
            href: "https://example.com/food-a",
            summary: "适合一个人吃，出餐快"
          }
        ]
      }))
    };

    const proposed = await runChatTurn(
      {
        message: "今晚吃什么"
      },
      {
        memoryStore,
        recommendationAdapter,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    const refined = await runChatTurn(
      {
        message: "一个人吃，想快一点",
        context: proposed.nextContext ?? undefined
      },
      {
        memoryStore,
        recommendationAdapter,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    const executed = await runChatTurn(
      {
        message: "按第一个方向继续",
        context: refined.nextContext ?? undefined
      },
      {
        memoryStore,
        recommendationAdapter,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(executed.mode).toBe("action");
    expect(executed.action).toBe("recommendation_search");
    expect(executed.runId).toBeTruthy();
    expect(executed.runtime?.status).toBe("completed");
    expect(executed.artifact?.kind).toBe("list");
    expect(executed.nextContext?.pendingAction?.kind).toBe("list_item_selection");
    expect(recommendationAdapter.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: "food",
        preferenceSignals: ["上海", "川菜", "100以内", "一个人吃，想快一点"]
      })
    );
    expect(reply).not.toHaveBeenCalled();
  });

  test("executes a refined recommendation option when the user continues by option label instead of index", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const recommendationAdapter = {
      execute: vi.fn(async () => ({
        title: "出行候选结果",
        items: [
          {
            title: "高铁直达方案 A",
            source: "mock-travel",
            href: "https://example.com/travel-a",
            summary: "上午九点出发，高铁直达"
          }
        ]
      }))
    };
    const context: ChatTurnContext = {
      pendingRecommendation: {
        domain: "travel",
        options: [
          {
            label: "高铁直达优先",
            rationale: "更贴近已给出的出发地和时间信息",
            nextAction: "search_travel_options"
          },
          {
            label: "成本更稳的早间方案",
            rationale: "优先兼顾预算和准点性",
            nextAction: "search_travel_options"
          },
          {
            label: "到站后衔接更省心的路线",
            rationale: "减少换乘和不确定性",
            nextAction: "search_travel_options"
          }
        ],
        followUpQuestion: "如果你愿意，我下一步可以继续细化。",
        preferenceSignals: ["上海", "杭州", "上午九点"]
      }
    };

    const executed = await runChatTurn(
      {
        message: "就按高铁直达优先继续",
        context
      },
      {
        recommendationAdapter,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(executed.mode).toBe("action");
    expect(executed.action).toBe("recommendation_search");
    expect(recommendationAdapter.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: "travel",
        optionLabel: "高铁直达优先",
        preferenceSignals: ["上海", "杭州", "上午九点"]
      })
    );
    expect(reply).not.toHaveBeenCalled();
  });

  test("continues a pending recommendation even when the message starts with stray input noise", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const recommendationAdapter = {
      execute: vi.fn(async () => ({
        title: "购物候选结果",
        items: [
          {
            title: "通勤双肩包 A",
            source: "mock-shopping",
            href: "https://example.com/shopping-a",
            summary: "更适合日常通勤"
          }
        ]
      }))
    };
    const context: ChatTurnContext = {
      pendingRecommendation: {
        domain: "shopping",
        options: [
          {
            label: "偏通勤实用型的双肩包",
            rationale: "优先控制在500以内",
            nextAction: "search_shopping_options"
          },
          {
            label: "更轻便的日常背包",
            rationale: "更适合短途通勤",
            nextAction: "search_shopping_options"
          },
          {
            label: "容量更大的电脑双肩包",
            rationale: "更适合带电脑和杂物",
            nextAction: "search_shopping_options"
          }
        ],
        followUpQuestion: "如果你愿意，我下一步可以继续细化。",
        preferenceSignals: ["双肩包", "500以内"]
      }
    };

    const executed = await runChatTurn(
      {
        message: "ji按第一个方向继续",
        context
      },
      {
        recommendationAdapter,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(executed.mode).toBe("action");
    expect(executed.action).toBe("recommendation_search");
    expect(recommendationAdapter.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        domain: "shopping",
        optionLabel: "偏通勤实用型的双肩包"
      })
    );
    expect(reply).not.toHaveBeenCalled();
  });

  test("opens the first recommendation search result through browser_extract when the user asks to open it", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const extractPublicPage = vi.fn(async (url: string) => ({
      requestedUrl: url,
      finalUrl: url,
      title: "川菜快餐 A",
      summary: "适合一个人吃，出餐快",
      content: "这是一家适合工作日晚餐的一人食川菜小馆。",
      links: []
    }));
    const context: ChatTurnContext = {
      pendingAction: {
        kind: "list_item_selection",
        domain: "food",
        title: "餐饮候选结果",
        items: [
          {
            title: "川菜快餐 A",
            source: "example.com",
            href: "https://example.com/food-a",
            summary: "适合一个人吃，出餐快"
          },
          {
            title: "川菜快餐 B",
            source: "example.com",
            href: "https://example.com/food-b",
            summary: "更偏堂食"
          }
        ]
      }
    };

    const result = await runChatTurn(
      {
        message: "打开第一个",
        context
      },
      {
        extractPublicPage,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("browser_extract");
    expect(result.runId).toBeTruthy();
    expect(result.runtime?.status).toBe("completed");
    expect(result.artifact?.kind).toBe("report");
    expect(result.reply).toContain("川菜快餐 A");
    expect(extractPublicPage).toHaveBeenCalledWith("https://example.com/food-a");
    expect(reply).not.toHaveBeenCalled();
  });

  test("opens the second recommendation search result when the user asks to view it", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const extractPublicPage = vi.fn(async (url: string) => ({
      requestedUrl: url,
      finalUrl: url,
      title: "京东双肩包",
      summary: "适合通勤的实用款",
      content: "这是一款容量更强的双肩包。",
      links: []
    }));
    const context: ChatTurnContext = {
      pendingAction: {
        kind: "list_item_selection",
        domain: "shopping",
        title: "购物候选结果",
        items: [
          {
            title: "通勤双肩包 A",
            source: "example.com",
            href: "https://example.com/a",
            summary: "第一项"
          },
          {
            title: "京东双肩包",
            source: "item.jd.com",
            href: "https://item.jd.com/10001.html",
            summary: "第二项"
          }
        ]
      }
    };

    const result = await runChatTurn(
      {
        message: "看第二个",
        context
      },
      {
        extractPublicPage,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("browser_extract");
    expect(result.reply).toContain("京东双肩包");
    expect(extractPublicPage).toHaveBeenCalledWith("https://item.jd.com/10001.html");
    expect(reply).not.toHaveBeenCalled();
  });

  test("summarizes key points from an opened page after opening a list item", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const extractPublicPage = vi.fn(async (url: string) => ({
      requestedUrl: url,
      finalUrl: url,
      title: "川菜快餐 A",
      summary: "适合一个人吃，出餐快，预算友好。",
      content: "这家店主打工作日晚餐场景。出餐稳定，单人套餐选择多，预算大多控制在 100 以内。",
      links: []
    }));
    const openResult = await runChatTurn(
      {
        message: "打开第一个",
        context: {
          pendingAction: {
            kind: "list_item_selection",
            title: "餐饮候选结果",
            items: [
              {
                title: "川菜快餐 A",
                source: "example.com",
                href: "https://example.com/food-a",
                summary: "适合一个人吃，出餐快"
              }
            ]
          }
        }
      },
      {
        extractPublicPage,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    const summarized = await runChatTurn(
      {
        message: "总结一下重点",
        context: openResult.nextContext ?? undefined
      },
      {
        extractPublicPage,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(summarized.mode).toBe("chat");
    expect(summarized.reply).toContain("川菜快餐 A");
    expect(summarized.reply).toContain("出餐快");
    expect(summarized.artifact?.kind).toBe("report");
    expect(reply).not.toHaveBeenCalled();
  });

  test("summarizes key points after a direct browser_extract result", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://example.com/gpt-5",
      finalUrl: "https://example.com/gpt-5",
      title: "GPT-5",
      summary: "新一代模型页面摘要。",
      content: "页面介绍了模型能力、使用方式和面向开发者的主要场景。",
      links: []
    }));

    const opened = await runChatTurn(
      {
        message: "抓取这个网页 https://example.com/gpt-5 并总结要点"
      },
      {
        extractPublicPage,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    const summarized = await runChatTurn(
      {
        message: "提取关键信息",
        context: opened.nextContext ?? undefined
      },
      {
        extractPublicPage,
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(opened.action).toBe("browser_extract");
    expect(summarized.mode).toBe("chat");
    expect(summarized.reply).toContain("GPT-5");
    expect(summarized.reply).toContain("模型");
    expect(summarized.artifact?.kind).toBe("report");
    expect(reply).not.toHaveBeenCalled();
  });

  test("returns a draft-first proposal for mail replies before any execution adapter exists", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");

    const result = await runChatTurn(
      {
        message: "帮我回复这封邮件，语气礼貌一点"
      },
      {
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("chat");
    expect(result.reply).toContain("先起草");
    expect(reply).not.toHaveBeenCalled();
  });

  test("proposes a file open and executes it after explicit confirmation when the file adapter is available", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const fileAdapter = {
      findFiles: vi.fn(async () => [
        {
          path: "/workspace/docs/季度复盘.pdf",
          name: "季度复盘.pdf"
        }
      ]),
      openFile: vi.fn(async (path: string) => ({
        path
      }))
    };

    const proposed = await runChatTurn(
      {
        message: "帮我打开电脑里的季度复盘.pdf"
      },
      {
        reply,
        fileAdapter,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(proposed.mode).toBe("chat");
    expect(proposed.runId).toBeUndefined();
    expect(proposed.reply).toContain("季度复盘.pdf");
    expect(proposed.reply).toContain("确认");
    expect(fileAdapter.openFile).not.toHaveBeenCalled();
    expect(proposed.nextContext?.pendingAction?.kind).toBe("file_open");

    const executed = await runChatTurn(
      {
        message: "确认打开",
        confirm: true,
        context: proposed.nextContext ?? undefined
      },
      {
        reply,
        fileAdapter,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(executed.mode).toBe("action");
    expect(executed.action).toBe("open_file");
    expect(executed.runId).toBeTruthy();
    expect(executed.runtime?.status).toBe("completed");
    expect(executed.reply).toContain("已打开");
    expect(fileAdapter.openFile).toHaveBeenCalledWith("/workspace/docs/季度复盘.pdf");
    expect(reply).not.toHaveBeenCalled();
  });

  test("drafts a mail reply and sends it only after explicit confirmation when the mail adapter is available", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");
    const mailAdapter = {
      draftReply: vi.fn(async () => ({
        subject: "Re: 项目进度",
        body: "你好，已收到。我会在明天下午前给你完整回复。"
      })),
      sendDraft: vi.fn(async () => ({
        messageId: "mail_123"
      }))
    };

    const drafted = await runChatTurn(
      {
        message: "帮我回复这封邮件，告诉对方我明天下午前给完整回复"
      },
      {
        reply,
        mailAdapter,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(drafted.mode).toBe("chat");
    expect(drafted.runId).toBeUndefined();
    expect(drafted.reply).toContain("邮件回复草稿");
    expect(drafted.reply).toContain("明天下午");
    expect(mailAdapter.sendDraft).not.toHaveBeenCalled();
    expect(drafted.nextContext?.pendingAction?.kind).toBe("send_mail");

    const sent = await runChatTurn(
      {
        message: "确认发送",
        confirm: true,
        context: drafted.nextContext ?? undefined
      },
      {
        reply,
        mailAdapter,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(sent.mode).toBe("action");
    expect(sent.action).toBe("send_mail");
    expect(sent.runId).toBeTruthy();
    expect(sent.runtime?.status).toBe("completed");
    expect(sent.reply).toContain("已发送");
    expect(mailAdapter.sendDraft).toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
  });

  test("refuses likely infringing media downloads through project policy before generic chat fallback", async () => {
    const reply = vi.fn(async () => "不应走到通用 LLM 回复");

    const result = await runChatTurn(
      {
        message: "帮我下载海贼王动画片"
      },
      {
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("chat");
    expect(result.reply).toContain("不能帮助下载");
    expect(result.reply).toContain("正规");
    expect(reply).not.toHaveBeenCalled();
  });

  test("keeps discussion-style routing questions in chat mode instead of forcing browser execution", async () => {
    const reply = vi.fn(async () => "这类问题先比较任务范围，再决定是单页提取还是多页抓取。");
    const extractPublicPage = vi.fn();
    const crawlSite = vi.fn();

    const result = await runChatTurn(
      {
        message: "淘宝列表抓取和单页提取分别适合什么场景？帮我分析一下"
      },
      {
        reply,
        writeReport: vi.fn(),
        extractPublicPage,
        crawlSite,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("chat");
    expect(result.runId).toBeTruthy();
    expect(result.runtime?.status).toBe("completed");
    expect(result.reply).toContain("比较任务范围");
    expect(extractPublicPage).not.toHaveBeenCalled();
    expect(crawlSite).not.toHaveBeenCalled();
  });

  test("asks for a seed url when the user requests structured product crawling without a recognizable site", async () => {
    const reply = vi.fn(async () => "unused");
    const result = await runChatTurn(
      {
        message: "抓取热门商品，以表格显示呈现。包含商品名 链接地址 价格 销量"
      },
      {
        reply,
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("browser_crawl");
    expect(result.runId).toBeUndefined();
    expect(result.reply).toContain("入口页");
    expect(result.reply).toContain("URL");
    expect(result.plan).toContain("等待你提供入口页 URL");
    expect(reply).not.toHaveBeenCalled();
  });

  test("uses autonomous public lookup for steam charts instead of asking for a url first", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://store.steampowered.com/charts/topsellers/",
      finalUrl: "https://store.steampowered.com/charts/topsellers/",
      title: "Steam Charts",
      summary: "Steam 当前热销榜入口。",
      content: "Steam Top Sellers",
      links: [
        {
          href: "https://store.steampowered.com/charts/topsellers/",
          text: "Steam 热销榜",
          summary: "热销榜"
        },
        {
          href: "https://store.steampowered.com/app/1",
          text: "Game 1",
          summary: "游戏 1"
        }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "Steam 商店热销榜"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("public_lookup");
    expect(result.reply).not.toContain("URL");
    expect(result.plan).not.toContain("等待你提供入口页 URL");
    expect(result.artifact?.kind).toBe("list");
    expect(result.nextContext?.pendingAction?.kind).toBe("list_item_selection");
    expect(extractPublicPage).toHaveBeenCalledWith("https://store.steampowered.com/charts/topsellers/");
  });

  test("defaults ambiguous youtube hot-list requests to public lookup and offers follow-up scopes", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://www.youtube.com/feed/trending",
      finalUrl: "https://www.youtube.com/feed/trending",
      title: "YouTube Trending",
      summary: "YouTube 热门入口。",
      content: "Trending",
      links: [
        {
          href: "https://www.youtube.com/watch?v=1",
          text: "Video 1"
        }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "YouTube 当前最火前10"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("public_lookup");
    expect(result.reply).toContain("如果你想缩小范围");
    expect(result.nextContext?.pendingChoice?.kind).toBe("public_lookup");
    expect(result.nextContext?.pendingChoice?.options).toEqual([
      {
        label: "YouTube 全球综合前10",
        detail: "按全球综合口径继续整理"
      },
      {
        label: "YouTube 美国音乐前10",
        detail: "按美国音乐口径继续整理"
      },
      {
        label: "YouTube 日本综合前10",
        detail: "按日本综合口径继续整理"
      }
    ]);
  });

  test("continues a public lookup scope choice by rerunning public lookup instead of falling back to generic chat", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://www.youtube.com/feed/trending",
      finalUrl: "https://www.youtube.com/feed/trending",
      title: "YouTube Trending",
      summary: "YouTube 热门入口。",
      content: "Trending",
      links: [
        {
          href: "https://www.youtube.com/watch?v=1",
          text: "Video 1"
        }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "按第二个方向继续",
        context: {
          pendingChoice: {
            kind: "public_lookup",
            baseQuery: "YouTube 当前最火前10",
            sourceReply: "我先按默认口径整理了入口。",
            options: [
              {
                label: "YouTube 全球综合前10",
                detail: "按全球综合口径继续整理"
              },
              {
                label: "YouTube 美国音乐前10",
                detail: "按美国音乐口径继续整理"
              },
              {
                label: "YouTube 日本综合前10",
                detail: "按日本综合口径继续整理"
              }
            ]
          }
        }
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("public_lookup");
    expect(result.reply).toContain("YouTube 美国音乐前10");
    expect(extractPublicPage).toHaveBeenCalledWith(
      "https://www.bing.com/search?q=YouTube%20%E7%BE%8E%E5%9B%BD%E9%9F%B3%E4%B9%90%E5%89%8D10"
    );
  });

  test("defaults ambiguous github trending requests to public lookup and offers time-window scopes", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://github.com/trending",
      finalUrl: "https://github.com/trending",
      title: "GitHub Trending",
      summary: "GitHub Trending 入口。",
      content: "Trending",
      links: [
        {
          href: "https://github.com/trending",
          text: "GitHub Trending"
        }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "GitHub Trending"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("public_lookup");
    expect(result.reply).toContain("如果你想缩小范围");
    expect(result.nextContext?.pendingChoice?.kind).toBe("public_lookup");
    expect(result.nextContext?.pendingChoice?.options).toEqual([
      {
        label: "GitHub Trending daily",
        detail: "按 daily 口径继续整理"
      },
      {
        label: "GitHub Trending weekly",
        detail: "按 weekly 口径继续整理"
      },
      {
        label: "GitHub Trending monthly",
        detail: "按 monthly 口径继续整理"
      }
    ]);
  });

  test("continues a github trending scope choice by using the scoped public source", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://github.com/trending?since=weekly",
      finalUrl: "https://github.com/trending?since=weekly",
      title: "GitHub Trending Weekly",
      summary: "GitHub Trending weekly 入口。",
      content: "Trending weekly",
      links: [
        {
          href: "https://github.com/trending?since=weekly",
          text: "GitHub Trending Weekly"
        }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "按第二个方向继续",
        context: {
          pendingChoice: {
            kind: "public_lookup",
            baseQuery: "GitHub Trending",
            sourceReply: "我先按默认口径整理了入口。",
            options: [
              {
                label: "GitHub Trending daily",
                detail: "按 daily 口径继续整理"
              },
              {
                label: "GitHub Trending weekly",
                detail: "按 weekly 口径继续整理"
              },
              {
                label: "GitHub Trending monthly",
                detail: "按 monthly 口径继续整理"
              }
            ]
          }
        }
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("public_lookup");
    expect(result.reply).toContain("GitHub Trending weekly");
    expect(extractPublicPage).toHaveBeenCalledWith("https://github.com/trending?since=weekly");
  });

  test("defaults ambiguous steam chart requests to public lookup and offers scope choices", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://store.steampowered.com/charts/topsellers/",
      finalUrl: "https://store.steampowered.com/charts/topsellers/",
      title: "Steam Charts",
      summary: "Steam 热销榜入口。",
      content: "Steam top sellers",
      links: [
        {
          href: "https://store.steampowered.com/charts/topsellers/",
          text: "Steam Top Sellers"
        }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "Steam 热销榜"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("public_lookup");
    expect(result.reply).toContain("如果你想缩小范围");
    expect(result.nextContext?.pendingChoice?.kind).toBe("public_lookup");
    expect(result.nextContext?.pendingChoice?.options).toEqual([
      {
        label: "Steam 全球热销榜",
        detail: "按全球热销口径继续整理"
      },
      {
        label: "Steam 国区热销榜",
        detail: "按国区热销口径继续整理"
      },
      {
        label: "Steam 热门新品",
        detail: "按热门新品口径继续整理"
      }
    ]);
  });

  test("continues a steam scope choice by using the scoped public source", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://store.steampowered.com/charts/newreleases/",
      finalUrl: "https://store.steampowered.com/charts/newreleases/",
      title: "Steam New Releases",
      summary: "Steam 热门新品入口。",
      content: "New releases",
      links: [
        {
          href: "https://store.steampowered.com/charts/newreleases/",
          text: "Steam New Releases"
        }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "按第三个方向继续",
        context: {
          pendingChoice: {
            kind: "public_lookup",
            baseQuery: "Steam 热销榜",
            sourceReply: "我先按默认口径整理了入口。",
            options: [
              {
                label: "Steam 全球热销榜",
                detail: "按全球热销口径继续整理"
              },
              {
                label: "Steam 国区热销榜",
                detail: "按国区热销口径继续整理"
              },
              {
                label: "Steam 热门新品",
                detail: "按热门新品口径继续整理"
              }
            ]
          }
        }
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("public_lookup");
    expect(result.reply).toContain("Steam 热门新品");
    expect(extractPublicPage).toHaveBeenCalledWith("https://store.steampowered.com/charts/newreleases/");
  });

  test("infers a known taobao seed url and analyzes the seed page immediately", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://www.taobao.com",
      finalUrl: "https://www.taobao.com",
      title: "淘宝",
      summary: "热门商品入口",
      content: "入口内容",
      links: [
        { href: "https://www.taobao.com/list/1", text: "列表 1" }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "抓取淘宝热款商品"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("browser_crawl");
    expect(result.runId).toBeTruthy();
    expect(result.runtime?.status).toBe("completed");
    expect(result.reply).toContain("我已经分析完入口页");
    expect(result.nextContext?.browserCrawl?.seedUrl).toBe("https://www.taobao.com");
    expect(extractPublicPage).toHaveBeenCalledWith("https://www.taobao.com");
  });

  test("analyzes task intent before deciding the next step", async () => {
    let capturedPolicyId: string | undefined;
    const analyzeIntent = vi.fn(async (_input?: unknown) => ({
      agent: "browser_crawl" as const,
      taskType: "ecommerce_listing_extract",
      confidence: 0.94,
      riskLevel: "low" as const,
      summary: "抓取商品列表",
      slots: {
        outputFormat: "table",
        fields: ["商品名", "链接地址", "价格", "销量"]
      },
      missingSlots: ["seedUrl"],
      needsClarification: true,
      clarifyingQuestions: ["请提供入口页 URL"]
    }));

    const result = await runChatTurn(
      {
        message: "爬取淘宝爆款商品，以表格显示呈现。包含商品名 链接地址 价格 销量"
      },
      {
        analyzeIntent: async (input) => {
          capturedPolicyId = input.runtimeContext.decisionPolicy?.id;
          return analyzeIntent(input);
        },
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById(id) {
            if (id === "decision-policy") {
              return {
                id: "decision-policy",
                name: "decision-policy",
                description: "Guide routing choices",
                layer: "system",
                triggers: ["决策"],
                path: "/tmp/skills/system/decision-policy/SKILL.md",
                directory: "/tmp/skills/system/decision-policy",
                resources: [],
                riskLevel: "low",
                requiresTools: [],
                metadata: {},
                instructions: "Ask for missing required slots before execution."
              };
            }

            return undefined;
          }
        }
      }
    );

    expect(analyzeIntent).toHaveBeenCalledTimes(1);
    expect(capturedPolicyId).toBe("decision-policy");
    expect(result.mode).toBe("action");
    expect(result.action).toBe("browser_crawl");
    expect(result.nextContext?.pendingTask?.agent).toBe("browser_crawl");
    expect(result.reply).toContain("入口页 URL");
    expect(result.debug?.routing?.mainAgent).toBe("main-router");
    expect(result.debug?.routing?.childAgent).toBe("browser_crawl");
    expect(result.debug?.routing?.decisionPolicySkill).toBe("decision-policy");
  });

  test("routes write-report requests through the project skill executor when the skill is executable", async () => {
    const writeReport = vi.fn(async (topic: string) => ({
      title: `${topic}分析报告`,
      content: `# ${topic}分析报告\n\n## 摘要\n\n适合先从团队协作场景切入。`
    }));

    const result = await runChatTurn(
      {
        message: "写一篇关于 AI 代理产品机会的分析报告"
      },
      {
        reply: vi.fn(),
        writeReport,
        skillRegistry: await createRealProjectSkillRegistry()
      }
    );

    expect(writeReport).toHaveBeenCalledTimes(1);
    expect(writeReport).toHaveBeenCalledWith("AI 代理产品机会");
    expect(result.mode).toBe("action");
    expect(result.action).toBe("write_report");
    expect(result.runId).toBeTruthy();
    expect(result.runtime?.status).toBe("completed");
    expect(result.skill?.id).toBe("write-report");
    expect(result.artifact?.kind).toBe("report");
    expect(result.artifact?.title).toBe("AI 代理产品机会分析报告");
    expect(result.requiresConfirmation).toBe(false);
  });

  test("routes hot-videos requests through the project skill executor when the skill is executable", async () => {
    const collectHotVideos = vi.fn(async () => ({
      title: "最近最火的视频",
      items: [
        {
          title: "Top GitHub automation tools",
          source: "youtube",
          href: "https://youtube.com/watch?v=hot001",
          summary: "Trending automation picks 看完后通常能更快判断这条路线是否真有落地价值。"
        }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "帮我查最近最火的视频有哪些"
      },
      {
        reply: vi.fn(),
        writeReport: vi.fn(),
        collectHotVideos,
        skillRegistry: await createRealProjectSkillRegistry()
      }
    );

    expect(collectHotVideos).toHaveBeenCalledTimes(1);
    expect(result.mode).toBe("action");
    expect(result.action).toBe("hot_videos");
    expect(result.runId).toBeTruthy();
    expect(result.runtime?.status).toBe("completed");
    expect(result.skill?.id).toBe("hot-videos");
    expect(result.debug?.routing?.childAgent).toBe("skill_task");
    expect(result.artifact?.kind).toBe("list");
    expect(result.artifact?.title).toBe("最近最火的视频");
    expect(result.requiresConfirmation).toBe(false);
  });

  test("creates a report artifact for report requests", async () => {
    const result = await runChatTurn(
      {
        message: "写一篇关于 AI 代理产品机会的分析报告"
      },
      {
        reply: vi.fn(),
        writeReport: vi.fn(async () => ({
          title: "AI 代理产品机会分析报告",
          content: "# AI 代理产品机会分析报告\n\n## 摘要\n\n适合先从团队协作场景切入。"
        })),
        skillRegistry: {
          async match() {
            return {
              id: "write-report",
              name: "write-report",
              description: "Generate report drafts",
              layer: "business",
              triggers: ["报告"],
              path: "/tmp/skills/business/write-report/SKILL.md",
              directory: "/tmp/skills/business/write-report",
              resources: [],
              riskLevel: "low",
              requiresTools: [],
              metadata: {}
            };
          },
          async list() {
            return [];
          },
          async getById() {
            return {
              id: "write-report",
              name: "write-report",
              description: "Generate report drafts",
              layer: "business",
              triggers: ["报告"],
              path: "/tmp/skills/business/write-report/SKILL.md",
              directory: "/tmp/skills/business/write-report",
              resources: [],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              instructions: "# Write Report"
            };
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("write_report");
    expect(result.runId).toBeTruthy();
    expect(result.runtime?.status).toBe("completed");
    expect(result.skill?.id).toBe("write-report");
    expect(result.artifact?.kind).toBe("report");
    expect(result.artifact?.title).toContain("AI 代理");
    expect(result.requiresConfirmation).toBe(false);
  });

  test("routes hot video requests through a trend skill", async () => {
    const extractPublicPage = vi.fn(async (url: string) => ({
      requestedUrl: url,
      finalUrl: url,
      title: "Top GitHub automation tools",
      summary: "Trending automation picks",
      content: "这是一条热门视频详情页摘要。",
      links: []
    }));

    const result = await runChatTurn(
      {
        message: "帮我查最近最火的视频有哪些"
      },
      {
        extractPublicPage,
        reply: vi.fn(),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        skillRegistry: {
          async match() {
            return {
              id: "hot-videos",
              name: "hot-videos",
              description: "Collect hot videos",
              layer: "business",
              triggers: ["最火的视频"],
              path: "/tmp/skills/business/hot-videos/SKILL.md",
              directory: "/tmp/skills/business/hot-videos",
              resources: [],
              riskLevel: "low",
              requiresTools: [],
              metadata: {}
            };
          },
          async list() {
            return [];
          },
          async getById() {
            return {
              id: "hot-videos",
              name: "hot-videos",
              description: "Collect hot videos",
              layer: "business",
              triggers: ["最火的视频"],
              path: "/tmp/skills/business/hot-videos/SKILL.md",
              directory: "/tmp/skills/business/hot-videos",
              resources: [],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              instructions: "# Hot Videos"
            };
          }
        },
        collectHotVideos: vi.fn(async () => ({
          title: "最近最火的视频",
          items: [
            {
              title: "Top GitHub automation tools",
              source: "youtube",
              href: "https://youtube.com/watch?v=hot001",
              summary: "Trending automation picks 看完后通常能更快判断这条路线是否真有落地价值。"
            }
          ]
        }))
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("hot_videos");
    expect(result.skill?.id).toBe("hot-videos");
    expect(result.reply).toContain("最近最火的视频");
    expect(result.artifact?.kind).toBe("list");
    expect(result.nextContext?.pendingAction?.kind).toBe("list_item_selection");
    if (result.artifact?.kind !== "list") {
      throw new Error("Expected list artifact");
    }
    expect(result.artifact.items[0]?.title).toContain("Top GitHub automation tools");

    const opened = await runChatTurn(
      {
        message: "打开第一个",
        context: result.nextContext ?? undefined
      },
      {
        extractPublicPage,
        reply: vi.fn(),
        writeReport: vi.fn(),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(opened.mode).toBe("action");
    expect(opened.action).toBe("browser_extract");
    expect(opened.reply).toContain("Top GitHub automation tools");
    expect(extractPublicPage).toHaveBeenCalledWith("https://youtube.com/watch?v=hot001");
  });

  test("captures report generation deltas in runtime events before completion", async () => {
    const result = await runChatTurn(
      {
        message: "写一篇关于 AI 代理的分析报告"
      },
      {
        writeReport: vi.fn(async (_topic: string, options?: { onDelta?: (delta: string) => void }) => {
          options?.onDelta?.("报告正在生成");
          options?.onDelta?.("，继续整理关键观点");

          return {
            title: "AI 代理分析报告",
            content: "# AI 代理分析报告"
          };
        }),
        reply: vi.fn(async () => "unused"),
        skillRegistry: {
          async match() {
            return {
              id: "write-report",
              name: "write-report",
              description: "Generate report drafts",
              layer: "business",
              triggers: ["报告"],
              path: "/tmp/skills/business/write-report/SKILL.md",
              directory: "/tmp/skills/business/write-report",
              resources: [],
              riskLevel: "low",
              requiresTools: [],
              metadata: {}
            };
          },
          async list() {
            return [];
          },
          async getById() {
            return {
              id: "write-report",
              name: "write-report",
              description: "Generate report drafts",
              layer: "business",
              triggers: ["报告"],
              path: "/tmp/skills/business/write-report/SKILL.md",
              directory: "/tmp/skills/business/write-report",
              resources: [],
              riskLevel: "low",
              requiresTools: [],
              metadata: {},
              instructions: "# Write Report"
            };
          }
        }
      }
    );

    expect(result.action).toBe("write_report");
    expect(result.runtime?.events.some((event) => event.payload?.type === "assistant_delta")).toBe(true);
    const deltaText = result.runtime?.events
      .filter((event) => event.payload?.type === "assistant_delta")
      .map((event) =>
        event.payload?.type === "assistant_delta" ? event.payload.text : ""
      )
      .join("");
    expect(deltaText).toBe("报告正在生成，继续整理关键观点");
  });

  test("requires confirmation for high-risk prompts", async () => {
    const report = vi.fn();
    const result = await runChatTurn(
      {
        message: "登录我的账号读取私密页面内容，再帮我写一篇分析报告"
      },
      {
        reply: vi.fn(),
        writeReport: report,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.riskLevel).toBe("high");
    expect(result.requiresConfirmation).toBe(true);
    expect(result.reply).toContain("确认");
    expect(report).not.toHaveBeenCalled();
  });

  test("routes public page extraction prompts through the browser extractor", async () => {
    const result = await runChatTurn(
      {
        message: "抓取这个网页 https://example.com/lightpanda 并总结要点"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        extractPublicPage: vi.fn(async () => ({
          requestedUrl: "https://example.com/lightpanda",
          finalUrl: "https://example.com/lightpanda",
          title: "Lightpanda",
          summary: "A lightweight browser runtime for scraping and automation.",
          content: "Lightpanda executes page JavaScript and exposes a CDP server.",
          links: [{ href: "https://example.com/docs", text: "Docs" }]
        })),
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("browser_extract");
    expect(result.reply).toContain("Lightpanda");
    expect(result.artifact?.kind).toBe("report");
    if (result.artifact?.kind !== "report") {
      throw new Error("Expected report artifact");
    }
    expect(result.artifact.content).toContain("https://example.com/lightpanda");
    expect(result.artifact.content).toContain("https://example.com/docs");
  });

  test("analyzes a seed page first and asks crawl-scoping questions", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://example.com/start",
      finalUrl: "https://example.com/start",
      title: "Docs Home",
      summary: "Seed summary",
      content: "Seed body",
      links: [
        { href: "https://example.com/docs/a", text: "Doc A" },
        { href: "https://example.com/docs/b", text: "Doc B" },
        { href: "https://example.com/blog/post-1", text: "Blog 1" }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "从这个入口页开始多页面抓取 https://example.com/start"
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("browser_crawl");
    expect(result.reply).toContain("先确认");
    expect(result.artifact?.kind).toBe("report");
    expect(result.nextContext?.browserCrawl?.analysis.linkGroups[0]?.hrefPattern).toBe("/docs");
    expect(extractPublicPage).toHaveBeenCalledTimes(1);
  });

  test("executes a crawl after the user answers the follow-up questions", async () => {
    const context: ChatTurnContext = {
      browserCrawl: {
        seedUrl: "https://example.com/start",
        analysis: {
          seedUrl: "https://example.com/start",
          title: "Docs Home",
          summary: "Seed summary",
          linkGroups: [
            {
              label: "docs",
              hrefPattern: "/docs",
              count: 8,
              examples: ["https://example.com/docs/a"]
            }
          ],
          suggestedQuestions: ["抓哪些子页面？", "输出格式？", "最多抓多少页？"],
          suggestedTargets: [
            {
              label: "docs",
              hrefPattern: "/docs",
              reason: "links"
            }
          ]
        }
      }
    };
    const crawlSite = vi.fn(async () => ({
      plan: {
        seedUrl: "https://example.com/start",
        goal: "抓 docs 页面",
        sameDomainOnly: true,
        includePatterns: ["/docs"],
        excludePatterns: [],
        maxPages: 3,
        maxDepth: 1,
        outputFormat: "table" as const,
        rowFields: ["title", "url", "summary"]
      },
      pages: [
        {
          url: "https://example.com/start",
          title: "Docs Home",
          summary: "Seed summary",
          depth: 0
        },
        {
          url: "https://example.com/docs/a",
          title: "Doc A",
          summary: "Doc summary",
          depth: 1
        }
      ],
      rows: [
        {
          title: "Docs Home",
          url: "https://example.com/start",
          summary: "Seed summary"
        },
        {
          title: "Doc A",
          url: "https://example.com/docs/a",
          summary: "Doc summary"
        }
      ],
      export: {
        format: "table" as const,
        content: "",
        columns: ["title", "url", "summary"],
        rows: [
          {
            title: "Docs Home",
            url: "https://example.com/start",
            summary: "Seed summary"
          },
          {
            title: "Doc A",
            url: "https://example.com/docs/a",
            summary: "Doc summary"
          }
        ]
      },
      stats: {
        visited: 2,
        skipped: 0,
        errors: 0
      },
      errors: []
    }));

    const result = await runChatTurn(
      {
        message: "抓 docs 页面，表格输出，最多 3 页，深度 1",
        context
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        crawlSite,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("browser_crawl");
    expect(result.reply).toContain("已完成");
    expect(result.artifact?.kind).toBe("table");
    if (result.artifact?.kind !== "table") {
      throw new Error("Expected table artifact");
    }
    expect(result.artifact.rows).toHaveLength(2);
    expect(result.nextContext).toBeNull();
    expect(crawlSite).toHaveBeenCalledTimes(1);
  });

  test("continues a pending browser_crawl task when the user replies with only a bare domain", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://www.taobao.com",
      finalUrl: "https://www.taobao.com",
      title: "淘宝",
      summary: "热门商品入口",
      content: "内容",
      links: [
        { href: "https://www.taobao.com/list/1", text: "列表 1" }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "www.taobao.com",
        context: {
          pendingTask: {
            agent: "browser_crawl",
            taskType: "ecommerce_listing_extract",
            confidence: 0.94,
            riskLevel: "low",
            summary: "抓取列表页并结构化输出",
            slots: {
              outputFormat: "table",
              fields: ["商品名", "链接地址", "价格", "销量"]
            },
            missingSlots: ["seedUrl"],
            needsClarification: true,
            clarifyingQuestions: ["请提供入口页 URL，例如搜索结果页、榜单页或店铺商品页。"],
            status: "collecting"
          }
        }
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("browser_crawl");
    expect(result.reply).toContain("我已经分析完入口页");
    expect(result.nextContext?.browserCrawl?.seedUrl).toBe("https://www.taobao.com");
    expect(extractPublicPage).toHaveBeenCalledWith("https://www.taobao.com");
  });

  test("continues a pending ai news crawl when the user allows automatic public source selection", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://www.artificialintelligence-news.com/",
      finalUrl: "https://www.artificialintelligence-news.com/",
      title: "AI News",
      summary: "Latest AI news and analysis",
      content: "AI news homepage",
      links: [
        { href: "https://www.artificialintelligence-news.com/2026/03/story-1/", text: "Story 1" }
      ]
    }));

    const result = await runChatTurn(
      {
        message: "我希望你自己获取聚合ai新闻的网站进行抓取",
        context: {
          pendingTask: {
            agent: "browser_crawl",
            taskType: "news_collection",
            confidence: 0.93,
            riskLevel: "low",
            summary: "抓取最新 AI 新闻",
            slots: {
              outputFormat: "table",
              topic: "ai_news"
            },
            missingSlots: ["seedUrl"],
            needsClarification: true,
            clarifyingQuestions: ["请提供一个起始网址（seedUrl）"],
            suggestedAction: "ask",
            status: "collecting"
          }
        }
      },
      {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({
          title: "unused",
          content: "unused"
        })),
        extractPublicPage,
        skillRegistry: {
          async list() {
            return [];
          },
          async match() {
            return undefined;
          },
          async getById() {
            return undefined;
          }
        }
      }
    );

    expect(result.mode).toBe("action");
    expect(result.action).toBe("browser_crawl");
    expect(result.reply).toContain("我已经分析完入口页");
    expect(result.nextContext?.browserCrawl?.seedUrl).toBe("https://www.artificialintelligence-news.com/");
    expect(extractPublicPage).toHaveBeenCalledWith("https://www.artificialintelligence-news.com/");
  });

  test("hydrates context with session-level github reference across turns", async () => {
    const referenceStore = createInMemorySessionReferenceStore();
    const executeProjectSkill = vi.fn(async (input) => ({
      mode: "action" as const,
      action: "skill" as const,
      riskLevel: "low" as const,
      requiresConfirmation: false,
      plan: ["execute skill"],
      reply: `message=${input.message};ref=${input.context?.recentReference?.lastGithubRepoUrl ?? "none"}`,
      skill: {
        id: "repo-skill",
        name: "repo-skill",
        layer: "business" as const
      }
    }));

    const skillRegistry = {
      async match() {
        return {
          id: "repo-skill",
          name: "repo-skill",
          description: "Parse github repos",
          layer: "business" as const,
          triggers: ["解析仓库"],
          path: "/tmp/skills/business/repo-skill/SKILL.md",
          directory: "/tmp/skills/business/repo-skill",
          resources: [],
          riskLevel: "low" as const,
          requiresTools: [],
          metadata: {},
          executionMode: "handler" as const,
          entry: "scripts/run.py",
          entryPath: "/tmp/skills/business/repo-skill/scripts/run.py"
        };
      },
      async list() {
        return [];
      },
      async getById() {
        return {
          id: "repo-skill",
          name: "repo-skill",
          description: "Parse github repos",
          layer: "business" as const,
          triggers: ["解析仓库"],
          path: "/tmp/skills/business/repo-skill/SKILL.md",
          directory: "/tmp/skills/business/repo-skill",
          resources: [],
          riskLevel: "low" as const,
          requiresTools: [],
          metadata: {},
          executionMode: "handler" as const,
          entry: "scripts/run.py",
          entryPath: "/tmp/skills/business/repo-skill/scripts/run.py",
          instructions: "# Repo Skill"
        };
      }
    };

    const analyzeIntent = vi.fn(async () => ({
      agent: "skill_task" as const,
      taskType: "parse_repo",
      confidence: 0.97,
      riskLevel: "low" as const,
      summary: "parse github repo",
      slots: {},
      missingSlots: [],
      needsClarification: false,
      clarifyingQuestions: [],
      suggestedAction: "execute" as const,
      matchedSkillId: "repo-skill"
    }));

    const sharedDeps = {
      reply: vi.fn(async () => "unused"),
      writeReport: vi.fn(async () => ({
        title: "unused",
        content: "unused"
      })),
      collectHotVideos: vi.fn(async () => ({
        title: "unused",
        items: []
      })),
      analyzeIntent,
      skillRegistry,
      executeProjectSkill,
      referenceStore
    };

    const sessionId = "chat_session_ref_memory";

    await runChatTurn(
      {
        message: "帮我解析这个仓库 https://github.com/acme/rocket",
        context: {
          sessionId
        }
      },
      sharedDeps
    );

    const result = await runChatTurn(
      {
        message: "请再详细解析一下",
        context: {
          sessionId
        }
      },
      sharedDeps
    );

    expect(result.reply).toContain("ref=https://github.com/acme/rocket");
    const secondCall = executeProjectSkill.mock.calls[1]?.[0];
    expect(secondCall?.context?.recentReference?.lastGithubRepoUrl).toBe("https://github.com/acme/rocket");
  });
});
