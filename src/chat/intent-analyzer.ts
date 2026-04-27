import type { ChildAgentContractSummary } from "./agent-contracts";
import type {
  ChatAgentType,
  IntentAnalysis,
  IntentDiagnostics,
  IntentSuggestedAction
} from "./intent-schema";
import { generateIntentAnalysis } from "./llm";
import { prepareMessagePacket, type PreparedMessagePacket } from "./preflight";
import type { ChatRuntimeContext } from "./runtime/context-assembler";
import { selectSkillForMessage } from "./skill-router";
import type { LoadedProjectSkill, ProjectSkillSummary } from "./types";

const REPORT_PATTERN = /(分析报告|研究报告|报告|analysis report|write .*report)/i;
const HOT_VIDEO_PATTERN = /(最火的视频|热门视频|热视频|爆款视频|video hot|video trend)/i;
const BROWSER_EXTRACT_PATTERN = /(抓取|爬取|提取|抽取|读取网页|网页内容|页面内容)/i;
const BROWSER_CRAWL_PATTERN = /(多页面|子链接|继续抓取|批量抓取|自动发现|整站|crawl)/i;
const STRUCTURED_WEB_DATA_PATTERN =
  /(淘宝|天猫|京东|拼多多|1688|亚马逊|商品|店铺|价格|销量|sku|表格|链接地址)/i;
const DEFAULT_REQUIRED_SLOTS: Partial<Record<ChatAgentType, string[]>> = {
  browser_crawl: ["seedUrl"],
  browser_extract: ["url"]
};

function normalizeSuggestedAction(
  value: unknown,
  fallback: IntentSuggestedAction = "stay_in_chat"
): IntentSuggestedAction {
  if (
    value === "execute" ||
    value === "ask" ||
    value === "confirm" ||
    value === "handoff" ||
    value === "stay_in_chat"
  ) {
    return value;
  }

  return fallback;
}

function normalizeIntent(input: Partial<IntentAnalysis> | null | undefined): IntentAnalysis | null {
  if (!input?.agent || !input.taskType) {
    return null;
  }

  return {
    agent: input.agent,
    taskType: input.taskType,
    confidence:
      typeof input.confidence === "number" && Number.isFinite(input.confidence)
        ? Math.max(0, Math.min(1, input.confidence))
        : 0.5,
    riskLevel: input.riskLevel === "high" ? "high" : "low",
    summary: typeof input.summary === "string" ? input.summary : "",
    slots: typeof input.slots === "object" && input.slots ? input.slots : {},
    missingSlots: Array.isArray(input.missingSlots)
      ? input.missingSlots.filter((slot): slot is string => typeof slot === "string")
      : [],
    needsClarification: Boolean(input.needsClarification),
    clarifyingQuestions: Array.isArray(input.clarifyingQuestions)
      ? input.clarifyingQuestions.filter((question): question is string => typeof question === "string")
      : [],
    suggestedAction: normalizeSuggestedAction(input.suggestedAction),
    matchedSkillId: typeof input.matchedSkillId === "string" ? input.matchedSkillId : undefined,
    diagnostics:
      typeof input.diagnostics === "object" && input.diagnostics
        ? {
            source: input.diagnostics.source === "llm" ? "llm" : "fallback",
            chosenBy:
              typeof input.diagnostics.chosenBy === "string" ? input.diagnostics.chosenBy : "llm",
            reasoningSummary:
              typeof input.diagnostics.reasoningSummary === "string"
                ? input.diagnostics.reasoningSummary
                : "",
            rejectedCandidates: Array.isArray(input.diagnostics.rejectedCandidates)
              ? input.diagnostics.rejectedCandidates.filter(
                  (candidate): candidate is string => typeof candidate === "string"
                )
              : [],
            candidateAgents: Array.isArray(input.diagnostics.candidateAgents)
              ? input.diagnostics.candidateAgents.filter(
                  (candidate): candidate is string => typeof candidate === "string"
                )
              : [],
            candidateSkills: Array.isArray(input.diagnostics.candidateSkills)
              ? input.diagnostics.candidateSkills.filter(
                  (candidate): candidate is string => typeof candidate === "string"
                )
              : []
          }
        : undefined
  };
}

function selectSkillSummary(message: string, availableSkills: ProjectSkillSummary[]) {
  return selectSkillForMessage(message, availableSkills);
}

