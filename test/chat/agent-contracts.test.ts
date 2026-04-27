import { describe, expect, test } from "vitest";

import { buildChildAgentContract, summarizeChildAgentContract } from "../../src/chat/agent-contracts";
import type { LoadedProjectSkill } from "../../src/chat/types";

describe("buildChildAgentContract", () => {
  test("defines a formal contract for browser_crawl", () => {
    const contract = buildChildAgentContract({
      agentType: "browser_crawl"
    });

    expect(contract.agentType).toBe("browser_crawl");
    expect(contract.requiredSlots).toContain("seedUrl");
    expect(contract.outputKinds).toContain("table");
    expect(contract.allowedTools).toContain("browser.extract");
    expect(contract.routingHints).toContain("分页");
  });

  test("derives a formal contract for skill-backed agents", () => {
    const skill: LoadedProjectSkill = {
      id: "github-open-source-analysis",
      name: "github-open-source-analysis",
      description: "Analyze GitHub projects",
      layer: "business",
      triggers: ["github"],
      requiresTools: ["web.search", "browser.extract"],
      riskLevel: "low",
      path: "/tmp/github-open-source-analysis/SKILL.md",
      directory: "/tmp/github-open-source-analysis",
      resources: [],
      metadata: {},
      instructions: "# GitHub Analysis"
    };

    const contract = buildChildAgentContract({
      agentType: "skill_task",
      skill
    });

    expect(contract.agentType).toBe("skill_task");
    expect(contract.targetId).toBe("github-open-source-analysis");
    expect(contract.allowedTools).toEqual(["web.search", "browser.extract"]);
    expect(contract.role).toContain("Analyze GitHub projects");
  });

  test("creates a compact summary for analyzer input", () => {
    const contract = buildChildAgentContract({
      agentType: "browser_crawl"
    });

    expect(summarizeChildAgentContract(contract)).toEqual({
      agentType: "browser_crawl",
      targetId: "browser_crawl",
      requiredSlots: ["seedUrl"],
      outputKinds: ["report", "table", "json"],
      allowedTools: ["browser.extract", "browser.crawl"],
      handoffMode: "direct",
      routingHints: ["多页面", "子链接", "分页", "列表页", "批量"]
    });
  });
});
