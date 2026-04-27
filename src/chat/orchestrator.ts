import { getSharedDatabase } from "../db/shared";
import { executeCrawlPlan } from "../browser/crawl";
import type { CrawlPlan, CrawlRunResult } from "../browser/crawl-types";
import { extractPublicPageWithLightpanda } from "../browser/lightpanda-client";
import type { BrowserExtractResult } from "../browser/types";
import { executeFileOpen, prepareFileOpenProposal, type FileAdapter } from "./adapters/file-adapter";
import { createMailReplyDraft, sendMailDraft, type MailAdapter } from "./adapters/mail-adapter";
import {
  createBrowserPublicLookupAdapter,
  inferPublicLookupFollowUpChoices,
  type PublicLookupAdapter
} from "./adapters/public-lookup-adapter";
import {
  createBrowserRecommendationAdapter,
  executeRecommendationOption,
  type RecommendationAdapter
} from "./adapters/recommendation-adapter";
import { createAgentHandoff, createChatAgentRegistry, executeAgentTask } from "./agent-registry";
import { buildChildAgentContract, summarizeChildAgentContract, type ChildAgentContractSummary } from "./agent-contracts";
import { buildCapabilitySnapshot } from "./capability-snapshot";
import { decideNextStep, type RoutingDecision } from "./decision-layer";
import { analyzeUserIntent } from "./intent-analyzer";
import type { IntentAnalysis, PendingTaskState } from "./intent-schema";
import { generateChatReply, generateReportArtifact, generateSkillReply } from "./llm";
import {
  getSharedAssistantMemoryStore,
  type AssistantMemoryStore
} from "./assistant-memory-store";
import { getSharedPreferenceStore, type PreferenceStore } from "./memory-store";
import { evaluateAssistantPolicy } from "./policy-engine";
import { prepareMessagePacket, type PreparedMessagePacket } from "./preflight";
import { buildAssistantProposal, shouldUseAssistantProposal } from "./proposal-planner";
import { buildLifestyleRecommendation, refineLifestyleRecommendation } from "./recommendation-planner";
import {
  loadAssistantRoutingProfile,
  type AssistantRoutingProfile
} from "./routing-profile";
import { loadAssistantRuntimeControlProfile } from "./runtime-control-profile";
import { assembleChatRuntimeContext, type ChatRuntimeContext } from "./runtime/context-assembler";
import { executeRuntimeAction } from "./runtime/execution-runtime";
import { createChatRuntimeRunStore } from "./runtime/run-store";
import { createChatSessionLane, type ChatSessionLane } from "./runtime/session-lane";
import {
  getSharedSessionMemoryStore,
  type SessionMemoryStore
} from "./session-memory-store";
import {
  getSharedSessionReferenceStore,
  type SessionReferenceSnapshot,
  type SessionReferenceStore
} from "./session-reference-store";
import { executeProjectSkill, type ProjectSkillExecutionHelpers } from "./skill-executor";
import { getProjectSkillRegistry } from "./skill-registry";
import { collectHotVideos } from "./skills";
import { loadAssistantSoulProfile, type AssistantSoulProfile } from "./soul-profile";
import { normalizeAssistantTask } from "./task-normalizer";
import type {
  ChatTurnContext,
  ChatTurnRequest,
  ChatTurnResult,
  LoadedProjectSkill,
  PendingChoice,
  ProjectSkillSummary,
  ProjectSkillRegistry
} from "./types";

type ChatDeps = {
  reply: (
    message: string,
    runtimeContext?: ChatRuntimeContext,
    options?: { onDelta?: (delta: string) => void }
  ) => Promise<string>;
  writeReport: (topic: string, options?: { onDelta?: (delta: string) => void }) => Promise<{
    title: string;
    content: string;
  }>;
  collectHotVideos: () => Promise<{
    title: string;
    items: Array<{
      title: string;
      source: string;
      href: string;
      summary: string;
    }>;
  }>;
  extractPublicPage: (url: string) => Promise<BrowserExtractResult>;
  crawlSite: (plan: CrawlPlan) => Promise<CrawlRunResult>;
  analyzeIntent: (input: {
    runtimeContext: ChatRuntimeContext;
  }) => Promise<IntentAnalysis>;
  listSkills: () => Promise<ProjectSkillSummary[]>;
  skillRegistry: ProjectSkillRegistry;
  runSkill: (
    message: string,
    skill: LoadedProjectSkill,
    options?: { onDelta?: (delta: string) => void }
  ) => Promise<string>;
  executeProjectSkill: (input: {
    message: string;
    context?: ChatTurnRequest["context"];
    skill: LoadedProjectSkill;
    helpers: ProjectSkillExecutionHelpers;
    timeoutMs?: number;
  }) => Promise<ChatTurnResult>;
  fileAdapter: FileAdapter | null;
  mailAdapter: MailAdapter | null;
  recommendationAdapter: RecommendationAdapter | null;
  publicLookupAdapter: PublicLookupAdapter | null;
  memoryStore: PreferenceStore;
  assistantMemoryStore: AssistantMemoryStore;
  sessionMemoryStore: SessionMemoryStore;
  referenceStore: SessionReferenceStore;
  soulProfile: AssistantSoulProfile;
  routingProfile: AssistantRoutingProfile;
  sessionLane: ChatSessionLane;
  runtimeRuns: ReturnType<typeof createChatRuntimeRunStore>;
};

const sharedChatSessionLane = createChatSessionLane();
const RUNTIME_CONTROL_PROFILE = loadAssistantRuntimeControlProfile();

function createDefaultDeps(): ChatDeps {
  const extractPublicPage = (url: string) => extractPublicPageWithLightpanda(url);

  return {
    reply: (message, runtimeContext, options) =>
      generateChatReply(message, {
        db: getSharedDatabase()
        ,
        runtimeContext,
        onDelta: options?.onDelta
      }),
    writeReport: (topic, options) =>
      generateReportArtifact(topic, {
        db: getSharedDatabase(),
        onDelta: options?.onDelta
      }),
    collectHotVideos,
    extractPublicPage,
    crawlSite: (plan) =>
      executeCrawlPlan(plan, {
        extractPage: extractPublicPage
      }),
    analyzeIntent: ({ runtimeContext }) =>
      analyzeUserIntent({
        runtimeContext
      }),
    listSkills: async () =>
      (await getProjectSkillRegistry().list()).map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        triggers: skill.triggers,
        layer: skill.layer,
        riskLevel: skill.riskLevel,
        requiresTools: skill.requiresTools,
        path: skill.path
      })),
    skillRegistry: getProjectSkillRegistry(),
    runSkill: (message, skill, options) =>
      generateSkillReply(message, skill, {
        db: getSharedDatabase(),
        onDelta: options?.onDelta
      }),
    executeProjectSkill,
    fileAdapter: null,
    mailAdapter: null,
    recommendationAdapter: createBrowserRecommendationAdapter({
      extractPublicPage
    }),
    publicLookupAdapter: createBrowserPublicLookupAdapter({
      extractPublicPage
    }),
    memoryStore: getSharedPreferenceStore(),
    assistantMemoryStore: getSharedAssistantMemoryStore(),
    sessionMemoryStore: getSharedSessionMemoryStore(),
    referenceStore: getSharedSessionReferenceStore(),
    soulProfile: loadAssistantSoulProfile(),
    routingProfile: loadAssistantRoutingProfile(),
    sessionLane: sharedChatSessionLane,
    runtimeRuns: createChatRuntimeRunStore(getSharedDatabase())
  };
}