function hasDirectSkillTrigger(message: string, skill: ProjectSkillSummary) {
  const normalizedMessage = message.trim().toLowerCase();
  return [skill.id, skill.name, ...skill.triggers].some((candidate) => {
    const normalizedCandidate = candidate.trim().toLowerCase();
    return Boolean(normalizedCandidate && normalizedMessage.includes(normalizedCandidate));
  });
}

function selectAgentFromContracts(
  message: string,
  availableAgentContracts: ChildAgentContractSummary[] = []
): Extract<ChatAgentType, "browser_crawl" | "browser_extract" | "report"> | null {
  const normalizedMessage = message.trim().toLowerCase();
  let selected: Extract<ChatAgentType, "browser_crawl" | "browser_extract" | "report"> | null = null;
  let selectedScore = 0;

  for (const contract of availableAgentContracts) {
    if (
      contract.agentType !== "browser_crawl" &&
      contract.agentType !== "browser_extract" &&
      contract.agentType !== "report"
    ) {
      continue;
    }

    for (const hint of contract.routingHints ?? []) {
      const normalizedHint = hint.trim().toLowerCase();
      if (!normalizedHint || !normalizedMessage.includes(normalizedHint)) {
        continue;
      }

      const score = normalizedHint.length;
      if (score >= selectedScore) {
        selected = contract.agentType;
        selectedScore = score;
      }
    }
  }

  return selected;
}

function findAgentContract(
  agentType: Extract<ChatAgentType, "browser_crawl" | "browser_extract">,
  availableAgentContracts: ChildAgentContractSummary[] = []
) {
  return availableAgentContracts.find((contract) => contract.agentType === agentType);
}

function hasSlotValue(value: unknown) {
  if (typeof value === "string") {
    return value.trim().length > 0;
  }

  return value !== undefined && value !== null;
}

function computeMissingSlots(
  agentType: Extract<ChatAgentType, "browser_crawl" | "browser_extract">,
  slots: Record<string, unknown>,
  availableAgentContracts: ChildAgentContractSummary[] = []
) {
  const requiredSlots =
    findAgentContract(agentType, availableAgentContracts)?.requiredSlots ??
    DEFAULT_REQUIRED_SLOTS[agentType] ??
    [];

  return requiredSlots.filter((slot) => !hasSlotValue(slots[slot]));
}

function buildClarifyingQuestions(agentType: ChatAgentType, missingSlots: string[]) {
  if (missingSlots.length === 0) {
    return [];
  }

  if (agentType === "browser_crawl" && missingSlots.includes("seedUrl")) {
    const remaining = missingSlots.filter((slot) => slot !== "seedUrl");
    if (remaining.length === 0) {
      return ["请提供入口页 URL，例如搜索结果页、榜单页或店铺商品页。"];
    }

    return [`请先提供入口页 URL，并补充这些字段：${remaining.join("、")}。`];
  }

  if (agentType === "browser_extract" && missingSlots.includes("url")) {
    const remaining = missingSlots.filter((slot) => slot !== "url");
    if (remaining.length === 0) {
      return ["请提供要提取的网页 URL。"];
    }

    return [`请提供要提取的网页 URL，并补充这些字段：${remaining.join("、")}。`];
  }

  return [`当前还缺这些字段：${missingSlots.join("、")}。请先补充后我再继续。`];
}

function buildRejectedCandidates(params: {
  chosenAgent: ChatAgentType;
  selectedSkill?: ProjectSkillSummary | LoadedProjectSkill;
  hintedAgent?: Extract<ChatAgentType, "browser_crawl" | "browser_extract" | "report"> | null;
}) {
  const rejected = new Set<string>();

  if (params.hintedAgent && params.hintedAgent !== params.chosenAgent) {
    rejected.add(`contract:${params.hintedAgent}`);
  }

  if (params.selectedSkill && params.chosenAgent !== "skill_task") {
    rejected.add(`skill:${params.selectedSkill.id}`);
  }

  return Array.from(rejected);
}

function buildFallbackDiagnostics(params: {
  chosenAgent: ChatAgentType;
  chosenBy: string;
  reasoningSummary: string;
  selectedSkill?: ProjectSkillSummary | LoadedProjectSkill;
  hintedAgent?: Extract<ChatAgentType, "browser_crawl" | "browser_extract" | "report"> | null;
}): IntentDiagnostics {
  const candidateAgents = params.hintedAgent ? [params.hintedAgent] : [];
  const candidateSkills = params.selectedSkill ? [params.selectedSkill.id] : [];

  return {
    source: "fallback",
    chosenBy: params.chosenBy,
    reasoningSummary: params.reasoningSummary,
    rejectedCandidates: buildRejectedCandidates(params),
    candidateAgents,
    candidateSkills
  };
}

