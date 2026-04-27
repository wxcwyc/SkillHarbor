import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { ChatView } from "../../src/ui/chat/chat-view";

const fetchMock = vi.fn();
const eventSourceInstances: EventSourceMock[] = [];

class EventSourceMock {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;

  readonly url: string;
  readonly withCredentials: boolean;
  readyState = EventSourceMock.CONNECTING;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  private readonly listeners = new Map<string, Set<(event: MessageEvent) => void>>();

  constructor(url: string, init?: EventSourceInit) {
    this.url = url;
    this.withCredentials = init?.withCredentials ?? false;
    eventSourceInstances.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    const listeners = this.listeners.get(type) ?? new Set();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.get(type)?.delete(listener);
  }

  close() {
    this.readyState = EventSourceMock.CLOSED;
  }

  emit(type: string, payload: unknown) {
    const event = {
      data: JSON.stringify(payload)
    } as MessageEvent;

    this.listeners.get(type)?.forEach((listener) => {
      listener(event);
    });

    if (type === "message" && this.onmessage) {
      this.onmessage(event);
    }
  }
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", EventSourceMock);
  eventSourceInstances.length = 0;
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("ChatView", () => {
  test("renders the chat as a dedicated workspace instead of a signal deck content page", () => {
    render(<ChatView />);

    expect(screen.getByRole("heading", { name: "Chat Copilot" })).toBeInTheDocument();
    expect(screen.getByText("OpenClaw 风格的独立聊天工作区")).toBeInTheDocument();
    expect(screen.getByText("运行细节默认隐藏，按需展开。")).toBeInTheDocument();
    expect(screen.getByText("从一句任务开始")).toBeInTheDocument();
    expect(screen.getByLabelText("聊天线程")).toBeInTheDocument();
    expect(screen.getByLabelText("消息输入工作区")).toBeInTheDocument();
    expect(screen.queryByText("这里是通用 Chat Copilot。你可以正常聊天，也可以直接下达任务，例如“写一篇关于 AI 代理产品机会的分析报告”。")).not.toBeInTheDocument();
    expect(screen.queryByText("统一入口，既能正常对话，也能进入可执行任务流。第一版先支持普通问答、报告生成和高风险确认。")).not.toBeInTheDocument();
  });

  test("keeps the composer in a dedicated dock below the scrollable thread region", () => {
    render(<ChatView />);

    const threadPanel = screen.getByLabelText("聊天线程");
    expect(threadPanel).toHaveClass("chat-thread-panel");
    expect(threadPanel.querySelector(".chat-thread")).toBeTruthy();
    expect(screen.getByLabelText("消息输入工作区")).toHaveClass("chat-composer-dock");
    expect(screen.getByLabelText("消息输入工作区").previousElementSibling).toHaveClass("chat-thread");
  });

  test("renders public lookup scope cards and clicking one submits the scoped follow-up", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({
          runId: "chat_run_async_3",
          sessionId: "chat_session_async_3",
          status: "queued"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({
          runId: "chat_run_async_4",
          sessionId: "chat_session_async_3",
          status: "queued"
        })
      });

    render(<ChatView />);

    fireEvent.change(screen.getByLabelText("聊天输入框"), {
      target: {
        value: "YouTube 当前最火前10"
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    await waitFor(() => {
      expect(eventSourceInstances).toHaveLength(1);
    });

    eventSourceInstances[0]?.emit("run.completed", {
      runId: "chat_run_async_3",
      sessionId: "chat_session_async_3",
      status: "completed",
      lifecycle: {
        startedAt: "2026-03-27T10:00:00.000Z",
        endedAt: "2026-03-27T10:00:01.000Z"
      },
      events: [
        {
          kind: "start",
          createdAt: "2026-03-27T10:00:00.000Z"
        },
        {
          kind: "end",
          createdAt: "2026-03-27T10:00:01.000Z"
        }
      ],
      result: {
        mode: "action" as const,
        action: "public_lookup" as const,
        riskLevel: "low" as const,
        requiresConfirmation: false,
        plan: ["公开查询"],
        reply: "我先替你找到了一批和“YouTube 当前最火前10”最相关的公开入口。\n\n如果你想缩小范围，也可以直接回：\n1. YouTube 全球综合前10\n2. YouTube 美国音乐前10\n3. YouTube 日本综合前10",
        artifact: {
          kind: "list" as const,
          title: "YouTube 热门候选结果",
          items: [
            {
              title: "Trending",
              source: "youtube.com",
              href: "https://www.youtube.com/feed/trending",
              summary: "summary"
            }
          ]
        },
        nextContext: {
          sessionId: "chat_session_async_3",
          pendingChoice: {
            kind: "public_lookup" as const,
            baseQuery: "YouTube 当前最火前10",
            sourceReply: "我先替你找到了一批和“YouTube 当前最火前10”最相关的公开入口。",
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
      }
    });

    await waitFor(() => {
      expect(screen.getByText("YouTube 全球综合前10")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "继续：YouTube 美国音乐前10" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    const secondCall = fetchMock.mock.calls[1];
    expect(secondCall?.[0]).toBe("/api/chat/runs");
    expect(typeof secondCall?.[1]?.body).toBe("string");
    expect(String(secondCall?.[1]?.body)).toContain("按第2个方向继续");
  });

  test("renders skill checkpoint stage card with step progress and summary", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 202,
      json: async () => ({
        runId: "chat_run_async_skill_checkpoint",
        sessionId: "chat_session_skill_checkpoint",
        status: "queued"
      })
    });

    render(<ChatView />);

    fireEvent.change(screen.getByLabelText("聊天输入框"), {
      target: {
        value: "继续执行 skill"
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    await waitFor(() => {
      expect(eventSourceInstances).toHaveLength(1);
    });

    eventSourceInstances[0]?.emit("run.completed", {
      runId: "chat_run_async_skill_checkpoint",
      sessionId: "chat_session_skill_checkpoint",
      status: "completed",
      lifecycle: {
        startedAt: "2026-04-01T10:00:00.000Z",
        endedAt: "2026-04-01T10:00:01.000Z"
      },
      events: [
        {
          kind: "start",
          createdAt: "2026-04-01T10:00:00.000Z"
        },
        {
          kind: "end",
          createdAt: "2026-04-01T10:00:01.000Z"
        }
      ],
      result: {
        mode: "action",
        action: "skill",
        riskLevel: "low",
        requiresConfirmation: true,
        plan: ["执行当前 checkpoint", "记录阶段结果", "等待确认后继续下一步"],
        reply: "已完成第 1/2 步，等待继续。",
        nextContext: {
          sessionId: "chat_session_skill_checkpoint",
          pendingAction: {
            kind: "skill_execution_plan",
            skillId: "hot-videos",
            originalMessage: "继续执行 skill",
            templateRaws: ["python3 scripts/step1.py", "python3 scripts/step2.py"],
            nextStep: 1,
            totalSteps: 2,
            lastCompletedStep: 1,
            lastCompletedCommand: "python3 scripts/step1.py",
            lastOutputSummary: "step1 done"
          }
        }
      }
    });

    await waitFor(() => {
      expect(screen.getByText("分阶段执行进度")).toBeInTheDocument();
    });

    expect(screen.getByText("步骤 2/2")).toBeInTheDocument();
    expect(screen.getByText("上一步输出摘要")).toBeInTheDocument();
    expect(screen.getByText("step1 done")).toBeInTheDocument();
    expect(screen.getByText("python3 scripts/step1.py")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "确认并执行下一步" })).toBeInTheDocument();
  });

  test("submits a chat run and hydrates the completed result from server-sent events", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 202,
      json: async () => ({
        runId: "chat_run_async_1",
        sessionId: "chat_session_async_1",
        status: "queued"
      })
    });

    render(<ChatView />);

    fireEvent.change(screen.getByLabelText("聊天输入框"), {
      target: {
        value: "写一篇关于 AI 代理的分析报告"
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    await waitFor(() => {
      expect(eventSourceInstances).toHaveLength(1);
    });

    expect(screen.getByText("排队中")).toBeInTheDocument();
    expect(screen.queryByText("Run ID")).not.toBeInTheDocument();

    eventSourceInstances[0]?.emit("runtime.event", {
      kind: "assistant_delta",
      createdAt: "2026-03-26T10:00:00.250Z",
      payload: {
        type: "assistant_delta",
        text: "报告正在生成"
      }
    });

    await waitFor(() => {
      expect(screen.getByText("报告正在生成")).toBeInTheDocument();
    });

    expect(screen.getByText("正在生成回复")).toBeInTheDocument();

    eventSourceInstances[0]?.emit("runtime.event", {
      kind: "tool_start",
      createdAt: "2026-03-26T10:00:00.500Z",
      payload: {
        type: "tool_call_started",
        tool: "report:ai-agent"
      }
    });

    await waitFor(() => {
      expect(screen.getByText("调用工具")).toBeInTheDocument();
    });

    eventSourceInstances[0]?.emit("run.completed", {
      runId: "chat_run_async_1",
      sessionId: "chat_session_async_1",
      status: "completed",
      lifecycle: {
        startedAt: "2026-03-26T10:00:00.000Z",
        endedAt: "2026-03-26T10:00:01.000Z"
      },
      events: [
        {
          kind: "start",
          createdAt: "2026-03-26T10:00:00.000Z"
        },
        {
          kind: "assistant_delta",
          createdAt: "2026-03-26T10:00:00.250Z",
          payload: {
            type: "assistant_delta",
            text: "报告正在生成"
          }
        },
        {
          kind: "tool_start",
          createdAt: "2026-03-26T10:00:00.500Z",
          payload: {
            type: "tool_call_started",
            tool: "report:ai-agent"
          }
        },
        {
          kind: "end",
          createdAt: "2026-03-26T10:00:01.000Z"
        }
      ],
      result: {
        mode: "action",
        action: "write_report",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["生成报告"],
        reply: "报告已生成。",
        artifact: {
          kind: "report",
          title: "AI 代理报告",
          format: "markdown",
          content: "# AI 代理报告"
        },
        nextContext: {
          sessionId: "chat_session_async_1"
        }
      }
    });

    await waitFor(() => {
      expect(screen.getByText("报告已生成。")).toBeInTheDocument();
    });

    expect(screen.getByText("已完成")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "查看运行详情" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "查看运行详情" }));

    await waitFor(() => {
      expect(screen.getByText("tool_call_started: report:ai-agent")).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/chat/runs",
      expect.objectContaining({
        method: "POST"
      })
    );
    expect(eventSourceInstances[0]?.url).toBe("/api/chat/runs/chat_run_async_1/stream");
    expect(screen.getByText("AI 代理报告")).toBeInTheDocument();
  });

  test("falls back to run status polling when EventSource is unavailable", async () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 202,
        json: async () => ({
          runId: "chat_run_async_2",
          sessionId: "chat_session_async_2",
          status: "queued"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          runId: "chat_run_async_2",
          sessionId: "chat_session_async_2",
          status: "completed",
          lifecycle: {
            startedAt: "2026-03-26T10:00:00.000Z",
            endedAt: "2026-03-26T10:00:01.000Z"
          },
          events: [
            {
              kind: "start",
              createdAt: "2026-03-26T10:00:00.000Z"
            },
            {
              kind: "end",
              createdAt: "2026-03-26T10:00:01.000Z"
            }
          ],
          result: {
            mode: "action",
            action: "write_report",
            riskLevel: "low",
            requiresConfirmation: false,
            plan: ["生成报告"],
            reply: "报告已生成。",
            artifact: {
              kind: "report",
              title: "AI 代理报告",
              format: "markdown",
              content: "# AI 代理报告"
            },
            nextContext: {
              sessionId: "chat_session_async_2"
            }
          }
        })
      });

    render(<ChatView />);

    fireEvent.change(screen.getByLabelText("聊天输入框"), {
      target: {
        value: "写一篇关于 AI 代理的分析报告"
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    await waitFor(() => {
      expect(screen.getByText("报告已生成。")).toBeInTheDocument();
    });

    expect(screen.getByText("已完成")).toBeInTheDocument();

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/chat/runs",
      expect.objectContaining({
        method: "POST"
      })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/chat/runs/chat_run_async_2",
      expect.any(Object)
    );
  });

  test("renders internal routing diagnostics in a collapsed debug panel", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 202,
      json: async () => ({
        runId: "chat_run_123",
        sessionId: "chat_session_123",
        status: "queued"
      })
    });

    const completedPayload = {
      runId: "chat_run_123",
      sessionId: "chat_session_123",
      status: "completed",
      lifecycle: {
        startedAt: "2026-03-26T10:00:00.000Z",
        endedAt: "2026-03-26T10:00:01.000Z"
      },
      events: [
        {
          kind: "start",
          createdAt: "2026-03-26T10:00:00.000Z"
        },
        {
          kind: "end",
          createdAt: "2026-03-26T10:00:01.000Z"
        }
      ],
      result: {
        mode: "chat" as const,
        riskLevel: "low" as const,
        requiresConfirmation: false,
        plan: ["理解问题", "生成回复"],
        reply: "这是带调试信息的回复。",
        debug: {
          routing: {
            mainAgent: "main-router",
            childAgent: "skill_task",
            decisionPolicySkill: "decision-policy"
          },
          intentDiagnostics: {
            source: "fallback",
            chosenBy: "fallback:skill_summary:planning-with-files",
            reasoningSummary: "Selected skill_task because the skill summary description matched the message.",
            rejectedCandidates: ["contract:report"],
            candidateAgents: ["report"],
            candidateSkills: ["planning-with-files"]
          }
        }
      }
    };

    render(
      <ChatView
        runtimeOverview={{
          mainAgent: {
            id: "main-router",
            name: "Main Routing Agent",
            description: "统一负责意图分析、决策和 handoff。"
          },
          childAgents: [
            {
              id: "chat",
              name: "chat",
              description: "普通对话与兜底回复"
            },
            {
              id: "browser_crawl",
              name: "browser_crawl",
              description: "入口页分析与多页面 crawl"
            },
            {
              id: "skill_task",
              name: "skill_task",
              description: "skill 驱动的固定子 agent"
            }
          ],
          decisionPolicySkill: {
            id: "decision-policy",
            name: "decision-policy",
            description: "Use when the main agent must choose whether to execute, ask follow-up questions, confirm risk, or hand off to a child agent from a user's message and the current session state."
          },
          availableSkills: [
            {
              id: "planning-with-files",
              name: "planning-with-files",
              description: "适用于拆解多步骤项目、规划执行阶段和跟踪进度。",
              layer: "system"
            },
            {
              id: "find-skills",
              name: "find-skills",
              description: "List project skills",
              layer: "system"
            }
          ]
        }}
      />
    );

    fireEvent.change(screen.getByLabelText("聊天输入框"), {
      target: {
        value: "帮我把这个多步骤项目拆解成执行计划"
      }
    });
    fireEvent.click(screen.getByRole("button", { name: "发送任务" }));

    await waitFor(() => {
      expect(eventSourceInstances).toHaveLength(1);
    });

    eventSourceInstances[0]?.emit("run.completed", completedPayload);

    await waitFor(() => {
      expect(screen.getByText("这是带调试信息的回复。")).toBeInTheDocument();
    });

    expect(screen.getAllByText("Completed").length).toBeGreaterThan(0);
    expect(screen.queryByText("Run ID")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "查看运行详情" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "查看运行详情" }));

    expect(screen.getByText("运行详情")).toBeInTheDocument();
    expect(screen.getByText("Run ID")).toBeInTheDocument();
    expect(screen.getByText("chat_run_123")).toBeInTheDocument();
    expect(screen.getByText("查看运行状态 JSON")).toBeInTheDocument();
    expect(screen.getByText("内部路由诊断")).toBeInTheDocument();
    expect(screen.getByText("Main Routing Agent")).toBeInTheDocument();
    expect(screen.getAllByText("decision-policy").length).toBeGreaterThan(0);
    expect(screen.getAllByText("planning-with-files").length).toBeGreaterThan(0);
    expect(screen.getByText("当前子 Agent")).toBeInTheDocument();
    expect(screen.getByText("skill_task")).toBeInTheDocument();
    expect(screen.getByText("fallback:skill_summary:planning-with-files")).toBeInTheDocument();
    expect(screen.getByText(/contract:report/)).toBeInTheDocument();
    expect(screen.getByText("候选 Agents")).toBeInTheDocument();
    expect(screen.getByText("report")).toBeInTheDocument();
    expect(screen.getByText("候选 Skills")).toBeInTheDocument();
    expect(screen.getByText("planning-with-files")).toBeInTheDocument();
  });

