"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import type { ChatRuntimeOverview, ChatTurnContext, ChatTurnResult } from "../../chat/types";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  result?: ChatTurnResult;
  sourceMessage?: string;
};

type ChatRunStatusPayload = {
  runId: string;
  sessionId: string;
  action?: string;
  status: NonNullable<ChatTurnResult["runtime"]>["status"];
  lifecycle?: NonNullable<ChatTurnResult["runtime"]>["lifecycle"] | null;
  events?: NonNullable<ChatTurnResult["runtime"]>["events"];
  result?: ChatTurnResult | null;
  error?: {
    message?: string;
  };
};

type ChatRuntimeStreamEvent = NonNullable<ChatTurnResult["runtime"]>["events"][number];
type PendingSkillExecutionPlan = Extract<
  NonNullable<ChatTurnContext["pendingAction"]>,
  { kind: "skill_execution_plan" }
>;
type ChatMemorySnapshotPayload = {
  sessionId?: string;
  conversationSummary?: string;
  conversationHistory: Array<{
    role: "user" | "assistant" | "system";
    content: string;
    createdAt: string;
  }>;
  longTermMemories: Array<{
    key: string;
    content: string;
    tags: string[];
    score: number;
    updatedAt: string;
  }>;
};

const CHAT_QUICK_PROMPTS = [
  "写一份本周值得关注的 GitHub Trending 项目简报",
  "帮我评估这个开源项目是否值得接入当前项目",
  "把这个需求拆成可执行的开发计划和任务清单"
] as const;

function formatRuntimeStatus(status: NonNullable<ChatTurnResult["runtime"]>["status"]) {
  switch (status) {
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    default:
      return status;
  }
}

function deriveRuntimeStage(result: ChatTurnResult | undefined) {
  const runtime = result?.runtime;

  if (!runtime) {
    return null;
  }

  if (runtime.status === "queued") {
    return "排队中";
  }

  if (runtime.status === "completed") {
    return "已完成";
  }

  if (runtime.status === "failed") {
    return "执行失败";
  }

  const latestEvent = [...runtime.events]
    .reverse()
    .find((event) =>
      event.payload?.type === "tool_call_started" ||
      event.payload?.type === "assistant_delta" ||
      event.payload?.type === "assistant_message"
    );

  if (latestEvent?.payload?.type === "tool_call_started") {
    return "调用工具";
  }

  if (
    latestEvent?.payload?.type === "assistant_delta" ||
    latestEvent?.payload?.type === "assistant_message"
  ) {
    return "正在生成回复";
  }

  return "思考中";
}

function getPendingSkillExecutionPlan(message: ChatMessage): PendingSkillExecutionPlan | null {
  if (message.role !== "assistant") {
    return null;
  }

  const pendingAction = message.result?.nextContext?.pendingAction;
  if (pendingAction?.kind !== "skill_execution_plan") {
    return null;
  }

  return pendingAction;
}

function renderSkillExecutionStageCard(plan: PendingSkillExecutionPlan) {
  const totalSteps = Math.max(1, plan.totalSteps);
  const completedSteps = Math.min(
    totalSteps,
    Math.max(0, plan.lastCompletedStep ?? plan.nextStep)
  );
  const currentStep = Math.min(totalSteps, Math.max(1, plan.nextStep + 1));
  const progressPercent = Math.round((completedSteps / totalSteps) * 100);
  const outputSummary = plan.lastOutputSummary?.trim();

  return (
    <div className="chat-skill-stage-card" role="status" aria-live="polite">
      <div className="chat-skill-stage-header">
        <strong>分阶段执行进度</strong>
        <span className="meta-chip">
          步骤 {currentStep}/{totalSteps}
        </span>
      </div>
      <div className="chat-skill-stage-progress" aria-hidden="true">
        <span style={{ width: `${progressPercent}%` }} />
      </div>
      <div className="chat-skill-stage-grid">
        <div>
          <strong>当前步骤</strong>
          <p>第 {currentStep} 步（待确认执行）</p>
        </div>
        <div>
          <strong>已完成</strong>
          <p>
            {completedSteps}/{totalSteps}
          </p>
        </div>
      </div>
      {plan.lastCompletedCommand ? (
        <div className="chat-skill-stage-command">
          <strong>上一步命令</strong>
          <p>{plan.lastCompletedCommand}</p>
        </div>
      ) : null}
      {outputSummary ? (
        <div className="chat-skill-stage-summary">
          <strong>上一步输出摘要</strong>
          <p>{outputSummary}</p>
        </div>
      ) : null}
      <small className="chat-skill-stage-tip">可直接回复“确认”或“继续”执行下一步。</small>
    </div>
  );
}