function finalizeSuggestedAction(
  intent: IntentAnalysis,
  packet: PreparedMessagePacket
): IntentSuggestedAction {
  if (intent.riskLevel === "high" && intent.agent !== "chat") {
    return "confirm";
  }

  if (intent.missingSlots.length > 0 || intent.needsClarification) {
    return "ask";
  }

  if (intent.agent === "chat") {
    return packet.hints.looksLikeExecution ? "ask" : "stay_in_chat";
  }

  return "handoff";
}

function applyDiscussionOverride(intent: IntentAnalysis, packet: PreparedMessagePacket): IntentAnalysis {
  if (
    !packet.hints.discussionFocus ||
    packet.context?.pendingTask ||
    intent.agent === "report" ||
    intent.agent === "skill_task"
  ) {
    return intent;
  }

  return {
    agent: "chat",
    taskType: "general_chat",
    confidence: Math.max(intent.confidence, 0.86),
    riskLevel: "low",
    summary: "讨论执行方案取舍",
    slots: {},
    missingSlots: [],
    needsClarification: false,
    clarifyingQuestions: [],
    suggestedAction: "stay_in_chat",
    diagnostics: {
      source: intent.diagnostics?.source ?? "fallback",
      chosenBy: `${intent.diagnostics?.chosenBy ?? "fallback"}:discussion_override`,
      reasoningSummary:
        "Preflight marked this as a discussion-first request, so it stays in chat instead of forcing execution.",
      rejectedCandidates: intent.diagnostics?.rejectedCandidates ?? [],
      candidateAgents: intent.diagnostics?.candidateAgents ?? [],
      candidateSkills: intent.diagnostics?.candidateSkills ?? []
    }
  };
}

function repairIntentFromKnownSeedUrl(
  intent: IntentAnalysis,
  packet: PreparedMessagePacket
): IntentAnalysis {
  if (intent.agent !== "browser_crawl") {
    return intent;
  }

  const existingSeedUrl =
    typeof intent.slots.seedUrl === "string" && intent.slots.seedUrl.trim()
      ? intent.slots.seedUrl.trim()
      : undefined;

  if (existingSeedUrl || !intent.missingSlots.includes("seedUrl")) {
    return intent;
  }

  const inferredSeedUrl = packet.hints.knownSiteSeedUrl;
  if (!inferredSeedUrl) {
    return intent;
  }

  return {
    ...intent,
    taskType: "public_page_crawl",
    slots: {
      ...intent.slots,
      seedUrl: inferredSeedUrl
    },
    missingSlots: intent.missingSlots.filter((slot) => slot !== "seedUrl"),
    needsClarification: false,
    clarifyingQuestions: [],
    suggestedAction: "handoff",
    diagnostics: {
      source: "llm",
      chosenBy: "llm:repaired:known_site_seed_url",
      reasoningSummary: "LLM selected browser_crawl; the preflight layer filled seedUrl from a known-site mapping.",
      rejectedCandidates: intent.diagnostics?.rejectedCandidates ?? [],
      candidateAgents: intent.diagnostics?.candidateAgents ?? [],
      candidateSkills: intent.diagnostics?.candidateSkills ?? []
    }
  };
}