function makeChatSessionId() {
  return `chat_session_${Math.random().toString(36).slice(2, 10)}`;
}

function mergeContextWithSessionReferences(
  context: ChatTurnRequest["context"] | undefined,
  references: SessionReferenceSnapshot
): ChatTurnRequest["context"] | undefined {
  const referencePatch = {
    lastUrl: references.lastUrl,
    lastGithubRepoUrl: references.lastGithubRepoUrl
  };

  if (!referencePatch.lastUrl && !referencePatch.lastGithubRepoUrl) {
    return context;
  }

  return {
    ...(context ?? {}),
    recentReference: {
      ...(context?.recentReference ?? {}),
      ...referencePatch
    }
  };
}

function inferMemoryObserveAgentType(context?: ChatTurnContext) {
  if (context?.pendingAction?.kind === "file_open") {
    return "open_file";
  }

  if (context?.pendingAction?.kind === "send_mail") {
    return "send_mail";
  }

  if (context?.pendingAction?.kind === "list_item_selection") {
    return "browser_extract";
  }

  if (context?.pendingAction?.kind === "skill_execution_plan") {
    return "skill_task";
  }

  if (context?.pendingTask?.agent) {
    return context.pendingTask.agent;
  }

  if (context?.pendingRecommendation) {
    return "recommendation_search";
  }

  return undefined;
}

function resolveRecommendationSelection(
  message: string,
  options?: Array<{
    label: string;
  }>
) {
  const actionPattern = RUNTIME_CONTROL_PROFILE.recommendationSelectionActionPattern;
  if (/(第?一|1)/.test(message) && actionPattern.test(message)) {
    return 0;
  }
  if (/(第?二|2)/.test(message) && actionPattern.test(message)) {
    return 1;
  }
  if (/(第?三|3)/.test(message) && actionPattern.test(message)) {
    return 2;
  }

  if (options && actionPattern.test(message)) {
    const compactMessage = message.replace(/\s+/g, "");
    const matchedIndex = options.findIndex((option) =>
      compactMessage.includes(option.label.replace(/\s+/g, ""))
    );

    if (matchedIndex >= 0) {
      return matchedIndex;
    }
  }

  return null;
}

function extractPendingChoice(reply: string): PendingChoice | null {
  const matches = Array.from(reply.matchAll(/([1-9一二三四五六七八九十])[.、]/g));
  if (matches.length < 2) {
    return null;
  }

  const options = matches
    .map((match, index) => {
      const start = (match.index ?? 0) + match[0].length;
      const end = matches[index + 1]?.index ?? reply.length;
      const segment = reply
        .slice(start, end)
        .replace(/^[\s:：,，;；-]+/, "")
        .replace(/[\s。!！?？;；]+$/g, "")
        .trim();

      if (!segment) {
        return null;
      }

      const label = segment
        .split(/[，,：:\n]/)[0]
        ?.trim()
        .replace(/[。；;]+$/g, "");

      if (!label) {
        return null;
      }

      return {
        label,
        detail: segment
      };
    })
    .filter((option): option is PendingChoice["options"][number] => Boolean(option));

  if (options.length < 2) {
    return null;
  }

  return {
    sourceReply: reply,
    options
  };
}

function resolveListItemSelection(
  message: string,
  items?: Array<{
    title: string;
  }>
) {
  const actionPattern = RUNTIME_CONTROL_PROFILE.listItemOpenActionPattern;
  if (/(第?一|1)/.test(message) && actionPattern.test(message)) {
    return 0;
  }
  if (/(第?二|2)/.test(message) && actionPattern.test(message)) {
    return 1;
  }
  if (/(第?三|3)/.test(message) && actionPattern.test(message)) {
    return 2;
  }

  if (items && actionPattern.test(message)) {
    const compactMessage = message.replace(/\s+/g, "");
    const matchedIndex = items.findIndex((item) =>
      compactMessage.includes(item.title.replace(/\s+/g, ""))
    );

    if (matchedIndex >= 0) {
      return matchedIndex;
    }
  }

  return null;
}

function looksLikeConfirmationMessage(message: string) {
  const normalized = message.trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  return RUNTIME_CONTROL_PROFILE.confirmationPattern.test(normalized);
}

function looksLikeCancellationMessage(message: string) {
  const normalized = message.trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  return RUNTIME_CONTROL_PROFILE.cancellationPattern.test(normalized);
}

function buildBrowserExtractMarkdown(result: BrowserExtractResult) {
  const lines = [
    `# ${result.title || "网页抓取结果"}`,
    "",
    `- Requested URL: ${result.requestedUrl}`,
    `- Final URL: ${result.finalUrl}`,
    "",
    "## Summary",
    "",
    result.summary || "No summary",
    "",
    "## Content",
    "",
    result.content || "No content"
  ];

  if (result.links.length > 0) {
    lines.push("", "## Links", "");
    for (const link of result.links.slice(0, 10)) {
      lines.push(`- [${link.text || link.href}](${link.href})`);
    }
  }

  return lines.join("\n");
}

const OPENED_PAGE_SUMMARY_PATTERN = RUNTIME_CONTROL_PROFILE.openedPageSummaryPattern;

function buildOpenedPageSummary(input: {
  title: string;
  url: string;
  summary: string;
  content: string;
}) {
  const keyPoints = [input.summary, input.content]
    .flatMap((text) =>
      text
        .split(/[。！？\n]/)
        .map((part) => part.trim())
        .filter(Boolean)
    )
    .slice(0, 3);

  const bulletLines = keyPoints.length > 0 ? keyPoints.map((point) => `- ${point}`) : ["- 暂无可提炼的重点"];

  return {
    reply: `我先把“${input.title}”的重点收一下：${keyPoints[0] ?? input.summary ?? "当前页面主要信息已经整理出来了。"} `,
    content: [
      `# ${input.title}`,
      "",
      `- URL: ${input.url}`,
      "",
      "## Key Points",
      "",
      ...bulletLines
    ].join("\n")
  };
}