  test("opens memory panel, loads memories, and can delete one long-term memory", async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          sessionId: "chat_session_mem_ui",
          conversationHistory: [],
          longTermMemories: [
            {
              key: "explicit:repo",
              content: "我的常用仓库是 https://github.com/acme/rocket",
              tags: ["user-explicit"],
              score: 10,
              updatedAt: "2026-04-01T00:00:00.000Z"
            }
          ]
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          scope: "long_term",
          mode: "delete_keys",
          removed: 1
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          sessionId: "chat_session_mem_ui",
          conversationHistory: [],
          longTermMemories: []
        })
      });

    render(<ChatView />);

    const memoryButton = screen.getByRole("button", { name: "查看记忆" });
    expect(memoryButton).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(memoryButton);

    await waitFor(() => {
      expect(screen.getByText("记忆面板")).toBeInTheDocument();
      expect(screen.getByText("我的常用仓库是 https://github.com/acme/rocket")).toBeInTheDocument();
    });
    expect(memoryButton).toHaveAttribute("aria-expanded", "true");
    expect(memoryButton).toHaveAttribute("aria-controls", "chat-memory-panel");

    fireEvent.click(screen.getByRole("button", { name: "忘记这条" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(screen.getByText("暂无长期记忆。")).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/chat/memories",
      expect.objectContaining({
        method: "GET"
      })
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/chat/memories",
      expect.objectContaining({
        method: "DELETE"
      })
    );
  });
});
