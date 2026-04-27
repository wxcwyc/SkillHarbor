import { describe, expect, test } from "vitest";

import { selectSkillForMessage } from "../../src/chat/skill-router";

describe("selectSkillForMessage", () => {
  test("can match a skill from description hints even when triggers do not match", () => {
    const skill = selectSkillForMessage("帮我把这个多步骤项目拆解成执行计划", [
      {
        id: "planning-with-files",
        name: "planning-with-files",
        description: "适用于拆解多步骤项目、规划执行阶段和跟踪进度。",
        layer: "system",
        triggers: ["plan-files"],
        requiresTools: [],
        riskLevel: "low",
        path: "/tmp/planning-with-files/SKILL.md",
        directory: "/tmp/planning-with-files",
        resources: [],
        metadata: {}
      }
    ]);

    expect(skill?.id).toBe("planning-with-files");
  });
});
