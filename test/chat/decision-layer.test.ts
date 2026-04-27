import { describe, expect, test } from "vitest";

import { decideNextStep } from "../../src/chat/decision-layer";

describe("decideNextStep", () => {
  test("returns stay_in_chat for conversational prompts", () => {
    const decision = decideNextStep({
      packet: {
        message: "淘宝列表抓取和单页提取分别适合什么场景？",
        hints: {
          directiveKind: "conversation",
          looksLikeExecution: false,
          looksConversational: true,
          riskLevel: "low"
        }
      } as never,
      intent: {
        agent: "chat",
        taskType: "general_chat",
        confidence: 0.88,
        riskLevel: "low",
        summary: "讨论抓取方案取舍",
        slots: {},
        missingSlots: [],
        needsClarification: false,
        clarifyingQuestions: [],
        suggestedAction: "stay_in_chat"
      }
    });

    expect(decision.type).toBe("stay_in_chat");
  });

  test("returns handoff for high-confidence executable intents", () => {
    const decision = decideNextStep({
      packet: {
        message: "抓取这个商品列表 https://example.com/list",
        hints: {
          directiveKind: "execution",
          looksLikeExecution: true,
          looksConversational: false,
          riskLevel: "low"
        }
      } as never,
      intent: {
        agent: "browser_crawl",
        taskType: "listing_extract",
        confidence: 0.92,
        riskLevel: "low",
        summary: "抓商品列表",
        slots: {
          seedUrl: "https://example.com/list"
        },
        missingSlots: [],
        needsClarification: false,
        clarifyingQuestions: [],
        suggestedAction: "handoff"
      }
    });

    expect(decision.type).toBe("handoff");
    if (decision.type !== "handoff") {
      throw new Error("Expected handoff decision");
    }
    expect(decision.agent).toBe("browser_crawl");
  });

  test("returns ask when slots are still missing", () => {
    const decision = decideNextStep({
      packet: {
        message: "抓取商品列表",
        hints: {
          directiveKind: "execution",
          looksLikeExecution: true,
          looksConversational: false,
          riskLevel: "low"
        }
      } as never,
      intent: {
        agent: "browser_crawl",
        taskType: "listing_extract",
        confidence: 0.95,
        riskLevel: "low",
        summary: "抓商品列表",
        slots: {},
        missingSlots: ["seedUrl"],
        needsClarification: true,
        clarifyingQuestions: ["请提供入口页 URL"],
        suggestedAction: "ask"
      }
    });

    expect(decision.type).toBe("ask");
    if (decision.type !== "ask") {
      throw new Error("Expected ask decision");
    }
    expect(decision.questions).toContain("请提供入口页 URL");
  });

  test("returns ask for low-confidence execution-looking intents", () => {
    const decision = decideNextStep({
      packet: {
        message: "帮我把这个站整理一下",
        hints: {
          directiveKind: "mixed",
          looksLikeExecution: true,
          looksConversational: true,
          riskLevel: "low"
        }
      } as never,
      intent: {
        agent: "chat",
        taskType: "unknown",
        confidence: 0.35,
        riskLevel: "low",
        summary: "不确定具体执行目标",
        slots: {},
        missingSlots: [],
        needsClarification: false,
        clarifyingQuestions: [],
        suggestedAction: "ask"
      }
    });

    expect(decision.type).toBe("ask");
  });

  test("returns confirm for high-risk intents", () => {
    const decision = decideNextStep({
      packet: {
        message: "登录我的账号读取私密页面",
        hints: {
          directiveKind: "execution",
          looksLikeExecution: true,
          looksConversational: false,
          riskLevel: "high"
        }
      } as never,
      intent: {
        agent: "browser_extract",
        taskType: "private_page_access",
        confidence: 0.9,
        riskLevel: "high",
        summary: "读取私密页面",
        slots: {},
        missingSlots: [],
        needsClarification: false,
        clarifyingQuestions: [],
        suggestedAction: "confirm"
      }
    });

    expect(decision.type).toBe("confirm");
  });
});