function withSessionContext(result: ChatTurnResult, sessionId: string): ChatTurnResult {
  if (result.nextContext === null || result.nextContext === undefined) {
    return result;
  }

  return {
    ...result,
    nextContext: {
      ...result.nextContext,
      sessionId
    }
  };
}

async function runActionInRuntime(params: {
  sessionId: string;
  action: ChatTurnResult["action"];
  deps: ChatDeps;
  execute: (helpers: { onDelta?: (delta: string) => void }) => Promise<ChatTurnResult>;
}) {
  return params.deps.sessionLane.run(params.sessionId, async () => {
    const run = params.deps.runtimeRuns.createRun({
      sessionId: params.sessionId,
      turn: {
        mode: "action",
        action: params.action,
        requiresConfirmation: false
      }
    });

    if (!run) {
      return withSessionContext(await params.execute({}), params.sessionId);
    }

    params.deps.runtimeRuns.startRun(run.id);

    try {
      const result = withSessionContext(
        await params.execute({
          onDelta: (delta) => {
            params.deps.runtimeRuns.appendEvent(run.id, "assistant_delta", {
              message: delta,
              payload: {
                type: "assistant_delta",
                text: delta
              }
            });
          }
        }),
        params.sessionId
      );
      params.deps.runtimeRuns.completeRun(run.id, {
        reply: result.reply
      });

      return {
        ...result,
        runId: run.id,
        runtime: params.deps.runtimeRuns.getRunSummary(run.id) ?? undefined
      };
    } catch (error) {
      params.deps.runtimeRuns.failRun(
        run.id,
        error instanceof Error ? error.message : "Unknown runtime execution error"
      );
      throw error;
    }
  });
}

async function runChatInRuntime(params: {
  sessionId: string;
  deps: ChatDeps;
  execute: (helpers: { onDelta?: (delta: string) => void }) => Promise<ChatTurnResult>;
}) {
  return params.deps.sessionLane.run(params.sessionId, async () => {
    const run = params.deps.runtimeRuns.createManagedRun({
      sessionId: params.sessionId,
      turnMode: "chat",
      requiresConfirmation: false
    });

    params.deps.runtimeRuns.startRun(run.id);

    try {
      const result = withSessionContext(
        await params.execute({
          onDelta: (delta) => {
            params.deps.runtimeRuns.appendEvent(run.id, "assistant_delta", {
              message: delta,
              payload: {
                type: "assistant_delta",
                text: delta
              }
            });
          }
        }),
        params.sessionId
      );

      params.deps.runtimeRuns.completeRun(run.id, {
        reply: result.reply,
        result
      });

      return {
        ...result,
        runId: run.id,
        runtime: params.deps.runtimeRuns.getRunSummary(run.id) ?? undefined
      };
    } catch (error) {
      params.deps.runtimeRuns.failRun(
        run.id,
        error instanceof Error ? error.message : "Unknown chat runtime failure"
      );
      throw error;
    }
  });
}

