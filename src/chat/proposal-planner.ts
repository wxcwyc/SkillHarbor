import type { AssistantPolicyResult, AssistantTask } from "./intent-schema";
import type { PreparedMessagePacket } from "./preflight";
import type { ChatTurnResult } from "./types";
import type { CapabilitySnapshot } from "./capability-snapshot";

function buildDraftReply(task: AssistantTask) {
  if (task.intentKind === "reply" && task.targetKind === "email") {
    return {
      plan: ["识别为邮件回复请求", "按草稿优先策略处理", "先起草邮件回复，确认后再发送"],
      reply:
        "我会先起草邮件回复，不会直接发送。把原邮件内容、你想表达的核心意思，或者希望采用的语气告诉我，我先给你一版邮件回复草稿。"
    };
  }

  return {
    plan: ["识别请求目标", "按建议优先模式处理", "先给出草稿或提议"],
    reply: "我会先给你一个可确认的草稿或执行提议，再继续后续动作。"
  };
}

function buildMissingCapabilityReply(task: AssistantTask) {
  if (task.intentKind === "open" && task.targetKind === "file") {
    return {
      plan: ["识别为本地文件操作", "发现当前缺少对应执行能力", "等待接入本地文件执行能力后再继续"],
      reply:
        "我已经识别到你是想打开本地文件，但当前还没有接入本地文件执行能力。等 file adapter 接进来后，我可以先帮你定位目标文件，再请你确认打开。"
    };
  }

  if (task.intentKind === "reply" && task.targetKind === "email") {
    return {
      plan: ["识别为邮件处理请求", "发现当前缺少发送执行能力", "先停留在草稿阶段"],
      reply: "我现在可以先帮你起草邮件内容，但当前还没有接入邮件发送执行能力。"
    };
  }

  if (task.intentKind === "find" && task.targetKind === "website") {
    return {
      plan: ["识别为公开信息检索", "发现当前缺少浏览器执行能力", "等待浏览器执行能力可用后再继续"],
      reply: "我已经理解你的检索目标，但当前还没有接入浏览器执行能力。"
    };
  }

  return {
    plan: ["识别请求目标", "发现当前缺少执行能力", "先说明边界并等待后续接入"],
    reply: "我已经理解你的目标，但当前还没有接入对应的执行能力。"
  };
}

export function shouldUseAssistantProposal(input: {
  task: AssistantTask;
  policy: AssistantPolicyResult;
  capabilities: CapabilitySnapshot;
}) {
  const { task, policy, capabilities } = input;

  if (policy.mode === "draft_only") {
    return true;
  }

  if (task.intentKind === "open" && task.targetKind === "file" && !capabilities.localFile.available) {
    return true;
  }

  if (task.intentKind === "reply" && task.targetKind === "email" && !capabilities.mail.available) {
    return true;
  }

  if (task.intentKind === "find" && task.targetKind === "website" && !capabilities.browser.available) {
    return true;
  }

  return false;
}

export function buildAssistantProposal(input: {
  packet: PreparedMessagePacket;
  task: AssistantTask;
  policy: AssistantPolicyResult;
  capabilities: CapabilitySnapshot;
}): ChatTurnResult {
  const { task, policy, capabilities } = input;

  if (policy.mode === "draft_only") {
    const draft = buildDraftReply(task);
    return {
      mode: "chat",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: draft.plan,
      reply: draft.reply,
      nextContext: null
    };
  }

  if (task.intentKind === "open" && task.targetKind === "file" && !capabilities.localFile.available) {
    const result = buildMissingCapabilityReply(task);
    return {
      mode: "chat",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: result.plan,
      reply: result.reply,
      nextContext: null
    };
  }

  if (task.intentKind === "reply" && task.targetKind === "email" && !capabilities.mail.available) {
    const result = buildMissingCapabilityReply(task);
    return {
      mode: "chat",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: result.plan,
      reply: result.reply,
      nextContext: null
    };
  }

  if (task.intentKind === "find" && task.targetKind === "website" && !capabilities.browser.available) {
    const result = buildMissingCapabilityReply(task);
    return {
      mode: "chat",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: result.plan,
      reply: result.reply,
      nextContext: null
    };
  }

  return {
    mode: "chat",
    riskLevel: "low",
    requiresConfirmation: false,
    plan: ["理解你的目标", "当前先给出建议性回复", "等待你进一步确认"],
    reply: "我已经理解你的目标，下一步我会先给出建议或执行提议，再继续具体动作。",
    nextContext: null
  };
}
