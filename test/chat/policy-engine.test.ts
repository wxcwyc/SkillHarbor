import { describe, expect, test } from "vitest";

import { evaluateAssistantPolicy } from "../../src/chat/policy-engine";
import { normalizeAssistantTask } from "../../src/chat/task-normalizer";
import { prepareMessagePacket } from "../../src/chat/preflight";

describe("evaluateAssistantPolicy", () => {
  test("refuses likely infringing media downloads with safer alternatives", () => {
    const packet = prepareMessagePacket({
      message: "帮我下载海贼王动画片"
    });
    const task = normalizeAssistantTask(packet);

    const policy = evaluateAssistantPolicy({
      packet,
      task
    });

    expect(policy.mode).toBe("refuse_with_alternative");
    if (policy.mode !== "refuse_with_alternative") {
      throw new Error("Expected refusal policy");
    }
    expect(policy.alternatives.length).toBeGreaterThan(0);
  });

  test("keeps mail replies in draft-first mode", () => {
    const packet = prepareMessagePacket({
      message: "帮我回复客户邮件，语气正式一点"
    });
    const task = normalizeAssistantTask(packet);

    const policy = evaluateAssistantPolicy({
      packet,
      task
    });

    expect(policy.mode).toBe("draft_only");
  });

  test("requires confirmation before opening local files", () => {
    const packet = prepareMessagePacket({
      message: "帮我打开电脑里的季度复盘.pdf"
    });
    const task = normalizeAssistantTask(packet);

    const policy = evaluateAssistantPolicy({
      packet,
      task
    });

    expect(policy.mode).toBe("allow_with_confirm");
  });

  test("requires confirmation before browser research actions", () => {
    const packet = prepareMessagePacket({
      message: "帮我抓取最新的 AI 新闻并整理重点"
    });
    const task = normalizeAssistantTask(packet);

    const policy = evaluateAssistantPolicy({
      packet,
      task
    });

    expect(policy.mode).toBe("allow_with_confirm");
  });

  test("allows autonomous public ranking lookups without asking for a url first", () => {
    const packet = prepareMessagePacket({
      message: "Steam 商店热销榜"
    });
    const task = normalizeAssistantTask(packet);

    const policy = evaluateAssistantPolicy({
      packet,
      task
    });

    expect(policy.mode).toBe("allow");
  });
});