function formatRuntimeEvent(event: ChatRuntimeStreamEvent) {
  if (event.payload?.type === "assistant_delta") {
    return `assistant_delta: ${event.payload.text}`;
  }

  if (event.payload?.type === "tool_call_started") {
    return `tool_call_started: ${event.payload.tool}`;
  }

  if (event.payload?.type === "tool_call_finished") {
    return `tool_call_finished: ${event.payload.tool}`;
  }

  if (event.payload?.type === "assistant_message") {
    return `assistant_message: ${event.payload.text}`;
  }

  if (event.payload?.type === "error") {
    return `error: ${event.payload.text}`;
  }

  if (event.payload?.type === "lifecycle") {
    return `lifecycle: ${event.payload.phase}`;
  }

  return event.message ? `${event.kind}: ${event.message}` : event.kind;
}

const INITIAL_MESSAGES: ChatMessage[] = [];
const INSPECTOR_PANEL_ID = "chat-runtime-inspector-panel";
const MEMORY_PANEL_ID = "chat-memory-panel";
const COMPOSER_HINT_ID = "chat-composer-hint";

function buildQueuedResult(runId: string): ChatTurnResult {
  return {
    mode: "chat",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: [],
    reply: "任务已提交，正在处理中。",
    runId,
    runtime: {
      runId,
      status: "queued",
      lifecycle: {},
      events: []
    }
  };
}

function buildResultFromRunPayload(payload: ChatRunStatusPayload): ChatTurnResult | undefined {
  if (!payload.result) {
    return undefined;
  }

  return {
    ...payload.result,
    runId: payload.runId,
    runtime: {
      runId: payload.runId,
      status: payload.status,
      lifecycle: payload.lifecycle ?? {},
      events: payload.events ?? []
    }
  };
}

