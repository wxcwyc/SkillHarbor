import type { ChildAgentContractSummary } from "./agent-contracts";
import type { IntentRiskLevel, PendingTaskState } from "./intent-schema";
import { loadAssistantPreflightProfile } from "./preflight-profile";
import type { ChatTurnContext, LoadedProjectSkill, ProjectSkillSummary } from "./types";

const PREFLIGHT_PROFILE = loadAssistantPreflightProfile();
const URL_PATTERN = /https?:\/\/[^\s)]+/i;
const BARE_DOMAIN_PATTERN = /\b(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s)]*)?\b/i;

export type DirectiveKind = "conversation" | "execution" | "mixed" | "unknown";

export type PreparedMessagePacket = {
  rawMessage: string;
  message: string;
  context?: ChatTurnContext;
  matchedSkill?: LoadedProjectSkill;
  availableSkills?: ProjectSkillSummary[];
  availableAgentContracts?: ChildAgentContractSummary[];
  decisionPolicy?: LoadedProjectSkill;
  hints: {
    urlCandidate?: string;
    knownSiteSeedUrl?: string;
    seedUrlCandidate?: string;
    requestedFields?: string[];
    outputFormat?: "json" | "table";
    riskLevel: IntentRiskLevel;
    directiveKind: DirectiveKind;
    looksConversational: boolean;
    looksLikeExecution: boolean;
    discussionFocus: boolean;
    pendingTaskContinuation?: PendingTaskState;
    pendingTaskSlotFill?: Record<string, unknown>;
  };
};

function extractUrl(message: string) {
  return message.match(URL_PATTERN)?.[0];
}

function normalizeUrlCandidate(value: string | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  if (BARE_DOMAIN_PATTERN.test(trimmed)) {
    return `https://${trimmed.replace(/^https?:\/\//i, "")}`;
  }

  return undefined;
}

function extractUrlCandidate(message: string) {
  const explicitUrl = extractUrl(message);
  if (explicitUrl) {
    return explicitUrl;
  }

  const bareDomain = message.match(BARE_DOMAIN_PATTERN)?.[0];
  return normalizeUrlCandidate(bareDomain);
}

function resolveContextReferenceUrl(context?: ChatTurnContext) {
  if (context?.recentReference?.lastGithubRepoUrl) {
    return context.recentReference.lastGithubRepoUrl;
  }

  return context?.recentReference?.lastUrl;
}

function extractRequestedFields(message: string) {
  const fields = ["商品名", "链接地址", "价格", "销量", "标题", "SKU"].filter((field) =>
    message.includes(field)
  );

  if (message.includes("链接") && !message.includes("链接地址")) {
    fields.push("链接");
  }

  return fields.length > 0 ? fields : undefined;
}

function inferKnownSeedUrl(message: string) {
  const trimmedMessage = message.trim();

  for (const candidate of PREFLIGHT_PROFILE.knownSiteSeedUrls) {
    if (candidate.patterns.some((pattern) => pattern.test(trimmedMessage))) {
      return candidate.url;
    }
  }

  return undefined;
}

function inferDefaultTopicSeedUrl(params: {
  message: string;
  context?: ChatTurnContext;
}) {
  const message = params.message.trim();
  const pendingTask = params.context?.pendingTask;
  const autoSelectionAllowed = PREFLIGHT_PROFILE.autoSourceSelectionPattern.test(message);
  if (!autoSelectionAllowed) {
    return undefined;
  }

  for (const candidate of PREFLIGHT_PROFILE.defaultTopicSeedUrls) {
    const pendingTopic =
      pendingTask?.slots && typeof pendingTask.slots.topic === "string" ? pendingTask.slots.topic : undefined;
    const pendingSummary = pendingTask?.summary ?? "";
    const matchesTopic =
      pendingTopic === candidate.topic ||
      candidate.patterns.some((pattern) => pattern.test(message) || pattern.test(pendingSummary));

    if (matchesTopic) {
      return candidate.url;
    }
  }

  return undefined;
}