async function runManagedExecutionAction(params: {
  sessionId: string;
  action: Exclude<ChatTurnResult["action"], undefined>;
  deps: ChatDeps;
  runtimeAction:
    | {
        kind: "open_file";
        selectedName: string;
        path: string;
      }
    | {
        kind: "send_mail";
        draft: Parameters<typeof sendMailDraft>[0]["draft"];
      }
    | {
        kind: "recommendation_search";
        domain: Parameters<typeof executeRecommendationOption>[0]["domain"];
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
  decorateResult?: (result: ChatTurnResult) => ChatTurnResult;
}) {
  return params.deps.sessionLane.run(params.sessionId, async () => {
    const run = params.deps.runtimeRuns.createRun({
      sessionId: params.sessionId,
      turn: {
        mode: "action",
        action: params.action,
        requiresConfirmation: false
      }
    });

    if (!run) {
      const result = await executeRuntimeAction({
        runId: "",
        runtimeRuns: params.deps.runtimeRuns,
        action: params.runtimeAction,
        adapters: {
          file: params.deps.fileAdapter,
          mail: params.deps.mailAdapter,
          recommendation: params.deps.recommendationAdapter,
          publicLookup: params.deps.publicLookupAdapter
        }
      });
      const decorated = params.decorateResult ? params.decorateResult(result) : result;
      return withSessionContext(decorated, params.sessionId);
    }

    params.deps.runtimeRuns.startRun(run.id);
    const result = await executeRuntimeAction({
      runId: run.id,
      runtimeRuns: params.deps.runtimeRuns,
      action: params.runtimeAction,
      adapters: {
        file: params.deps.fileAdapter,
        mail: params.deps.mailAdapter,
        recommendation: params.deps.recommendationAdapter,
        publicLookup: params.deps.publicLookupAdapter
      }
    });
    const decorated = params.decorateResult ? params.decorateResult(result) : result;
    const withSession = withSessionContext(decorated, params.sessionId);

    return {
      ...withSession,
      runId: run.id,
      runtime: params.deps.runtimeRuns.getRunSummary(run.id) ?? undefined
    };
  });
}

function attachListSelectionContext(
  result: ChatTurnResult,
  currentContext: ChatTurnRequest["context"]
): ChatTurnResult {
  if (result.artifact?.kind !== "list") {
    return result;
  }

  const hasHttpItems = result.artifact.items.some((item) => /^https?:\/\//i.test(item.href));
  if (!hasHttpItems) {
    return result;
  }

  return {
    ...result,
    nextContext: {
      ...currentContext,
      ...result.nextContext,
      pendingAction: {
        kind: "list_item_selection",
        title: result.artifact.title,
        items: result.artifact.items
      }
    }
  };
}

function attachPendingChoiceContext(
  result: ChatTurnResult,
  currentContext: ChatTurnRequest["context"]
): ChatTurnResult {
  if (result.mode !== "chat") {
    return result;
  }

  if (result.nextContext?.pendingRecommendation || result.nextContext?.pendingAction) {
    return result;
  }

  const pendingChoice = extractPendingChoice(result.reply);
  if (!pendingChoice) {
    return result;
  }

  return {
    ...result,
    nextContext: {
      ...currentContext,
      ...result.nextContext,
      pendingChoice: {
        kind: "generic",
        ...pendingChoice
      }
    }
  };
}

function buildPendingChoiceContinuationPrompt(input: {
  message: string;
  choice: PendingChoice["options"][number];
  pendingChoice: PendingChoice;
}) {
  return [
    "你正在继续同一轮对话里的已给出候选方向。",
    `上一轮完整回复：${input.pendingChoice.sourceReply}`,
    `用户现在选择继续这个方向：${input.choice.label}`,
    `该方向原始描述：${input.choice.detail}`,
    `用户本轮消息：${input.message}`,
    "不要再追问“第一个方向是什么”。直接沿这个方向继续细化，优先给出更具体的方案、执行步骤或下一步。"
  ].join("\n");
}

function toSkillMeta(skill: LoadedProjectSkill) {
  return {
    id: skill.id,
    name: skill.name,
    layer: skill.layer
  } as const;
}

function toPendingTask(intent: IntentAnalysis): PendingTaskState {
  const status: PendingTaskState["status"] =
    intent.missingSlots.length > 0 || intent.needsClarification ? "collecting" : "ready";

  return {
    ...intent,
    status
  };
}

function actionFromSkillId(skillId: string | undefined) {
  if (skillId === "write-report") {
    return "write_report" as const;
  }

  if (skillId === "hot-videos") {
    return "hot_videos" as const;
  }

  return undefined;
}

function actionFromIntent(intent: IntentAnalysis, loadedSkill?: LoadedProjectSkill) {
  const actionFromSkill = actionFromSkillId(loadedSkill?.id);
  if (actionFromSkill) {
    return actionFromSkill;
  }

  if (intent.agent === "browser_crawl" || intent.agent === "browser_extract") {
    return intent.agent;
  }

  if (intent.agent === "skill_task") {
    return "skill" as const;
  }

  return undefined;
}

function buildRoutingDebug(params: {
  childAgent: IntentAnalysis["agent"];
  decision: RoutingDecision;
  decisionPolicy?: LoadedProjectSkill;
}) {
  return {
    mainAgent: "main-router",
    childAgent: params.childAgent,
    decisionType: params.decision.type,
    decisionPolicySkill: params.decisionPolicy?.id
  };
}

function withDebug(params: {
  result: ChatTurnResult;
  intent: IntentAnalysis;
  childAgent: IntentAnalysis["agent"];
  decision: RoutingDecision;
  decisionPolicy?: LoadedProjectSkill;
}): ChatTurnResult {
  return {
    ...params.result,
    debug: {
      routing: buildRoutingDebug({
        childAgent: params.childAgent,
        decision: params.decision,
        decisionPolicy: params.decisionPolicy
      }),
      ...(params.result.debug ?? {}),
      intentDiagnostics: params.result.debug?.intentDiagnostics ?? params.intent.diagnostics
    }
  };
}

export async function runChatTurn(
  input: ChatTurnRequest,
  deps: Partial<ChatDeps> = {}
): Promise<ChatTurnResult> {
  const resolvedDeps: ChatDeps = {
    ...createDefaultDeps(),
    ...deps
  };

  if (deps.extractPublicPage && !deps.recommendationAdapter) {
    resolvedDeps.recommendationAdapter = createBrowserRecommendationAdapter({
      extractPublicPage: resolvedDeps.extractPublicPage
    });
  }

  if (deps.extractPublicPage && !deps.publicLookupAdapter) {
    resolvedDeps.publicLookupAdapter = createBrowserPublicLookupAdapter({
      extractPublicPage: resolvedDeps.extractPublicPage
    });
  }

  const message = input.message.trim();
  const sessionId = input.context?.sessionId ?? makeChatSessionId();
  const matchedSkill = await resolvedDeps.skillRegistry.match(message);
  const loadedSkill = matchedSkill ? await resolvedDeps.skillRegistry.getById(matchedSkill.id) : undefined;
  const observedSkillId =
    loadedSkill?.id ??
    (input.context?.pendingAction?.kind === "skill_execution_plan"
      ? input.context.pendingAction.skillId
      : undefined);
  resolvedDeps.assistantMemoryStore.observeFromMessage(message, {
    matchedSkillId: observedSkillId,
    agentType: inferMemoryObserveAgentType(input.context) ?? "chat"
  });
  resolvedDeps.referenceStore.observeFromMessage(sessionId, message);
  input = {
    ...input,
    context: mergeContextWithSessionReferences(
      input.context,
      resolvedDeps.referenceStore.recall(sessionId)
    )
  };
  resolvedDeps.memoryStore.observeFromMessage(message);
  const preferences = resolvedDeps.memoryStore.recall();
  const conversationHistory = resolvedDeps.sessionMemoryStore.listRecentTurns({
    sessionId,
    limit: 12
  });
  const longTermMemories = resolvedDeps.assistantMemoryStore.recall({
    limit: 8,
    query: message
  });
  const conversationSummary = resolvedDeps.sessionMemoryStore.summarizeSession?.({
    sessionId,
    recentWindow: 12,
    scanLimit: 80
  });

  if (input.context?.openedPage && OPENED_PAGE_SUMMARY_PATTERN.test(message)) {
    const summarized = buildOpenedPageSummary(input.context.openedPage);

    return withSessionContext({
      mode: "chat",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: ["识别为已打开页面的后续提炼请求", "读取当前页面上下文", "返回关键信息摘要"],
      reply: summarized.reply,
      artifact: {
        kind: "report",
        title: `${input.context.openedPage.title} 重点摘要`,
        format: "markdown",
        content: summarized.content
      },
      nextContext: input.context,
      debug: {
        routing: {
          mainAgent: "main-router",
          childAgent: "chat",
          decisionType: "opened_page_summary"
        }
      }
    }, sessionId);
  }

  if (input.context?.pendingAction?.kind === "list_item_selection") {
    const selectedResultIndex = resolveListItemSelection(
      message,
      input.context.pendingAction.items
    );

    if (selectedResultIndex !== null) {
      const selectedItem = input.context.pendingAction.items[selectedResultIndex];

      if (selectedItem) {
        return runActionInRuntime({
          sessionId,
          action: "browser_extract",
          deps: resolvedDeps,
          execute: async () => {
            const extracted = await resolvedDeps.extractPublicPage(selectedItem.href);

            return {
              mode: "action",
              action: "browser_extract",
              riskLevel: "low",
              requiresConfirmation: false,
              plan: ["识别 recommendation 搜索结果续接请求", "按选择的候选链接抓取页面", "返回结构化页面摘要"],
              reply: `已打开并整理“${selectedItem.title}”。`,
              artifact: {
                kind: "report",
                title: extracted.title || selectedItem.title,
                format: "markdown",
                content: buildBrowserExtractMarkdown(extracted)
              },
              nextContext: {
                ...(input.context ?? {}),
                openedPage: {
                  title: extracted.title || selectedItem.title,
                  url: extracted.finalUrl,
                  summary: extracted.summary,
                  content: extracted.content
                },
                pendingAction: undefined
              },
              debug: {
                routing: {
                  mainAgent: "main-router",
                  childAgent: "browser_extract",
                  decisionType: "recommendation_result_open"
                }
              }
            };
          }
        });
      }
    }
  }

  if (input.context?.pendingRecommendation) {
    const selectedRecommendationIndex = resolveRecommendationSelection(
      message,
      input.context.pendingRecommendation.options
    );
    if (selectedRecommendationIndex !== null) {
      const pendingRecommendation = input.context.pendingRecommendation;
      const selectedOption = input.context.pendingRecommendation.options[selectedRecommendationIndex];
      const searchLikeAction = selectedOption?.nextAction?.startsWith("search_");

      if (selectedOption && searchLikeAction) {
        if (!resolvedDeps.recommendationAdapter) {
          return withSessionContext({
            mode: "chat",
            riskLevel: "low",
            requiresConfirmation: false,
            plan: ["识别到 recommendation option 执行请求", "发现 recommendation adapter 当前不可用", "返回能力边界说明"],
            reply: "我已经识别到你想沿着这个推荐方向继续，但当前还没有接入 recommendation 搜索执行能力。",
            nextContext: input.context
          }, sessionId);
        }
        const recommendationAdapter = resolvedDeps.recommendationAdapter;

        return runManagedExecutionAction({
          sessionId,
          action: "recommendation_search",
          deps: resolvedDeps,
          runtimeAction: {
            kind: "recommendation_search",
            domain: pendingRecommendation.domain,
            optionLabel: selectedOption.label,
            optionRationale: selectedOption.rationale,
            userMessage: message,
            preferenceSignals: pendingRecommendation.preferenceSignals
          },
          decorateResult: (result) => {
            if (result.artifact?.kind !== "list") {
              return result;
            }

            return {
              ...result,
              nextContext: {
                ...input.context,
                pendingRecommendation,
                pendingAction: {
                  kind: "list_item_selection",
                  domain: pendingRecommendation.domain,
                  title: result.artifact.title,
                  items: result.artifact.items
                }
              },
              debug: {
                routing: {
                  mainAgent: "main-router",
                  childAgent: "chat",
                  decisionType: "recommendation_execute"
                }
              }
            };
          }
        });
      }
    }

    const refinedRecommendation = refineLifestyleRecommendation({
      message,
      pending: input.context.pendingRecommendation,
      preferences
    });

    if (refinedRecommendation) {
      return withSessionContext({
        ...refinedRecommendation,
        nextContext: {
          ...input.context,
          pendingRecommendation: refinedRecommendation.recommendation
        },
        debug: {
          routing: {
            mainAgent: "main-router",
            childAgent: "chat",
            decisionType: "recommendation_refine"
          }
        }
      }, sessionId);
    }
  }

  if (input.context?.pendingChoice) {
    const pendingChoice = input.context.pendingChoice;
    const selectedChoiceIndex = resolveRecommendationSelection(
      message,
      pendingChoice.options
    );

    if (selectedChoiceIndex !== null) {
      const selectedChoice = pendingChoice.options[selectedChoiceIndex];

      if (pendingChoice.kind === "public_lookup" && resolvedDeps.publicLookupAdapter) {
        return runManagedExecutionAction({
          sessionId,
          action: "public_lookup",
          deps: resolvedDeps,
          runtimeAction: {
            kind: "public_lookup",
            query: selectedChoice.label
          },
          decorateResult: (result) => {
            const followUpChoices = inferPublicLookupFollowUpChoices(selectedChoice.label);
            const withChoices = followUpChoices
              ? {
                  ...result,
                  reply: `${result.reply}\n\n如果你想缩小范围，也可以直接回：\n1. ${followUpChoices[0]?.label}\n2. ${followUpChoices[1]?.label}\n3. ${followUpChoices[2]?.label}`,
                  nextContext: {
                    ...result.nextContext,
                    pendingChoice: {
                      kind: "public_lookup" as const,
                      baseQuery: selectedChoice.label,
                      sourceReply: result.reply,
                      options: followUpChoices
                    }
                  }
                }
              : result;

            return attachListSelectionContext(withChoices, {
              ...input.context,
              pendingChoice: undefined
            });
          }
        });
      }

      return attachPendingChoiceContext(
        await runChatInRuntime({
          sessionId,
          deps: resolvedDeps,
          execute: async ({ onDelta }) =>
            withSessionContext({
              mode: "chat",
              riskLevel: "low",
              requiresConfirmation: false,
              plan: ["识别到用户在续接上一轮候选方向", "选中对应方向", "沿该方向继续细化回复"],
              reply: await resolvedDeps.reply(
                buildPendingChoiceContinuationPrompt({
                  message,
                  choice: selectedChoice,
                  pendingChoice
                }),
                undefined,
                {
                  onDelta
                }
              ),
              nextContext: {
                ...input.context,
                pendingChoice: undefined
              }
            }, sessionId)
        }),
        input.context
      );
    }
  }

  const lifestyleReply = buildLifestyleRecommendation({
    message,
    preferences
  });

  if (lifestyleReply) {
    return withSessionContext({
      ...lifestyleReply,
      nextContext: {
        ...input.context,
        pendingRecommendation: lifestyleReply.recommendation
      },
      debug: {
        routing: {
          mainAgent: "main-router",
          childAgent: "chat",
          decisionType: "recommendation"
        }
      }
    }, sessionId);
  }

  if (input.context?.pendingAction?.kind === "skill_execution_plan") {
    const pendingSkillPlan = input.context.pendingAction;
    const shouldConfirmSkillPlan = input.confirm || looksLikeConfirmationMessage(message);
    const shouldCancelSkillPlan = looksLikeCancellationMessage(message);

    if (shouldCancelSkillPlan) {
      return withSessionContext({
        mode: "action",
        action: "skill",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["识别到用户取消 skill 分步执行", "清理 pending 计划"],
        reply: "已取消这个 skill 的后续分步执行。你可以随时重新发起。",
        nextContext: {
          ...(input.context ?? {}),
          pendingAction: undefined
        }
      }, sessionId);
    }

    if (!shouldConfirmSkillPlan) {
      const checkpointSummary = pendingSkillPlan.lastCompletedStep
        ? [
            `当前已完成第 ${pendingSkillPlan.lastCompletedStep}/${pendingSkillPlan.totalSteps} 步。`,
            pendingSkillPlan.lastOutputSummary
              ? `上一步输出摘要：${pendingSkillPlan.lastOutputSummary}`
              : undefined
          ]
            .filter(Boolean)
            .join("\n")
        : `当前待开始，共 ${pendingSkillPlan.totalSteps} 步。`;

      return withSessionContext({
        mode: "action",
        action: "skill",
        riskLevel: "low",
        requiresConfirmation: true,
        plan: ["识别到多步 skill 执行计划", "等待你确认后继续下一步"],
        reply: `${checkpointSummary}\n回复“确认”后我继续第 ${pendingSkillPlan.nextStep + 1}/${pendingSkillPlan.totalSteps} 步。`,
        nextContext: input.context
      }, sessionId);
    }

    const pendingSkill = await resolvedDeps.skillRegistry.getById(pendingSkillPlan.skillId);
    if (!pendingSkill || pendingSkill.executionMode === "prompt") {
      return withSessionContext({
        mode: "chat",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["识别到失效的 skill 执行计划", "提示用户重新发起"],
        reply: "这个 skill 的执行计划已失效，请重新描述你的请求，我会重新生成执行计划。",
        nextContext: null
      }, sessionId);
    }

    const continuedSkillAction = actionFromSkillId(pendingSkill.id) ?? "skill";
    const continuedSkillResult = await runActionInRuntime({
      sessionId,
      action: continuedSkillAction,
      deps: resolvedDeps,
      execute: async () =>
        resolvedDeps.executeProjectSkill({
          message: pendingSkillPlan.originalMessage,
          context: input.context,
          skill: pendingSkill,
          helpers: {
            reply: (message, runtimeContext, options) =>
              resolvedDeps.reply(message, runtimeContext as ChatRuntimeContext | undefined, options),
            writeReport: resolvedDeps.writeReport,
            collectHotVideos: resolvedDeps.collectHotVideos
          }
        })
    });

    const continuedResultWithListSelection = attachListSelectionContext(continuedSkillResult, input.context);
    return attachPendingChoiceContext(continuedResultWithListSelection, input.context);
  }

  if (input.confirm && input.context?.pendingAction?.kind === "file_open") {
    const pendingFileOpen = input.context.pendingAction;
    if (!resolvedDeps.fileAdapter) {
      return withSessionContext({
        mode: "chat",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["识别到待执行的本地文件动作", "发现本地文件 adapter 当前不可用", "返回能力边界说明"],
        reply: "我还保留着这次文件打开请求，但当前本地文件执行能力不可用，所以现在还不能替你打开。",
        nextContext: input.context
      }, sessionId);
    }
    const fileAdapter = resolvedDeps.fileAdapter;

    return runManagedExecutionAction({
      sessionId,
      action: "open_file",
      deps: resolvedDeps,
      runtimeAction: {
        kind: "open_file",
        selectedName: pendingFileOpen.selected.name,
        path: pendingFileOpen.selected.path
      }
    });
  }

  if (input.confirm && input.context?.pendingAction?.kind === "send_mail") {
    const pendingMail = input.context.pendingAction;
    if (!resolvedDeps.mailAdapter) {
      return withSessionContext({
        mode: "chat",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["识别到待发送的邮件草稿", "发现邮件 adapter 当前不可用", "返回能力边界说明"],
        reply: "我还保留着这封邮件草稿，但当前邮件发送能力不可用，所以现在还不能替你发送。",
        nextContext: input.context
      }, sessionId);
    }
    const mailAdapter = resolvedDeps.mailAdapter;

    return runManagedExecutionAction({
      sessionId,
      action: "send_mail",
      deps: resolvedDeps,
      runtimeAction: {
        kind: "send_mail",
        draft: pendingMail.draft
      }
    });
  }

  const availableSkills = await resolvedDeps.listSkills();
  const availableAgentContracts = createChatAgentRegistry()
    .list()
    .map((agent) =>
      summarizeChildAgentContract(
        agent.type === "skill_task"
          ? buildChildAgentContract({
              agentType: "skill_task",
              skill: {
                id: "skill_task",
                name: "skill_task",
                description: "Execute a matched project skill through a formal handoff.",
                requiresTools: []
              }
            })
          : buildChildAgentContract({
              agentType: agent.type
            })
      )
    );
  const decisionPolicy = await resolvedDeps.skillRegistry.getById("decision-policy");
  const pendingBrowserCrawl = input.context?.browserCrawl;
  const packet = prepareMessagePacket({
    message,
    context: input.context,
    matchedSkill: loadedSkill,
    availableSkills,
    availableAgentContracts,
    decisionPolicy
  });
  const assistantTask = normalizeAssistantTask(packet);
  const assistantPolicy = evaluateAssistantPolicy({
    packet,
    task: assistantTask
  });
  const capabilities = buildCapabilitySnapshot({
    browserAvailable: true,
    fileAvailable: resolvedDeps.fileAdapter !== null,
    mailAvailable: resolvedDeps.mailAdapter !== null,
    availableSkills
  });
  const runtimeContext = assembleChatRuntimeContext({
    message,
    packet,
    preferences,
    conversationSummary,
    conversationHistory,
    longTermMemories,
    soul: resolvedDeps.soulProfile,
    routingProfile: resolvedDeps.routingProfile,
    capabilities,
    availableSkills,
    availableAgentContracts,
    matchedSkill: loadedSkill,
    decisionPolicy
  });

  if (assistantPolicy.mode === "refuse_with_alternative") {
    return withSessionContext({
      mode: "chat",
      riskLevel: "low",
      requiresConfirmation: false,
      plan: ["识别用户目标", "命中项目策略拒绝规则", "给出合法替代方案"],
      reply: `我不能帮助${assistantTask.summary.includes("下载") ? "下载或获取" : "处理"}可能侵权或不合规的内容。你可以改用正规渠道；如果你愿意，我可以下一步帮你：\n- ${assistantPolicy.alternatives.join("\n- ")}`,
      nextContext: null,
      debug: {
        routing: {
          mainAgent: "main-router",
          childAgent: "chat",
          decisionType: "refuse_with_alternative",
          decisionPolicySkill: decisionPolicy?.id
        }
      }
    }, sessionId);
  }

  if (assistantTask.intentKind === "open" && assistantTask.targetKind === "file" && resolvedDeps.fileAdapter) {
    const fileQuery =
      typeof assistantTask.params.fileQuery === "string" && assistantTask.params.fileQuery.length > 0
        ? assistantTask.params.fileQuery
        : message;
    const proposal = await prepareFileOpenProposal({
      fileQuery,
      adapter: resolvedDeps.fileAdapter
    });

    if (!proposal.selected) {
      return withSessionContext({
        mode: "chat",
        riskLevel: "low",
        requiresConfirmation: false,
        plan: ["识别为本地文件打开请求", "调用本地文件 adapter 搜索候选", "未找到可确认的文件"],
        reply: `我还没找到和“${fileQuery}”足够匹配的本地文件。你可以再给我更完整的文件名或目录线索。`,
        nextContext: null,
        debug: {
          routing: {
            mainAgent: "main-router",
            childAgent: "file_adapter",
            decisionType: "proposal",
            decisionPolicySkill: decisionPolicy?.id
          }
        }
      }, sessionId);
    }

    return withSessionContext({
      mode: "chat",
      riskLevel: "low",
      requiresConfirmation: true,
      plan: ["识别为本地文件打开请求", "调用本地文件 adapter 搜索候选", "等待你确认后执行打开"],
      reply: `我找到一个最匹配的文件：${proposal.selected.name}（${proposal.selected.path}）。如果你确认，我下一步就打开它。`,
      nextContext: {
        ...input.context,
        pendingAction: {
          kind: "file_open",
          fileQuery,
          selected: proposal.selected,
          candidates: proposal.matches
        }
      },
      debug: {
        routing: {
          mainAgent: "main-router",
          childAgent: "file_adapter",
          decisionType: "proposal",
          decisionPolicySkill: decisionPolicy?.id
        }
      }
    }, sessionId);
  }

  if (assistantTask.intentKind === "reply" && assistantTask.targetKind === "email" && resolvedDeps.mailAdapter) {
    const tone = typeof assistantTask.params.tone === "string" ? assistantTask.params.tone : undefined;
    const draft = await createMailReplyDraft({
      message,
      tone,
      adapter: resolvedDeps.mailAdapter
    });

    return withSessionContext({
      mode: "chat",
      riskLevel: "low",
      requiresConfirmation: true,
      plan: ["识别为邮件回复请求", "调用邮件 adapter 生成草稿", "等待你确认后发送"],
      reply: `我已经先起草了一版邮件回复草稿：\n\n主题：${draft.subject}\n\n${draft.body}\n\n如果你确认，我下一步就发送这封邮件。`,
      nextContext: {
        ...input.context,
        pendingAction: {
          kind: "send_mail",
          draft
        }
      },
      debug: {
        routing: {
          mainAgent: "main-router",
          childAgent: "mail_adapter",
          decisionType: "proposal",
          decisionPolicySkill: decisionPolicy?.id
        }
      }
    }, sessionId);
  }

  if (
    assistantTask.intentKind === "find" &&
    assistantTask.targetKind === "website" &&
    assistantTask.params.publicLookup === true &&
    resolvedDeps.publicLookupAdapter
  ) {
    const query = typeof assistantTask.params.query === "string" ? assistantTask.params.query : message;
    const preferredSourceUrl =
      typeof assistantTask.params.preferredSourceUrl === "string"
        ? assistantTask.params.preferredSourceUrl
        : undefined;

    return runManagedExecutionAction({
      sessionId,
      action: "public_lookup",
      deps: resolvedDeps,
      runtimeAction: {
        kind: "public_lookup",
        query,
        preferredSourceUrl
      },
      decorateResult: (result) => {
        const followUpChoices = inferPublicLookupFollowUpChoices(query);
        const withChoices = followUpChoices
          ? {
              ...result,
              reply: `${result.reply}\n\n如果你想缩小范围，也可以直接回：\n1. ${followUpChoices[0]?.label}\n2. ${followUpChoices[1]?.label}\n3. ${followUpChoices[2]?.label}`,
              nextContext: {
                ...result.nextContext,
                pendingChoice: {
                  kind: "public_lookup" as const,
                  baseQuery: query,
                  sourceReply: result.reply,
                  options: followUpChoices
                }
              }
            }
          : result;

        return attachListSelectionContext(
          {
            ...withChoices,
            debug: {
              routing: {
                mainAgent: "main-router",
                childAgent: "public_lookup",
                decisionType: "public_lookup",
                decisionPolicySkill: decisionPolicy?.id
              }
            }
          },
          input.context
        );
      }
    });
  }

  if (
    shouldUseAssistantProposal({
      task: assistantTask,
      policy: assistantPolicy,
      capabilities
    })
  ) {
    return withSessionContext({
      ...buildAssistantProposal({
        packet,
        task: assistantTask,
        policy: assistantPolicy,
        capabilities
      }),
      debug: {
        routing: {
          mainAgent: "main-router",
          childAgent: "chat",
          decisionType: "proposal",
          decisionPolicySkill: decisionPolicy?.id
        }
      }
    }, sessionId);
  }

  const intent = await resolvedDeps.analyzeIntent({
    runtimeContext
  });
  const decision = decideNextStep({
    packet,
    intent
  });
  const isHighRisk =
    loadedSkill?.riskLevel === "high" || intent.riskLevel === "high" || packet.hints.riskLevel === "high";
  const action = actionFromIntent(intent, loadedSkill);

  if (decision.type === "confirm" && !input.confirm) {
    return withDebug({
      result: withSessionContext({
        mode: "action",
        action,
        riskLevel: "high",
        requiresConfirmation: true,
        plan: ["识别高风险动作", "暂停自动执行", "等待你确认后再继续"],
        reply: "这个请求命中了高风险规则，当前不会自动执行。确认后我才会继续处理。",
        skill: loadedSkill ? toSkillMeta(loadedSkill) : undefined,
        nextContext: {
          ...input.context,
          pendingTask: intent.agent === "chat" ? input.context?.pendingTask : toPendingTask(intent)
        }
      }, sessionId),
      intent,
      childAgent: intent.agent,
      decision,
      decisionPolicy
    });
  }

  if (isHighRisk && input.confirm) {
    return withDebug({
      result: {
        mode: "action",
        action,
        riskLevel: "high",
        requiresConfirmation: false,
        plan: ["已记录高风险确认", "等待后续登录态工具接入"],
        reply: "已记录你的高风险确认。当前 MVP 还没有接入登录态浏览器执行器，因此不会自动登录账号或读取私密页面。",
        skill: loadedSkill ? toSkillMeta(loadedSkill) : undefined,
        nextContext: null
      },
      intent,
      childAgent: intent.agent,
      decision,
      decisionPolicy
    });
  }

  if (decision.type === "ask" && intent.agent === "browser_crawl" && !pendingBrowserCrawl) {
    return withDebug({
      result: withSessionContext({
        mode: "action",
        action: "browser_crawl",
        riskLevel: intent.riskLevel,
        requiresConfirmation: false,
        plan: ["识别为结构化网页采集请求", "当前还缺执行所需参数", "等待你提供入口页 URL"],
        reply: decision.questions.join(" "),
        nextContext: {
          ...input.context,
          pendingTask: toPendingTask(intent)
        }
      }, sessionId),
      intent,
      childAgent: intent.agent,
      decision,
      decisionPolicy
    });
  }

  if (decision.type === "ask") {
    return withDebug({
      result: withSessionContext({
        mode: action ? "action" : "chat",
        action,
        riskLevel: intent.riskLevel,
        requiresConfirmation: false,
        plan: ["识别当前请求", "发现还缺关键信息", "先追问最小必要问题"],
        reply: decision.questions.join(" "),
        nextContext:
          intent.agent === "chat"
            ? input.context ?? null
            : {
                ...input.context,
                pendingTask: toPendingTask(intent)
              }
      }, sessionId),
      intent,
      childAgent: intent.agent,
      decision,
      decisionPolicy
    });
  }

  if (decision.type === "stay_in_chat") {
    const chatResult = await runChatInRuntime({
      sessionId,
      deps: resolvedDeps,
      execute: async ({ onDelta }) =>
        withSessionContext({
          mode: "chat",
          riskLevel: "low",
          requiresConfirmation: false,
          plan: ["理解你的问题", "保持对话模式", "给出直接回答"],
          reply: await resolvedDeps.reply(message, runtimeContext, {
            onDelta
          }),
          nextContext: input.context ?? null
        }, sessionId)
    });

    return withDebug({
      result: attachPendingChoiceContext(chatResult, input.context),
      intent,
      childAgent: "chat",
      decision,
      decisionPolicy
    });
  }

  if (loadedSkill?.executionMode && loadedSkill.executionMode !== "prompt") {
    const handlerAction = actionFromSkillId(loadedSkill.id) ?? "skill";
    const handlerResult = await runActionInRuntime({
      sessionId,
      action: handlerAction,
      deps: resolvedDeps,
      execute: async () =>
        resolvedDeps.executeProjectSkill({
          message,
          context: input.context,
          skill: loadedSkill,
          helpers: {
            reply: (message, runtimeContext, options) =>
              resolvedDeps.reply(message, runtimeContext as ChatRuntimeContext | undefined, options),
            writeReport: resolvedDeps.writeReport,
            collectHotVideos: resolvedDeps.collectHotVideos
          }
        })
    });
    const resultWithListSelection = attachListSelectionContext(handlerResult, input.context);
    const resultWithContinuationChoice = attachPendingChoiceContext(resultWithListSelection, input.context);

    return withDebug({
      result: resultWithContinuationChoice,
      intent,
      childAgent: "skill_task",
      decision,
      decisionPolicy
    });
  }

  const agentRegistry = createChatAgentRegistry();
  const executionAgent = decision.type === "handoff" || decision.type === "execute" ? decision.agent : intent.agent;
  const resolvedAgent = agentRegistry.get(executionAgent);
  if (!resolvedAgent) {
    throw new Error(`Unknown chat agent type: ${executionAgent}`);
  }

  const handoff = createAgentHandoff({
    intent,
    loadedSkill
  });
  const executeGenericAgentTask = async () =>
    executeAgentTask({
      message,
      handoff,
      loadedSkill,
      context: input.context,
      onDelta: undefined,
      deps: {
        reply: (message, options) => resolvedDeps.reply(message, runtimeContext, options),
        writeReport: resolvedDeps.writeReport,
        collectHotVideos: resolvedDeps.collectHotVideos,
        extractPublicPage: resolvedDeps.extractPublicPage,
        crawlSite: resolvedDeps.crawlSite,
        runSkill: resolvedDeps.runSkill,
        listSkills: resolvedDeps.listSkills
      }
    });

  const result =
    action && executionAgent !== "chat"
      ? await runActionInRuntime({
          sessionId,
          action,
          deps: resolvedDeps,
          execute: async ({ onDelta }) => {
            const executed = await executeAgentTask({
              message,
              handoff,
              loadedSkill,
              context: input.context,
              onDelta,
              deps: {
                reply: (message, options) => resolvedDeps.reply(message, runtimeContext, options),
                writeReport: resolvedDeps.writeReport,
                collectHotVideos: resolvedDeps.collectHotVideos,
                extractPublicPage: resolvedDeps.extractPublicPage,
                crawlSite: resolvedDeps.crawlSite,
                runSkill: resolvedDeps.runSkill,
                listSkills: resolvedDeps.listSkills
              }
            });
            if (!executed) {
              throw new Error(`No result returned for action ${action}`);
            }
            return executed;
          }
        })
      : executionAgent === "chat"
        ? await runChatInRuntime({
            sessionId,
            deps: resolvedDeps,
            execute: async ({ onDelta }) => {
              const executed = await executeAgentTask({
                message,
                handoff,
                loadedSkill,
                context: input.context,
                onDelta,
                deps: {
                  reply: (message, options) => resolvedDeps.reply(message, runtimeContext, options),
                  writeReport: resolvedDeps.writeReport,
                  collectHotVideos: resolvedDeps.collectHotVideos,
                  extractPublicPage: resolvedDeps.extractPublicPage,
                  crawlSite: resolvedDeps.crawlSite,
                  runSkill: resolvedDeps.runSkill,
                  listSkills: resolvedDeps.listSkills
                }
              });
              if (!executed) {
                throw new Error("No result returned for chat execution");
              }
              return executed;
            }
          })
      : await executeGenericAgentTask();

  if (result) {
    const resultWithListSelection = attachListSelectionContext(result, input.context);
    const resultWithContinuationChoice = attachPendingChoiceContext(resultWithListSelection, input.context);

    if (
      loadedSkill &&
      resultWithContinuationChoice.mode === "action" &&
      (resultWithContinuationChoice.action === "skill" ||
        resultWithContinuationChoice.action === "write_report" ||
        resultWithContinuationChoice.action === "hot_videos") &&
      !resultWithContinuationChoice.skill
    ) {
      return withDebug({
        result: withSessionContext({
          ...resultWithContinuationChoice,
          skill: toSkillMeta(loadedSkill)
        }, sessionId),
        intent,
        childAgent: executionAgent,
        decision,
        decisionPolicy
      });
    }

    return withDebug({
      result: withSessionContext(resultWithContinuationChoice, sessionId),
      intent,
      childAgent: executionAgent,
      decision,
      decisionPolicy
    });
  }

  return withDebug({
    result: attachPendingChoiceContext(await runChatInRuntime({
      sessionId,
      deps: resolvedDeps,
      execute: async ({ onDelta }) =>
        withSessionContext({
          mode: "chat",
          riskLevel: "low",
          requiresConfirmation: false,
          plan: ["理解你的问题", "选择直接对话模式", "生成简洁回复"],
          reply: await resolvedDeps.reply(message, runtimeContext, {
            onDelta
          })
        }, sessionId)
    }), input.context),
    intent,
    childAgent: "chat",
    decision,
    decisionPolicy
  });
}