function fallbackIntent(packet: PreparedMessagePacket): IntentAnalysis {
  const { message, availableSkills = [], availableAgentContracts = [] } = packet;
  const riskLevel = packet.hints.riskLevel;
  const pendingTask = packet.context?.pendingTask;
  const selectedSkill = packet.matchedSkill ?? selectSkillSummary(message, availableSkills);
  const hintedAgent = selectAgentFromContracts(message, availableAgentContracts);
  const pendingTaskSlots = packet.hints.pendingTaskSlotFill;

  if (pendingTask && pendingTaskSlots) {
    const missingSlots =
      pendingTask.agent === "browser_crawl"
        ? computeMissingSlots("browser_crawl", pendingTaskSlots, availableAgentContracts)
        : pendingTask.agent === "browser_extract"
          ? computeMissingSlots("browser_extract", pendingTaskSlots, availableAgentContracts)
          : [];

    return {
      agent: pendingTask.agent,
      taskType: pendingTask.taskType,
      confidence: Math.max(pendingTask.confidence, 0.9),
      riskLevel,
      summary: pendingTask.summary,
      slots: pendingTaskSlots,
      missingSlots,
      needsClarification: missingSlots.length > 0,
      clarifyingQuestions: buildClarifyingQuestions(pendingTask.agent, missingSlots),
      suggestedAction: missingSlots.length > 0 ? "ask" : "handoff",
      matchedSkillId: pendingTask.matchedSkillId,
      diagnostics: buildFallbackDiagnostics({
        chosenAgent: pendingTask.agent,
        chosenBy: `fallback:pending_task_slot_fill:${pendingTask.agent}`,
        reasoningSummary: "Filled the missing slot from the user's follow-up reply and continued the pending task.",
        selectedSkill,
        hintedAgent
      })
    };
  }

  if (
    (pendingTask?.agent === "browser_crawl" || packet.context?.browserCrawl) &&
    packet.context?.browserCrawl?.seedUrl
  ) {
    return {
      agent: "browser_crawl",
      taskType: pendingTask?.taskType ?? "public_page_crawl",
      confidence: 0.9,
      riskLevel,
      summary: pendingTask?.summary || "继续补全多页面抓取参数",
      slots: {
        ...(pendingTask?.slots ?? {}),
        seedUrl: packet.context.browserCrawl.seedUrl,
        outputFormat: packet.hints.outputFormat ?? pendingTask?.slots.outputFormat ?? "table"
      },
      missingSlots: [],
      needsClarification: false,
      clarifyingQuestions: [],
      suggestedAction: "handoff",
      matchedSkillId: pendingTask?.matchedSkillId,
      diagnostics: buildFallbackDiagnostics({
        chosenAgent: "browser_crawl",
        chosenBy: "fallback:pending_browser_crawl",
        reasoningSummary: "Resumed the pending browser_crawl task from session context.",
        selectedSkill,
        hintedAgent
      })
    };
  }

  if (selectedSkill?.id === "write-report" || hintedAgent === "report" || REPORT_PATTERN.test(message)) {
    const chosenBy =
      selectedSkill?.id === "write-report"
        ? `fallback:skill_summary:${selectedSkill.id}`
        : hintedAgent === "report"
          ? "fallback:contract_hint:report"
          : "fallback:pattern:report";
    return {
      agent: "report",
      taskType: "report_generation",
      confidence: 0.92,
      riskLevel,
      summary: "生成报告",
      slots: {},
      missingSlots: [],
      needsClarification: false,
      clarifyingQuestions: [],
      suggestedAction: "handoff",
      matchedSkillId: selectedSkill?.id,
      diagnostics: buildFallbackDiagnostics({
        chosenAgent: "report",
        chosenBy,
        reasoningSummary:
          hintedAgent === "report"
            ? "Selected report because child-agent routingHints matched the message."
            : selectedSkill?.id === "write-report"
              ? "Selected report because the write-report skill summary matched."
              : "Selected report because the legacy report pattern matched the message.",
        selectedSkill,
        hintedAgent
      })
    };
  }

  if (selectedSkill) {
    const chosenBy = hasDirectSkillTrigger(message, selectedSkill)
      ? `fallback:skill_trigger:${selectedSkill.id}`
      : `fallback:skill_summary:${selectedSkill.id}`;
    return {
      agent: "skill_task",
      taskType: selectedSkill.id,
      confidence: 0.9,
      riskLevel: selectedSkill.riskLevel,
      summary: `使用技能 ${selectedSkill.name}`,
      slots: {},
      missingSlots: [],
      needsClarification: false,
      clarifyingQuestions: [],
      suggestedAction: "handoff",
      matchedSkillId: selectedSkill.id,
      diagnostics: buildFallbackDiagnostics({
        chosenAgent: "skill_task",
        chosenBy,
        reasoningSummary:
          chosenBy.startsWith("fallback:skill_trigger:")
            ? "Selected skill_task because the skill id/name/trigger matched the message."
            : "Selected skill_task because the skill summary description matched the message.",
        selectedSkill,
        hintedAgent
      })
    };
  }

  if (HOT_VIDEO_PATTERN.test(message)) {
    return {
      agent: "skill_task",
      taskType: "hot-videos",
      confidence: 0.85,
      riskLevel,
      summary: "查询热视频",
      slots: {},
      missingSlots: [],
      needsClarification: false,
      clarifyingQuestions: [],
      suggestedAction: "handoff",
      matchedSkillId: "hot-videos",
      diagnostics: buildFallbackDiagnostics({
        chosenAgent: "skill_task",
        chosenBy: "fallback:pattern:hot-videos",
        reasoningSummary: "Selected the hot-videos skill because the legacy hot-video pattern matched.",
        hintedAgent
      })
    };
  }

  if (packet.hints.discussionFocus) {
    return {
      agent: "chat",
      taskType: "general_chat",
      confidence: 0.86,
      riskLevel: "low",
      summary: "讨论执行方案取舍",
      slots: {},
      missingSlots: [],
      needsClarification: false,
      clarifyingQuestions: [],
      suggestedAction: "stay_in_chat",
      diagnostics: buildFallbackDiagnostics({
        chosenAgent: "chat",
        chosenBy: "fallback:discussion_first:chat",
        reasoningSummary:
          "Preflight classified this as a discussion-first request, so it stays in chat instead of forcing execution.",
        selectedSkill,
        hintedAgent
      })
    };
  }

  const wantsStructuredCrawl =
    hintedAgent === "browser_crawl" ||
    STRUCTURED_WEB_DATA_PATTERN.test(message) ||
    BROWSER_CRAWL_PATTERN.test(message);
  const wantsBrowserExtract =
    hintedAgent === "browser_extract" || BROWSER_EXTRACT_PATTERN.test(message);

  if (wantsStructuredCrawl) {
    const slots = {
      ...(packet.hints.seedUrlCandidate ? { seedUrl: packet.hints.seedUrlCandidate } : {}),
      outputFormat: packet.hints.outputFormat ?? "table",
      fields: packet.hints.requestedFields ?? []
    };
    const missingSlots = computeMissingSlots("browser_crawl", slots, availableAgentContracts);

    return {
      agent: "browser_crawl",
      taskType: packet.hints.seedUrlCandidate ? "public_page_crawl" : "ecommerce_listing_extract",
      confidence: packet.hints.seedUrlCandidate ? 0.95 : 0.94,
      riskLevel,
      summary: packet.hints.seedUrlCandidate ? "分析入口页并继续抓取子链接" : "抓取列表页并结构化输出",
      slots,
      missingSlots,
      needsClarification: missingSlots.length > 0,
      clarifyingQuestions: buildClarifyingQuestions("browser_crawl", missingSlots),
      suggestedAction: missingSlots.length > 0 ? "ask" : "handoff",
      diagnostics: buildFallbackDiagnostics({
        chosenAgent: "browser_crawl",
        chosenBy:
          packet.hints.knownSiteSeedUrl
            ? "fallback:known_site_seed_url:browser_crawl"
            : hintedAgent === "browser_crawl"
              ? "fallback:contract_hint:browser_crawl"
              : "fallback:pattern:browser_crawl",
        reasoningSummary:
          packet.hints.knownSiteSeedUrl
            ? "Selected browser_crawl and filled the seed URL from a known-site mapping."
            : hintedAgent === "browser_crawl"
              ? "Selected browser_crawl because child-agent routingHints matched the message."
              : "Selected browser_crawl because structured crawl patterns matched the message.",
        selectedSkill,
        hintedAgent
      })
    };
  }

  if (wantsBrowserExtract) {
    const slots = {
      ...(packet.hints.urlCandidate ? { url: packet.hints.urlCandidate } : {})
    };
    const missingSlots = computeMissingSlots("browser_extract", slots, availableAgentContracts);

    return {
      agent: "browser_extract",
      taskType: "public_page_extract",
      confidence: packet.hints.urlCandidate ? 0.9 : 0.82,
      riskLevel,
      summary: "抓取单个公开网页",
      slots,
      missingSlots,
      needsClarification: missingSlots.length > 0,
      clarifyingQuestions: buildClarifyingQuestions("browser_extract", missingSlots),
      suggestedAction: missingSlots.length > 0 ? "ask" : "handoff",
      diagnostics: buildFallbackDiagnostics({
        chosenAgent: "browser_extract",
        chosenBy:
          hintedAgent === "browser_extract"
            ? "fallback:contract_hint:browser_extract"
            : "fallback:pattern:browser_extract",
        reasoningSummary:
          hintedAgent === "browser_extract"
            ? "Selected browser_extract because child-agent routingHints matched the message."
            : "Selected browser_extract because single-page extraction patterns matched the message.",
        selectedSkill,
        hintedAgent
      })
    };
  }

  return {
    agent: "chat",
    taskType: "general_chat",
    confidence: 0.8,
    riskLevel,
    summary: packet.hints.looksLikeExecution ? "执行目标还不够明确" : "普通聊天",
    slots: {},
    missingSlots: [],
    needsClarification: packet.hints.looksLikeExecution,
    clarifyingQuestions: packet.hints.looksLikeExecution
      ? ["我还需要更多信息才能继续，请补充你的目标、入口页或输出要求。"]
      : [],
    suggestedAction: packet.hints.looksLikeExecution ? "ask" : "stay_in_chat",
    diagnostics: buildFallbackDiagnostics({
      chosenAgent: "chat",
      chosenBy: "fallback:default:chat",
      reasoningSummary:
        packet.hints.looksLikeExecution
          ? "The request looks action-oriented but is too underspecified, so it stays in chat and asks for a concrete goal."
          : "No stronger skill or child-agent signal matched, so the request stays in chat.",
      selectedSkill,
      hintedAgent
    })
  };
}