function detectDirectiveKind(message: string): {
  directiveKind: DirectiveKind;
  looksConversational: boolean;
  looksLikeExecution: boolean;
  discussionFocus: boolean;
} {
  const looksConversational = PREFLIGHT_PROFILE.conversationPattern.test(message);
  const looksLikeExecution = PREFLIGHT_PROFILE.executionPattern.test(message);
  const discussionFocus = PREFLIGHT_PROFILE.discussionFirstPattern.test(message);
  const explicitExecutionRequest = PREFLIGHT_PROFILE.explicitExecutionRequestPattern.test(message);

  if ((discussionFocus || looksConversational) && !explicitExecutionRequest) {
    return {
      directiveKind: "conversation",
      looksConversational: true,
      looksLikeExecution,
      discussionFocus
    };
  }

  if (looksConversational && looksLikeExecution) {
    return {
      directiveKind: "mixed",
      looksConversational,
      looksLikeExecution,
      discussionFocus
    };
  }

  if (looksLikeExecution) {
    return {
      directiveKind: "execution",
      looksConversational,
      looksLikeExecution,
      discussionFocus
    };
  }

  if (looksConversational || discussionFocus) {
    return {
      directiveKind: "conversation",
      looksConversational: true,
      looksLikeExecution,
      discussionFocus
    };
  }

  return {
    directiveKind: "unknown",
    looksConversational,
    looksLikeExecution,
    discussionFocus
  };
}

function inferRiskLevel(
  message: string,
  params: {
    directiveKind: DirectiveKind;
    looksLikeExecution: boolean;
  }
): IntentRiskLevel {
  if (!PREFLIGHT_PROFILE.highRiskEntityPattern.test(message)) {
    return "low";
  }

  if (params.directiveKind === "conversation") {
    return "low";
  }

  if (params.looksLikeExecution || PREFLIGHT_PROFILE.highRiskActionPattern.test(message)) {
    return "high";
  }

  return "low";
}

function fillPendingTaskSlots(
  pendingTask: ChatTurnContext["pendingTask"],
  message: string,
  defaultSeedUrl?: string
): Record<string, unknown> | null {
  if (!pendingTask || pendingTask.status !== "collecting") {
    return null;
  }

  const urlCandidate = extractUrlCandidate(message) ?? defaultSeedUrl;
  if (!urlCandidate) {
    return null;
  }

  if (pendingTask.agent === "browser_crawl" && pendingTask.missingSlots.includes("seedUrl")) {
    return {
      ...(pendingTask.slots ?? {}),
      seedUrl: urlCandidate
    };
  }

  if (pendingTask.agent === "browser_extract" && pendingTask.missingSlots.includes("url")) {
    return {
      ...(pendingTask.slots ?? {}),
      url: urlCandidate
    };
  }

  return null;
}

export function prepareMessagePacket(input: {
  message: string;
  context?: ChatTurnContext;
  matchedSkill?: LoadedProjectSkill;
  availableSkills?: ProjectSkillSummary[];
  availableAgentContracts?: ChildAgentContractSummary[];
  decisionPolicy?: LoadedProjectSkill;
}): PreparedMessagePacket {
  const message = input.message.trim();
  const contextReferenceUrl = resolveContextReferenceUrl(input.context);
  const urlCandidate = extractUrlCandidate(message) ?? contextReferenceUrl;
  const knownSiteSeedUrl = !urlCandidate ? inferKnownSeedUrl(message) : undefined;
  const defaultTopicSeedUrl = !urlCandidate && !knownSiteSeedUrl ? inferDefaultTopicSeedUrl({
    message,
    context: input.context
  }) : undefined;
  const { directiveKind, looksConversational, looksLikeExecution, discussionFocus } =
    detectDirectiveKind(message);

  return {
    rawMessage: input.message,
    message,
    context: input.context,
    matchedSkill: input.matchedSkill,
    availableSkills: input.availableSkills,
    availableAgentContracts: input.availableAgentContracts,
    decisionPolicy: input.decisionPolicy,
    hints: {
      urlCandidate,
      knownSiteSeedUrl,
      seedUrlCandidate: urlCandidate ?? knownSiteSeedUrl ?? defaultTopicSeedUrl,
      requestedFields: extractRequestedFields(message),
      outputFormat: /json/i.test(message) ? "json" : /表格|table/i.test(message) ? "table" : undefined,
      riskLevel: inferRiskLevel(message, {
        directiveKind,
        looksLikeExecution
      }),
      directiveKind,
      looksConversational,
      looksLikeExecution,
      discussionFocus,
      pendingTaskContinuation: input.context?.pendingTask,
      pendingTaskSlotFill:
        fillPendingTaskSlots(
          input.context?.pendingTask,
          message,
          defaultTopicSeedUrl ?? contextReferenceUrl
        ) ?? undefined
    }
  };
}
