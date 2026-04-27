import { describe, expect, test, vi } from "vitest";

import { createAgentHandoff, createChatAgentRegistry, executeAgentTask } from "../../src/chat/agent-registry";
import type { BrowserExtractResult } from "../../src/browser/types";
import type { LoadedProjectSkill } from "../../src/chat/types";

describe("createChatAgentRegistry", () => {
  test("returns the fixed child agent types", () => {
    const registry = createChatAgentRegistry();

    expect(registry.list().map((agent) => agent.type)).toEqual([
      "chat",
      "browser_extract",
      "browser_crawl",
      "report",
      "skill_task"
    ]);
  });
});

describe("executeAgentTask", () => {
  test("creates a formal handoff for skill_task agents", () => {
    const loadedSkill: LoadedProjectSkill = {
      id: "github-open-source-analysis",
      name: "github-open-source-analysis",
      description: "Analyze GitHub projects",
      layer: "business",
      triggers: ["github"],
      requiresTools: ["web.search"],
      riskLevel: "low",
      path: "/tmp/github-open-source-analysis/SKILL.md",
      directory: "/tmp/github-open-source-analysis",
      resources: [],
      metadata: {},
      instructions: "# GitHub Analysis"
    };

    const handoff = createAgentHandoff({
      intent: {
        agent: "skill_task",
        taskType: "github-open-source-analysis",
        confidence: 0.9,
        riskLevel: "low",
        summary: "调用技能",
        slots: {},
        missingSlots: [],
        needsClarification: false,
        clarifyingQuestions: [],
        matchedSkillId: "github-open-source-analysis"
      },
      loadedSkill
    });

    expect(handoff.targetId).toBe("github-open-source-analysis");
    expect(handoff.contract.agentType).toBe("skill_task");
  });

  test("routes skill_task through the matched skill definition", async () => {
    const loadedSkill: LoadedProjectSkill = {
      id: "github-open-source-analysis",
      name: "github-open-source-analysis",
      description: "Analyze GitHub projects",
      layer: "business",
      triggers: ["github"],
      requiresTools: [],
      riskLevel: "low",
      path: "/tmp/github-open-source-analysis/SKILL.md",
      directory: "/tmp/github-open-source-analysis",
      resources: [],
      metadata: {},
      instructions: "# GitHub Analysis"
    };

    const result = await executeAgentTask({
      message: "分析这个 GitHub 项目",
      handoff: createAgentHandoff({
        intent: {
          agent: "skill_task",
          taskType: "github-open-source-analysis",
          confidence: 0.9,
          riskLevel: "low",
          summary: "调用技能",
          slots: {},
          missingSlots: [],
          needsClarification: false,
          clarifyingQuestions: [],
          matchedSkillId: "github-open-source-analysis"
        },
        loadedSkill
      }),
      deps: {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({ title: "unused", content: "unused" })),
        collectHotVideos: vi.fn(async () => ({ title: "unused", items: [] })),
        extractPublicPage: vi.fn(async () => {
          throw new Error("unused");
        }),
        crawlSite: vi.fn(async () => {
          throw new Error("unused");
        }),
        runSkill: vi.fn(async (_message, skill) => `已执行技能 ${skill.name}`),
        listSkills: vi.fn(async () => [])
      }
    });

    expect(result?.action).toBe("skill");
    expect(result?.reply).toContain("github-open-source-analysis");
  });

  test("keeps browser_crawl as a fixed agent type", async () => {
    const extractPublicPage = vi.fn(async () => ({
      requestedUrl: "https://example.com/start",
      finalUrl: "https://example.com/start",
      title: "Start",
      summary: "Seed summary",
      content: "Seed body",
      links: [{ href: "https://example.com/docs/a", text: "Doc A" }]
    } satisfies BrowserExtractResult));

    const result = await executeAgentTask({
      message: "从这个入口页开始抓取 https://example.com/start",
      handoff: createAgentHandoff({
        intent: {
          agent: "browser_crawl",
          taskType: "public_page_crawl",
          confidence: 0.95,
          riskLevel: "low",
          summary: "入口页分析",
          slots: {
            seedUrl: "https://example.com/start"
          },
          missingSlots: [],
          needsClarification: false,
          clarifyingQuestions: []
        }
      }),
      deps: {
        reply: vi.fn(async () => "unused"),
        writeReport: vi.fn(async () => ({ title: "unused", content: "unused" })),
        collectHotVideos: vi.fn(async () => ({ title: "unused", items: [] })),
        extractPublicPage,
        crawlSite: vi.fn(async () => {
          throw new Error("unused");
        }),
        runSkill: vi.fn(async () => "unused"),
        listSkills: vi.fn(async () => [])
      }
    });

    expect(result?.action).toBe("browser_crawl");
    expect(result?.reply).toContain("分析完入口页");
    expect(extractPublicPage).toHaveBeenCalledTimes(1);
  });
});