export async function analyzeUserIntent(
  params: {
    message?: string;
    runtimeContext?: ChatRuntimeContext;
    packet?: PreparedMessagePacket;
    context?: PreparedMessagePacket["context"];
    matchedSkill?: LoadedProjectSkill;
    availableSkills?: ProjectSkillSummary[];
    availableAgentContracts?: ChildAgentContractSummary[];
    decisionPolicy?: LoadedProjectSkill;
  },
  deps: {
    inferWithLlm?: (input: {
      message: string;
      runtimeContext?: ChatRuntimeContext;
      packet: PreparedMessagePacket;
      context?: PreparedMessagePacket["context"];
      availableSkills?: ProjectSkillSummary[];
      availableAgentContracts?: ChildAgentContractSummary[];
      decisionPolicy?: {
        id: string;
        name: string;
        description: string;
        instructions: string;
      };
      matchedSkill?: {
        id: string;
        name: string;
        description: string;
      };
    }) => Promise<Partial<IntentAnalysis> | null>;
  } = {}
): Promise<IntentAnalysis> {
  const packet =
    params.runtimeContext?.packet ??
    params.packet ??
    prepareMessagePacket({
      message: params.message ?? "",
      context: params.context,
      matchedSkill: params.matchedSkill,
      availableSkills: params.availableSkills,
      availableAgentContracts: params.availableAgentContracts,
      decisionPolicy: params.decisionPolicy
    });
  const inferWithLlm = deps.inferWithLlm ?? generateIntentAnalysis;
  const selectedSkill = packet.matchedSkill ?? selectSkillSummary(packet.message, packet.availableSkills ?? []);
  const hintedAgent = selectAgentFromContracts(packet.message, packet.availableAgentContracts);
  const llmResult = normalizeIntent(
    await inferWithLlm({
      message: packet.message,
      runtimeContext: params.runtimeContext,
      packet,
      context: packet.context,
      availableSkills: packet.availableSkills,
      availableAgentContracts: packet.availableAgentContracts,
      decisionPolicy: packet.decisionPolicy
        ? {
            id: packet.decisionPolicy.id,
            name: packet.decisionPolicy.name,
            description: packet.decisionPolicy.description,
            instructions: packet.decisionPolicy.instructions
          }
        : undefined,
      matchedSkill: packet.matchedSkill
        ? {
            id: packet.matchedSkill.id,
            name: packet.matchedSkill.name,
            description: packet.matchedSkill.description
          }
        : undefined
    }).catch(() => null)
  );

  if (llmResult) {
    const repaired = repairIntentFromKnownSeedUrl(
      {
        ...llmResult,
        suggestedAction: finalizeSuggestedAction(llmResult, packet),
        diagnostics:
          llmResult.diagnostics ??
          {
            source: "llm",
            chosenBy: "llm",
            reasoningSummary: llmResult.summary || "LLM selected the intent.",
            rejectedCandidates: buildRejectedCandidates({
              chosenAgent: llmResult.agent,
              selectedSkill,
              hintedAgent
            }),
            candidateAgents: hintedAgent ? [hintedAgent] : [],
            candidateSkills: selectedSkill ? [selectedSkill.id] : []
          }
      },
      packet
    );

    return applyDiscussionOverride(repaired, packet);
  }

  return fallbackIntent(packet);
}
