import { describe, expect, test } from "vitest";

import { buildCapabilitySnapshot } from "../../src/chat/capability-snapshot";
import { evaluateAssistantPolicy } from "../../src/chat/policy-engine";
import { prepareMessagePacket } from "../../src/chat/preflight";
import { buildAssistantProposal } from "../../src/chat/proposal-planner";
import { normalizeAssistantTask } from "../../src/chat/task-normalizer";

describe("buildAssistantProposal", () => {
  test("returns a draft-first proposal for mail replies", () => {
    const packet = prepareMessagePacket({
      message: "帮我回复这封邮件，语气礼貌一点"
    });
    const task = normalizeAssistantTask(packet);
    const policy = evaluateAssistantPolicy({
      packet,
      task
    });
    const capabilities = buildCapabilitySnapshot({
      browserAvailable: true,
      fileAvailable: false,
      mailAvailable: false,
      availableSkills: []
    });

    const proposal = buildAssistantProposal({
      packet,
      task,
      policy,
      capabilities
    });

    expect(proposal.mode).toBe("chat");
    expect(proposal.reply).toContain("先起草");
    expect(proposal.reply).toContain("邮件回复");
  });

  test("explains missing local-file execution capability instead of pretending to execute", () => {
    const packet = prepareMessagePacket({
      message: "帮我打开电脑里的季度复盘.pdf"
    });
    const task = normalizeAssistantTask(packet);
    const policy = evaluateAssistantPolicy({
      packet,
      task
    });
    const capabilities = buildCapabilitySnapshot({
      browserAvailable: true,
      fileAvailable: false,
      mailAvailable: false,
      availableSkills: []
    });

    const proposal = buildAssistantProposal({
      packet,
      task,
      policy,
      capabilities
    });

    expect(proposal.mode).toBe("chat");
    expect(proposal.reply).toContain("本地文件执行能力");
    expect(proposal.plan.some((step) => step.includes("执行能力"))).toBe(true);
  });
});