function renderArtifact(message: ChatMessage) {
  if (!message.result?.artifact) {
    return null;
  }

  const artifact = message.result.artifact;

  return (
    <div className="chat-result-card">
      <div className="chat-result-card-header">
        <strong>{artifact.title}</strong>
        <span className="meta-chip chat-result-meta">
          {artifact.kind === "report"
            ? artifact.format
            : artifact.kind === "table"
              ? `${artifact.rows.length} rows`
              : `${artifact.items.length} items`}
        </span>
      </div>
      {artifact.kind === "report" ? (
        <pre>{artifact.content}</pre>
      ) : artifact.kind === "table" ? (
        <div className="chat-table-wrapper">
          <table className="chat-table">
            <thead>
              <tr>
                {artifact.columns.map((column) => (
                  <th key={`${message.id}-${column}`}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {artifact.rows.map((row, index) => (
                <tr key={`${message.id}-${index}`}>
                  {artifact.columns.map((column) => (
                    <td key={`${message.id}-${index}-${column}`}>{row[column] ?? ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chat-result-list">
          {artifact.items.map((item) => (
            <article className="chat-result-item" key={`${item.source}-${item.href}`}>
              <div className="chat-result-item-top">
                <span className="signal-badge">{item.source}</span>
                <a href={item.href} target="_blank" rel="noreferrer">
                  打开来源
                </a>
              </div>
              <strong>{item.title}</strong>
              <p>{item.summary}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export function ChatView({ runtimeOverview }: {
  runtimeOverview?: ChatRuntimeOverview;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [draft, setDraft] = useState("");
  const [context, setContext] = useState<ChatTurnResult["nextContext"]>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [inspectedMessageId, setInspectedMessageId] = useState<string | null>(null);
  const [isMemoryPanelOpen, setIsMemoryPanelOpen] = useState(false);
  const [memorySnapshot, setMemorySnapshot] = useState<ChatMemorySnapshotPayload | null>(null);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memoryMutating, setMemoryMutating] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);
  const streamRefs = useRef(new Map<string, EventSource>());
  const threadRef = useRef<HTMLDivElement | null>(null);
  const threadBottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      streamRefs.current.forEach((stream) => {
        stream.close();
      });
      streamRefs.current.clear();
    };
  }, []);

  useEffect(() => {
    const thread = threadRef.current;
    const bottom = threadBottomRef.current;

    if (!thread || !bottom) {
      return;
    }

    const frame = requestAnimationFrame(() => {
      if (typeof bottom.scrollIntoView === "function") {
        bottom.scrollIntoView({
          block: "end"
        });
      }
    });

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [messages, isSubmitting]);

  const inspectedMessage = useMemo(
    () => messages.find((message) => message.id === inspectedMessageId),
    [messages, inspectedMessageId]
  );
  const trimmedDraftLength = draft.trim().length;

  const updateAssistantMessage = (messageId: string, nextMessage: Partial<ChatMessage>) => {
    setMessages((current) =>
      current.map((message) =>
        message.id === messageId
          ? {
              ...message,
              ...nextMessage
            }
          : message
      )
    );
  };

  const appendAssistantRuntimeEvent = (messageId: string, event: ChatRuntimeStreamEvent) => {
    setMessages((current) =>
      current.map((message) => {
        if (message.id !== messageId) {
          return message;
        }

        const currentResult = message.result;
        const currentRuntime = currentResult?.runtime;

        if (!currentRuntime) {
          return message;
        }

        return {
          ...message,
          content:
            event.payload?.type === "assistant_delta"
              ? `${message.content === "任务已提交，正在处理中。" ? "" : message.content}${event.payload.text}`
              : message.content,
          result: {
            ...currentResult,
            runtime: {
              ...currentRuntime,
              status: currentRuntime.status === "queued" ? "running" : currentRuntime.status,
              events: [...currentRuntime.events, event]
            }
          }
        };
      })
    );
  };

  const applyRunPayload = (messageId: string, payload: ChatRunStatusPayload) => {
    const result = buildResultFromRunPayload(payload);

    if (result?.nextContext) {
      setContext(result.nextContext);
    } else if (payload.sessionId) {
      setContext((current) => ({
        ...current,
        sessionId: payload.sessionId
      }));
    }

    if (payload.status === "completed" && result) {
      updateAssistantMessage(messageId, {
        content: result.reply,
        result
      });
      return "completed" as const;
    }

    if (payload.status === "failed") {
      updateAssistantMessage(messageId, {
        content: payload.error?.message ?? "执行失败。你可以稍后重试，或重新发起这个动作。",
        result
      });
      return "failed" as const;
    }

    updateAssistantMessage(messageId, {
      result: result ?? buildQueuedResult(payload.runId)
    });
    return "pending" as const;
  };

  const pollRunStatus = async (runId: string, messageId: string) => {
    while (true) {
      const response = await fetch(`/api/chat/runs/${runId}`, {
        method: "GET",
        cache: "no-store"
      });

      const payload = (await response.json()) as ChatRunStatusPayload;

      if (!response.ok) {
        updateAssistantMessage(messageId, {
          content: payload.error?.message ?? "运行状态读取失败。"
        });
        return;
      }

      if (applyRunPayload(messageId, payload) !== "pending") {
        return;
      }

      await new Promise((resolve) => {
        setTimeout(resolve, 750);
      });
    }
  };

  const streamRunStatus = async (runId: string, messageId: string) => {
    if (typeof EventSource === "undefined") {
      await pollRunStatus(runId, messageId);
      return;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      let fallbackStarted = false;
      const stream = new EventSource(`/api/chat/runs/${runId}/stream`);
      streamRefs.current.set(messageId, stream);

      const cleanup = () => {
        stream.close();
        streamRefs.current.delete(messageId);
      };

      const finish = () => {
        if (settled) {
          return;
        }
        settled = true;
        cleanup();
        resolve();
      };

      const fallbackToPolling = () => {
        if (settled || fallbackStarted) {
          return;
        }
        fallbackStarted = true;
        cleanup();
        void pollRunStatus(runId, messageId).then(() => {
          finish();
        });
      };

      const handleSnapshot = (event: Event) => {
        const payload = JSON.parse((event as MessageEvent<string>).data) as ChatRunStatusPayload;
        const state = applyRunPayload(messageId, payload);

        if (state !== "pending") {
          finish();
        }
      };

      const handleRuntimeEvent = (event: Event) => {
        const payload = JSON.parse((event as MessageEvent<string>).data) as ChatRuntimeStreamEvent;
        appendAssistantRuntimeEvent(messageId, payload);
      };

      stream.addEventListener("run.update", handleSnapshot);
      stream.addEventListener("run.completed", handleSnapshot);
      stream.addEventListener("run.failed", handleSnapshot);
      stream.addEventListener("runtime.event", handleRuntimeEvent);
      stream.onerror = () => {
        fallbackToPolling();
      };
    });
  };

  const submitMessage = (message: string, confirm = false) => {
    const trimmed = message.trim();

    if (!trimmed) {
      return;
    }

    void (async () => {
      const assistantMessageId = `assistant-${Date.now()}`;
      setIsSubmitting(true);

      if (!confirm) {
        setMessages((current) => [
          ...current,
          {
            id: `user-${current.length + 1}`,
            role: "user",
            content: trimmed
          }
        ]);
      }

      setMessages((current) => [
        ...current,
        {
          id: assistantMessageId,
          role: "assistant",
          content: "任务已提交，正在处理中。",
          result: buildQueuedResult("pending"),
          sourceMessage: trimmed
        }
      ]);

      const response = await fetch("/api/chat/runs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          message: trimmed,
          confirm,
          context
        })
      });

      const payload = (await response.json()) as {
        runId?: string;
        sessionId?: string;
        status?: NonNullable<ChatTurnResult["runtime"]>["status"];
        error?: string;
      };

      if (!response.ok || !payload.runId || !payload.sessionId) {
        updateAssistantMessage(assistantMessageId, {
          content: payload.error ?? "Chat request failed",
          result: undefined
        });
        setIsSubmitting(false);
        return;
      }

      setContext((current) => ({
        ...current,
        sessionId: payload.sessionId
      }));
      updateAssistantMessage(assistantMessageId, {
        result: {
          ...buildQueuedResult(payload.runId),
          runtime: {
            runId: payload.runId,
            status: payload.status ?? "queued",
            lifecycle: {},
            events: []
          }
        }
      });

      await streamRunStatus(payload.runId, assistantMessageId);
    })()
      .catch(() => {
        setIsSubmitting(false);
      })
      .finally(() => {
        setIsSubmitting(false);
      });
  };

  const submitDraft = () => {
    const currentDraft = draft;
    setDraft("");
    submitMessage(currentDraft);
  };

  const renderPublicLookupChoices = (message: ChatMessage) => {
    const pendingChoice = message.result?.nextContext?.pendingChoice;

    if (message.role !== "assistant" || pendingChoice?.kind !== "public_lookup" || pendingChoice.options.length === 0) {
      return null;
    }

    return (
      <div className="chat-choice-card">
        <div className="chat-choice-card-header">
          <strong>缩小范围</strong>
          <span className="meta-chip">Public Lookup</span>
        </div>
        <div className="chat-choice-grid">
          {pendingChoice.options.map((option, index) => (
            <button
              key={`${message.id}-${option.label}`}
              type="button"
              className="chat-choice-option"
              disabled={isSubmitting}
              aria-label={`继续：${option.label}`}
              onClick={() => submitMessage(`按第${index + 1}个方向继续`)}
            >
              <span className="chat-choice-index">{index + 1}</span>
              <span className="chat-choice-copy">
                <strong>{option.label}</strong>
                <small>{option.detail}</small>
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  };

  const loadMemorySnapshot = async () => {
    const params = new URLSearchParams();
    if (context?.sessionId) {
      params.set("sessionId", context.sessionId);
    }
    if (draft.trim()) {
      params.set("query", draft.trim());
    }

    setMemoryLoading(true);
    setMemoryError(null);
    try {
      const response = await fetch(`/api/chat/memories${params.toString() ? `?${params.toString()}` : ""}`, {
        method: "GET",
        cache: "no-store"
      });
      const payload = (await response.json()) as ChatMemorySnapshotPayload & {
        error?: string;
      };

      if (!response.ok) {
        setMemoryError(payload.error ?? "记忆读取失败。");
        return;
      }

      setMemorySnapshot(payload);
    } catch {
      setMemoryError("记忆读取失败。");
    } finally {
      setMemoryLoading(false);
    }
  };

  const deleteLongTermMemory = async (key: string) => {
    setMemoryMutating(true);
    setMemoryError(null);
    try {
      const response = await fetch("/api/chat/memories", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          scope: "long_term",
          mode: "delete_keys",
          keys: [key]
        })
      });
      if (!response.ok) {
        const payload = (await response.json()) as {
          error?: string;
        };
        setMemoryError(payload.error ?? "删除记忆失败。");
        return;
      }
      await loadMemorySnapshot();
    } catch {
      setMemoryError("删除记忆失败。");
    } finally {
      setMemoryMutating(false);
    }
  };

  const clearLongTermMemories = async () => {
    setMemoryMutating(true);
    setMemoryError(null);
    try {
      const response = await fetch("/api/chat/memories", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          scope: "long_term",
          mode: "clear_all"
        })
      });
      if (!response.ok) {
        const payload = (await response.json()) as {
          error?: string;
        };
        setMemoryError(payload.error ?? "清空长期记忆失败。");
        return;
      }
      await loadMemorySnapshot();
    } catch {
      setMemoryError("清空长期记忆失败。");
    } finally {
      setMemoryMutating(false);
    }
  };

  const clearSessionMemories = async () => {
    if (!context?.sessionId) {
      return;
    }

    setMemoryMutating(true);
    setMemoryError(null);
    try {
      const response = await fetch("/api/chat/memories", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          scope: "session",
          mode: "clear_session",
          sessionId: context.sessionId
        })
      });
      if (!response.ok) {
        const payload = (await response.json()) as {
          error?: string;
        };
        setMemoryError(payload.error ?? "清空会话记录失败。");
        return;
      }
      await loadMemorySnapshot();
    } catch {
      setMemoryError("清空会话记录失败。");
    } finally {
      setMemoryMutating(false);
    }
  };

  return (
    <div className="chat-workspace">
      <header className="chat-workspace-header">
        <div className="chat-workspace-title">
          <span className="chat-workspace-eyebrow">Copilot</span>
          <h1>Chat Copilot</h1>
          <p>OpenClaw 风格的独立聊天工作区</p>
        </div>
        <div className="chat-workspace-meta">
          <p>运行细节默认隐藏，按需展开。</p>
          <button
            type="button"
            className="chat-memory-trigger"
            aria-expanded={isMemoryPanelOpen}
            aria-controls={MEMORY_PANEL_ID}
            onClick={() => {
              setIsMemoryPanelOpen(true);
              void loadMemorySnapshot();
            }}
          >
            查看记忆
          </button>
          <Link href="/admin/model">管理模型连接</Link>
        </div>
      </header>

      <main className="chat-workspace-main">
        <section className="chat-thread-panel" aria-label="聊天线程">
          <div className="chat-thread" aria-live="polite" ref={threadRef}>
            {messages.length === 0 ? (
              <section className="chat-thread-empty" aria-label="开始对话提示">
                <strong>从一句任务开始</strong>
                <p>你可以直接描述目标，我会先判断是普通对话、信息查询，还是需要执行型流程。</p>
                <ul>
                  <li>示例：对比这两个技术方案，给出取舍建议。</li>
                  <li>示例：分析这个 GitHub 项目是否值得接入当前系统。</li>
                  <li>示例：把需求拆成可执行任务并按优先级排序。</li>
                </ul>
              </section>
            ) : null}
            {messages.map((message) => {
              const runtimeStatus = message.result?.runtime ? formatRuntimeStatus(message.result.runtime.status) : null;
              const runtimeStage = deriveRuntimeStage(message.result);
              const pendingSkillExecution = getPendingSkillExecutionPlan(message);

              return (
                <article
                  key={message.id}
                  className={`chat-message-row ${message.role === "assistant" ? "assistant" : "user"}`}
                >
                  <div className={`chat-message-bubble ${message.role}`}>
                    <div className="chat-message-topline">
                      <span className="signal-badge">
                        {message.role === "assistant" ? "Copilot" : "You"}
                      </span>
                      {message.result?.runtime ? (
                        <div className="chat-message-status">
                          <span className="meta-chip runtime-chip">{runtimeStatus}</span>
                          {runtimeStage ? <span className="meta-chip chat-stage-chip">{runtimeStage}</span> : null}
                          <button
                            type="button"
                            className="chat-runtime-toggle"
                            aria-expanded={inspectedMessageId === message.id}
                            aria-controls={INSPECTOR_PANEL_ID}
                            onClick={() => setInspectedMessageId(message.id)}
                          >
                            查看运行详情
                          </button>
                        </div>
                      ) : null}
                    </div>

                    <div className="chat-message-body">
                      <p>{message.content}</p>
                    </div>

                    {pendingSkillExecution ? renderSkillExecutionStageCard(pendingSkillExecution) : null}
                    {renderArtifact(message)}
                    {renderPublicLookupChoices(message)}

                    {message.result?.requiresConfirmation && message.sourceMessage ? (
                      <button
                        type="button"
                        className="chat-confirm"
                        onClick={() =>
                          submitMessage(
                            message.result?.nextContext?.pendingAction?.kind === "skill_execution_plan"
                              ? "确认"
                              : (message.sourceMessage ?? ""),
                            true
                          )
                        }
                        disabled={isSubmitting}
                      >
                        {message.result?.nextContext?.pendingAction?.kind === "skill_execution_plan"
                          ? "确认并执行下一步"
                          : "确认执行高风险任务"}
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
            <div className="chat-thread-bottom-anchor" ref={threadBottomRef} aria-hidden="true" />
          </div>

          <form
            className="chat-composer-dock"
            aria-label="消息输入工作区"
            onSubmit={(event) => {
              event.preventDefault();
              submitDraft();
            }}
          >
            <div className="chat-composer-header">
              <strong>发送给 Copilot</strong>
              <span>支持普通聊天、报告、网页整理和多轮续接。</span>
            </div>
            <div className="chat-quick-prompts" aria-label="快捷任务模板">
              {CHAT_QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="chat-quick-prompt"
                  onClick={() => setDraft(prompt)}
                  disabled={isSubmitting}
                >
                  {prompt}
                </button>
              ))}
            </div>
            <label htmlFor="chat-input">聊天输入框</label>
            <textarea
              id="chat-input"
              aria-label="聊天输入框"
              aria-describedby={COMPOSER_HINT_ID}
              value={draft}
              disabled={isSubmitting}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
                  event.preventDefault();
                  submitDraft();
                }
              }}
              placeholder="直接输入任务，例如：写一篇关于 AI 代理产品机会的分析报告"
              rows={4}
            />
            <div className="chat-composer-helper" id={COMPOSER_HINT_ID}>
              <span>快捷键：Ctrl/⌘ + Enter 发送</span>
              <span>{trimmedDraftLength} 字</span>
            </div>
            <div className="chat-actions">
              <button type="submit" disabled={isSubmitting || !draft.trim()}>
                {isSubmitting ? "处理中..." : "发送任务"}
              </button>
            </div>
          </form>
        </section>

        {inspectedMessage?.result?.runId ? (
          <aside
            className="chat-inspector-panel"
            id={INSPECTOR_PANEL_ID}
            role="dialog"
            aria-modal="false"
            aria-labelledby="chat-inspector-title"
            aria-label="运行详情面板"
          >
            <div className="chat-inspector-header">
              <div>
                <h2 id="chat-inspector-title">运行详情</h2>
                <p>当前查看的是这条 assistant 消息背后的 runtime 与 routing 信息。</p>
              </div>
              <button type="button" className="chat-inspector-close" onClick={() => setInspectedMessageId(null)}>
                关闭
              </button>
            </div>

            <div className="chat-runtime-grid">
              <div>
                <strong>Run ID</strong>
                <p>{inspectedMessage.result.runId}</p>
              </div>
              <div>
                <strong>状态</strong>
                <p>{formatRuntimeStatus(inspectedMessage.result.runtime?.status ?? "queued")}</p>
              </div>
              <div>
                <strong>阶段</strong>
                <p>{deriveRuntimeStage(inspectedMessage.result)}</p>
              </div>
            </div>

            {inspectedMessage.result.runtime?.lifecycle ? (
              <div className="chat-runtime-grid">
                {inspectedMessage.result.runtime.lifecycle.startedAt ? (
                  <div>
                    <strong>Started</strong>
                    <p>{inspectedMessage.result.runtime.lifecycle.startedAt}</p>
                  </div>
                ) : null}
                {inspectedMessage.result.runtime.lifecycle.endedAt ? (
                  <div>
                    <strong>Ended</strong>
                    <p>{inspectedMessage.result.runtime.lifecycle.endedAt}</p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {inspectedMessage.result.plan.length > 0 ? (
              <div className="chat-inspector-block">
                <strong>执行计划</strong>
                <ol className="chat-plan-list">
                  {inspectedMessage.result.plan.map((step) => (
                    <li key={`${inspectedMessage.id}-${step}`}>{step}</li>
                  ))}
                </ol>
              </div>
            ) : null}

            {inspectedMessage.result.runtime?.events.length ? (
              <div className="chat-inspector-block">
                <strong>事件</strong>
                <ul>
                  {inspectedMessage.result.runtime.events.map((event, index) => (
                    <li key={`${inspectedMessage.id}-runtime-${event.kind}-${index}`}>
                      {formatRuntimeEvent(event)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {inspectedMessage.result.debug?.intentDiagnostics ? (
              <div className="chat-inspector-block">
                <strong>内部路由诊断</strong>
                {inspectedMessage.result.debug.routing ? (
                  <div className="chat-debug-grid">
                    <div>
                      <strong>主 Agent</strong>
                      <p>{inspectedMessage.result.debug.routing.mainAgent}</p>
                    </div>
                    <div>
                      <strong>当前子 Agent</strong>
                      <p>{inspectedMessage.result.debug.routing.childAgent}</p>
                    </div>
                    {inspectedMessage.result.debug.routing.decisionPolicySkill ? (
                      <div>
                        <strong>决策 System Skill</strong>
                        <p>{inspectedMessage.result.debug.routing.decisionPolicySkill}</p>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="chat-debug-grid">
                  <div>
                    <strong>来源</strong>
                    <p>{inspectedMessage.result.debug.intentDiagnostics.source}</p>
                  </div>
                  <div>
                    <strong>选路依据</strong>
                    <p>{inspectedMessage.result.debug.intentDiagnostics.chosenBy}</p>
                  </div>
                </div>
                <div className="chat-inspector-subblock">
                  <strong>说明</strong>
                  <p>{inspectedMessage.result.debug.intentDiagnostics.reasoningSummary}</p>
                </div>
                {inspectedMessage.result.debug.intentDiagnostics.candidateAgents.length > 0 ? (
                  <div className="chat-inspector-subblock">
                    <strong>候选 Agents</strong>
                    <ul>
                      {inspectedMessage.result.debug.intentDiagnostics.candidateAgents.map((candidate) => (
                        <li key={`${inspectedMessage.id}-agent-${candidate}`}>{candidate}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {inspectedMessage.result.debug.intentDiagnostics.candidateSkills.length > 0 ? (
                  <div className="chat-inspector-subblock">
                    <strong>候选 Skills</strong>
                    <ul>
                      {inspectedMessage.result.debug.intentDiagnostics.candidateSkills.map((candidate) => (
                        <li key={`${inspectedMessage.id}-skill-${candidate}`}>{candidate}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {inspectedMessage.result.debug.intentDiagnostics.rejectedCandidates.length > 0 ? (
                  <div className="chat-inspector-subblock">
                    <strong>未采用候选</strong>
                    <ul>
                      {inspectedMessage.result.debug.intentDiagnostics.rejectedCandidates.map((candidate) => (
                        <li key={`${inspectedMessage.id}-${candidate}`}>{candidate}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : null}

            {runtimeOverview ? (
              <div className="chat-inspector-block">
                <strong>工作区 Runtime 概览</strong>
                <div className="chat-inspector-subblock">
                  <strong>{runtimeOverview.mainAgent.name}</strong>
                  <p>{runtimeOverview.mainAgent.description}</p>
                </div>
                {runtimeOverview.decisionPolicySkill ? (
                  <div className="chat-inspector-subblock">
                    <strong>{runtimeOverview.decisionPolicySkill.name}</strong>
                    <p>{runtimeOverview.decisionPolicySkill.description}</p>
                  </div>
                ) : null}
                <div className="chat-inspector-subblock">
                  <strong>子 Agents</strong>
                  <ul>
                    {runtimeOverview.childAgents.map((agent) => (
                      <li key={agent.id}>
                        {agent.name}: {agent.description}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="chat-inspector-subblock">
                  <strong>Skills</strong>
                  <ul>
                    {runtimeOverview.availableSkills.map((skill) => (
                      <li key={skill.id}>
                        {skill.name} ({skill.layer}): {skill.description}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}

            <a href={`/api/chat/runs/${inspectedMessage.result.runId}`} target="_blank" rel="noreferrer">
              查看运行状态 JSON
            </a>
          </aside>
        ) : null}

        {isMemoryPanelOpen ? (
          <aside
            className="chat-memory-panel"
            id={MEMORY_PANEL_ID}
            role="dialog"
            aria-modal="false"
            aria-labelledby="chat-memory-title"
            aria-label="记忆面板"
          >
            <div className="chat-memory-header">
              <div>
                <h2 id="chat-memory-title">记忆面板</h2>
                <p>查看并管理会话上下文与长期记忆。</p>
              </div>
              <button
                type="button"
                className="chat-inspector-close"
                onClick={() => setIsMemoryPanelOpen(false)}
              >
                关闭
              </button>
            </div>

            <div className="chat-memory-actions">
              <button
                type="button"
                className="chat-memory-action"
                onClick={() => {
                  void loadMemorySnapshot();
                }}
                disabled={memoryLoading || memoryMutating}
              >
                刷新
              </button>
              <button
                type="button"
                className="chat-memory-action danger"
                onClick={() => {
                  void clearLongTermMemories();
                }}
                disabled={memoryLoading || memoryMutating}
              >
                清空长期记忆
              </button>
              <button
                type="button"
                className="chat-memory-action danger"
                onClick={() => {
                  void clearSessionMemories();
                }}
                disabled={memoryLoading || memoryMutating || !context?.sessionId}
              >
                清空当前会话
              </button>
            </div>

            {memoryError ? <p className="chat-memory-error">{memoryError}</p> : null}
            {memoryLoading ? <p className="chat-memory-loading">记忆加载中...</p> : null}
            {!memoryLoading && !memorySnapshot ? (
              <p className="chat-memory-empty">还没有可展示的记忆。</p>
            ) : null}

            {memorySnapshot?.conversationSummary ? (
              <div className="chat-memory-block">
                <strong>会话摘要</strong>
                <p>{memorySnapshot.conversationSummary}</p>
              </div>
            ) : null}

            <div className="chat-memory-block">
              <strong>会话上下文</strong>
              {memorySnapshot?.conversationHistory.length ? (
                <div className="chat-memory-history">
                  {memorySnapshot.conversationHistory.map((turn, index) => (
                    <article key={`${turn.createdAt}-${index}`} className="chat-memory-turn">
                      <div className="chat-memory-turn-top">
                        <span className="meta-chip">{turn.role}</span>
                        <small>{turn.createdAt}</small>
                      </div>
                      <p>{turn.content}</p>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="chat-memory-empty">当前会话还没有可用历史。</p>
              )}
            </div>

            <div className="chat-memory-block">
              <strong>长期记忆</strong>
              {memorySnapshot?.longTermMemories.length ? (
                <div className="chat-memory-list">
                  {memorySnapshot.longTermMemories.map((memory) => (
                    <article key={memory.key} className="chat-memory-item">
                      <div className="chat-memory-item-top">
                        <span className="meta-chip">{memory.key}</span>
                        <button
                          type="button"
                          className="chat-memory-inline-action"
                          disabled={memoryLoading || memoryMutating}
                          onClick={() => {
                            void deleteLongTermMemory(memory.key);
                          }}
                        >
                          忘记这条
                        </button>
                      </div>
                      <p>{memory.content}</p>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="chat-memory-empty">暂无长期记忆。</p>
              )}
            </div>
          </aside>
        ) : null}
      </main>
    </div>
  );
}
