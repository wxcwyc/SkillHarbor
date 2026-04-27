import { executeFileOpen, type FileAdapter } from "../adapters/file-adapter";
import { sendMailDraft, type MailAdapter, type MailDraft } from "../adapters/mail-adapter";
import { type PublicLookupAdapter } from "../adapters/public-lookup-adapter";
import {
  executeRecommendationOption,
  type RecommendationAdapter,
  type RecommendationDomain
} from "../adapters/recommendation-adapter";
import type { ChatTurnResult } from "../types";
import { createChatRuntimeRunStore } from "./run-store";

type RuntimeExecutionAdapters = {
  file?: FileAdapter | null;
  mail?: MailAdapter | null;
  recommendation?: RecommendationAdapter | null;
  publicLookup?: PublicLookupAdapter | null;
};

type RuntimeExecutionAction =
  | {
      kind: "open_file";
      selectedName: string;
      path: string;
    }
  | {
      kind: "send_mail";
      draft: MailDraft;
    }
  | {
      kind: "recommendation_search";
      domain: RecommendationDomain;
      optionLabel: string;
      optionRationale: string;
      userMessage: string;
      preferenceSignals?: string[];
    }
  | {
      kind: "public_lookup";
      query: string;
      preferredSourceUrl?: string;
    };

function buildToolLabel(action: RuntimeExecutionAction) {
  if (action.kind === "open_file") {
    return `file:${action.selectedName}`;
  }

  if (action.kind === "send_mail") {
    return `mail:${action.draft.subject}`;
  }

  if (action.kind === "public_lookup") {
    return `public_lookup:${action.query}`;
  }

  return `recommendation:${action.domain}`;
}

function toSafeFailureReply(action: RuntimeExecutionAction): ChatTurnResult {
  const baseReply =
    action.kind === "open_file"
      ? "暂时没能完成文件打开。"
      : action.kind === "send_mail"
        ? "暂时没能完成邮件发送。"
        : action.kind === "public_lookup"
          ? "暂时没能完成公开信息查询。"
          : "暂时没能继续整理推荐候选结果。";

  return {
    mode: "chat",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["执行运行时动作", "遇到执行错误", "返回受控失败说明"],
    reply: `${baseReply} 你可以稍后重试，或换一种方式继续。`,
    nextContext: null
  };
}

export async function executeRuntimeAction(input: {
  runId: string;
  runtimeRuns: ReturnType<typeof createChatRuntimeRunStore>;
  action: RuntimeExecutionAction;
  adapters: RuntimeExecutionAdapters;
}): Promise<ChatTurnResult> {
  const toolLabel = buildToolLabel(input.action);

  input.runtimeRuns.appendEvent(input.runId, "tool_start", {
    message: toolLabel,
    payload: {
      type: "tool_call_started",
      tool: toolLabel
    }
  });

  try {
    if (input.action.kind === "open_file") {
      if (!input.adapters.file) {
        throw new Error("file adapter unavailable");
      }

      const opened = await executeFileOpen({
        path: input.action.path,
        adapter: input.adapters.file
      });

      input.runtimeRuns.appendEvent(input.runId, "tool_end", {
        message: toolLabel,
        payload: {
          type: "tool_call_finished",
          tool: toolLabel
        }
      });
      input.runtimeRuns.completeRun(input.runId, {
        reply: `已打开文件：${input.action.selectedName}`
      });

      return {
        mode: "action",
        action: "open_file",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["调用统一 execution runtime", "执行文件打开工具", "返回结构化结果"],
        reply: `已打开文件：${input.action.selectedName}`,
        artifact: {
          kind: "report",
          title: "文件打开结果",
          format: "markdown",
          content: `- Path: ${opened.path}`
        },
        nextContext: null
      };
    }

    if (input.action.kind === "send_mail") {
      if (!input.adapters.mail) {
        throw new Error("mail adapter unavailable");
      }

      const sent = await sendMailDraft({
        draft: input.action.draft,
        adapter: input.adapters.mail
      });

      input.runtimeRuns.appendEvent(input.runId, "tool_end", {
        message: toolLabel,
        payload: {
          type: "tool_call_finished",
          tool: toolLabel
        }
      });
      input.runtimeRuns.completeRun(input.runId, {
        reply: `邮件已发送，消息 ID：${sent.messageId}`
      });

      return {
        mode: "action",
        action: "send_mail",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["调用统一 execution runtime", "执行邮件发送工具", "返回发送结果"],
        reply: `邮件已发送，消息 ID：${sent.messageId}`,
        nextContext: null
      };
    }

    if (input.action.kind === "public_lookup") {
      if (!input.adapters.publicLookup) {
        throw new Error("public lookup adapter unavailable");
      }

      const lookedUp = await input.adapters.publicLookup.execute({
        query: input.action.query,
        preferredSourceUrl: input.action.preferredSourceUrl
      });

      input.runtimeRuns.appendEvent(input.runId, "tool_end", {
        message: toolLabel,
        payload: {
          type: "tool_call_finished",
          tool: toolLabel
        }
      });
      input.runtimeRuns.completeRun(input.runId, {
        reply: `我先替你找到了一批和“${input.action.query}”最相关的公开入口。`
      });

      return {
        mode: "action",
        action: "public_lookup",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["调用统一 execution runtime", "执行公开信息查询工具", "返回公开入口候选列表"],
        reply: `我先替你找到了一批和“${input.action.query}”最相关的公开入口。`,
        artifact: {
          kind: "list",
          title: lookedUp.title,
          items: lookedUp.items
        },
        nextContext: null
      };
    }

    if (!input.adapters.recommendation) {
      throw new Error("recommendation adapter unavailable");
    }

    const executed = await executeRecommendationOption({
      adapter: input.adapters.recommendation,
      domain: input.action.domain,
      optionLabel: input.action.optionLabel,
      optionRationale: input.action.optionRationale,
      userMessage: input.action.userMessage,
      preferenceSignals: input.action.preferenceSignals
    });

    input.runtimeRuns.appendEvent(input.runId, "tool_end", {
      message: toolLabel,
      payload: {
        type: "tool_call_finished",
        tool: toolLabel
      }
    });
    input.runtimeRuns.completeRun(input.runId, {
      reply: `已按“${input.action.optionLabel}”继续整理候选结果。`
    });

    return {
      mode: "action",
      action: "recommendation_search",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: ["调用统一 execution runtime", "执行 recommendation 工具", "返回候选列表"],
      reply: `已按“${input.action.optionLabel}”继续整理候选结果。`,
      artifact: {
        kind: "list",
        title: executed.title,
        items: executed.items
      },
      nextContext: null
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown runtime execution error";
    input.runtimeRuns.failRun(input.runId, message);
    return toSafeFailureReply(input.action);
  }
}
