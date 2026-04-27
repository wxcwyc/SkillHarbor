import { describe, expect, test, vi } from "vitest";

import { buildCapabilitySnapshot } from "../../src/chat/capability-snapshot";
import { analyzeUserIntent } from "../../src/chat/intent-analyzer";
import type { AssistantSoulProfile } from "../../src/chat/soul-profile";
import { createInMemoryPreferenceStore } from "../../src/chat/memory-store";
import { runChatTurn } from "../../src/chat/orchestrator";
import { prepareMessagePacket } from "../../src/chat/preflight";
import { assembleChatRuntimeContext } from "../../src/chat/runtime/context-assembler";

describe("chat runtime context assembler", () => {
  test("assembles packet, preferences, pending context, and capabilities into one payload", async () => {
    const message = "帮我看看这个方案";
    const preferenceStore = createInMemoryPreferenceStore();
    preferenceStore.observeFromMessage("我在上海，预算 200 以内，喜欢川菜");
    const preferences = preferenceStore.recall();
    const availableSkills = [
      {
        id: "write-report",
        name: "write-report",
        description: "Write reports",
        triggers: ["报告"],
        layer: "system" as const,
        riskLevel: "low" as const,
        requiresTools: []
      }
    ];
    const availableAgentContracts = [
      {
        agentType: "browser_extract" as const,
        targetId: "browser_extract",
        requiredSlots: ["url"],
        outputKinds: ["report"],
        allowedTools: ["browser.extract"],
        handoffMode: "direct" as const,
        routingHints: ["网页"]
      }
    ];
    const packet = prepareMessagePacket({
      message,
      context: {
        sessionId: "session-1",
        openedPage: {
          title: "SkillHarbor",
          url: "https://example.com",
          summary: "summary",
          content: "content"
        },
        pendingRecommendation: {
          domain: "food",
          options: [],
          followUpQuestion: "想吃什么？",
          preferenceSignals: ["上海", "川菜"]
        },
        pendingAction: {
          kind: "send_mail",
          draft: {
            subject: "hello",
            body: "world"
          }
        }
      },
      availableSkills,
      availableAgentContracts
    });
    const capabilities = buildCapabilitySnapshot({
      browserAvailable: true,
      fileAvailable: false,
      mailAvailable: true,
      availableSkills
    });

    const soul: AssistantSoulProfile = {
      id: "test-soul",
      role: "test role",
      style: "test style",
      principles: ["p1"]
    };
    const runtimeContext = assembleChatRuntimeContext({
      message,
      packet,
      preferences,
      conversationSummary: "早期对话已围绕仓库解析展开",
      conversationHistory: [
        {
          role: "user",
          content: "上一轮问题",
          createdAt: "2026-04-01T00:00:00.000Z"
        }
      ],
      longTermMemories: [
        {
          key: "profile:name",
          content: "用户名字是张三",
          tags: ["profile"],
          score: 10,
          updatedAt: "2026-04-01T00:00:00.000Z"
        }
      ],
      soul,
      routingProfile: {
        id: "routing-1",
        notes: ["优先继承上下文"],
        rules: [
          {
            target: "skill_task",
            when: "请求与 skill 匹配"
          }
        ]
      },
      capabilities,
      availableSkills,
      availableAgentContracts
    });

    expect(runtimeContext.packet).toBe(packet);
    expect(runtimeContext.preferences.city).toBe("上海");
    expect(runtimeContext.preferences.cuisine).toBe("川菜");
    expect(runtimeContext.capabilities.mail.available).toBe(true);
    expect(runtimeContext.capabilities.localFile.available).toBe(false);
    expect(runtimeContext.conversationState.sessionId).toBe("session-1");
    expect(runtimeContext.conversationState.pendingActionKind).toBe("send_mail");
    expect(runtimeContext.conversationState.pendingRecommendationDomain).toBe("food");
    expect(runtimeContext.conversationState.openedPage?.title).toBe("SkillHarbor");
    expect(runtimeContext.conversationHistory[0]?.content).toBe("上一轮问题");
    expect(runtimeContext.longTermMemories[0]?.content).toBe("用户名字是张三");
    expect(runtimeContext.soul.id).toBe("test-soul");
    expect(runtimeContext.routingProfile.id).toBe("routing-1");
    expect(runtimeContext.conversationSummary).toContain("仓库解析");
    expect(runtimeContext.availableSkills[0]?.id).toBe("write-report");
  });

  test("runChatTurn passes assembled runtime context into intent analysis and chat reply", async () => {
    let capturedAnalyzeContext: Awaited<ReturnType<typeof assembleChatRuntimeContext>> | undefined;
    let capturedReplyContext: Awaited<ReturnType<typeof assembleChatRuntimeContext>> | undefined;

    const result = await runChatTurn(
      {
        message: "这个方案合理吗"
      },
      {
        analyzeIntent: vi.fn(async ({ runtimeContext }) => {
          capturedAnalyzeContext = runtimeContext;

          return {
            agent: "chat" as const,
            taskType: "conversation",
            confidence: 0.96,
            riskLevel: "low" as const,
            summary: "保持对话",
            slots: {},
            missingSlots: [],
            needsClarification: false,
            clarifyingQuestions: [],
            suggestedAction: "stay_in_chat" as const,
            diagnostics: {
              source: "llm" as const,
              chosenBy: "test",
              reasoningSummary: "test",
              rejectedCandidates: [],
              candidateAgents: ["chat"],
              candidateSkills: []
            }
          };
        }),
        reply: vi.fn(async (_message, runtimeContext) => {
          capturedReplyContext = runtimeContext;
          return "这是基于 runtime context 的回答";
        }),
        listSkills: vi.fn(async () => []),
        skillRegistry: {
          match: vi.fn(async () => undefined),
          list: vi.fn(async () => []),
          getById: vi.fn(async () => undefined)
        }
      }
    );

    expect(capturedAnalyzeContext?.message).toBe("这个方案合理吗");
    expect(capturedAnalyzeContext?.packet.message).toBe("这个方案合理吗");
    expect(capturedAnalyzeContext?.capabilities.browser.available).toBe(true);
    expect(capturedReplyContext?.packet.message).toBe("这个方案合理吗");
    expect(capturedReplyContext?.capabilities.browser.available).toBe(true);
    expect(result.reply).toBe("这是基于 runtime context 的回答");
  });

  test("runChatTurn injects conversation history, long-term memories, and soul into runtime context", async () => {
    let capturedAnalyzeContext: Awaited<ReturnType<typeof assembleChatRuntimeContext>> | undefined;

    await runChatTurn(
      {
        message: "继续详细解析",
        context: {
          sessionId: "session-history-1"
        }
      },
      {
        analyzeIntent: vi.fn(async ({ runtimeContext }) => {
          capturedAnalyzeContext = runtimeContext;

          return {
            agent: "chat" as const,
            taskType: "conversation",
            confidence: 0.96,
            riskLevel: "low" as const,
            summary: "保持对话",
            slots: {},
            missingSlots: [],
            needsClarification: false,
            clarifyingQuestions: [],
            suggestedAction: "stay_in_chat" as const
          };
        }),
        reply: vi.fn(async () => "ok"),
        listSkills: vi.fn(async () => []),
        skillRegistry: {
          match: vi.fn(async () => undefined),
          list: vi.fn(async () => []),
          getById: vi.fn(async () => undefined)
        },
        sessionMemoryStore: {
          appendTurn: vi.fn(),
          listRecentTurns: vi.fn(() => [
            {
              role: "user" as const,
              content: "帮我解析这个仓库 https://github.com/acme/rocket",
              createdAt: "2026-04-01T00:00:00.000Z"
            },
            {
              role: "assistant" as const,
              content: "已开始解析",
              createdAt: "2026-04-01T00:00:01.000Z"
            }
          ])
        },
        assistantMemoryStore: {
          observeFromMessage: vi.fn(),
          recall: vi.fn(() => [
            {
              key: "profile:preferred_name",
              content: "用户偏好被称呼为阿明",
              tags: ["profile"],
              score: 10,
              updatedAt: "2026-04-01T00:00:00.000Z"
            }
          ])
        },
        soulProfile: {
          id: "test-soul",
          role: "综合助手",
          style: "简洁",
          principles: ["连续上下文"]
        },
        routingProfile: {
          id: "routing-test",
          notes: ["按能力边界路由"],
          rules: [
            {
              target: "skill_task",
              when: "命中 skill"
            }
          ]
        }
      }
    );

    expect(capturedAnalyzeContext?.conversationHistory.length).toBe(2);
    expect(capturedAnalyzeContext?.conversationHistory[0]?.content).toContain("github.com/acme/rocket");
    expect(capturedAnalyzeContext?.longTermMemories[0]?.content).toContain("阿明");
    expect(capturedAnalyzeContext?.soul.id).toBe("test-soul");
    expect(capturedAnalyzeContext?.routingProfile.id).toBe("routing-test");
  });
});
