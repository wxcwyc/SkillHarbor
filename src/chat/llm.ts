import { createMemoryDatabase, type MemoryDatabase } from "../db/client";
import { forceRefreshPreferredCodexOAuthConnection } from "../llm/auth/refresh-preferred-connection";
import {
  resolveConnectionWithRefresh,
  type ResolveConnectionOptions
} from "../llm/auth/resolve-connection";
import type { ResolvedLlmConnection } from "../llm/auth/types";
import {
  assertLlmDailyTokenBudgetAvailable,
  recordLlmTokenUsage
} from "../llm/token-budget";
import { extractTokenUsage } from "../llm/token-usage";
import type { ChatRuntimeContext } from "./runtime/context-assembler";
import type { LoadedProjectSkill } from "./types";

type ChatLlmOptions = ResolveConnectionOptions & {
  db?: MemoryDatabase;
  connection?: ResolvedLlmConnection | null;
  runtimeContext?: ChatRuntimeContext;
  onDelta?: (delta: string) => void;
};

function normalizeRequestedConnection(connection: ResolvedLlmConnection | null | undefined) {
  if (connection?.authType === "codex-session") {
    return null;
  }

  return connection;
}

function usesResponsesApi(baseUrl: string) {
  return /\/responses$/.test(baseUrl);
}

function usesCodexResponsesApi(baseUrl: string) {
  return /chatgpt\.com\/backend-api\/codex\/responses$/.test(baseUrl);
}

function buildChatCompletionsBody(model: string, systemPrompt: string, userInput: unknown) {
  return {
    model,
    messages: [
      {
        role: "system",
        content: systemPrompt
      },
      {
        role: "user",
        content: JSON.stringify(userInput)
      }
    ]
  };
}

function buildResponsesBody(model: string, systemPrompt: string, userInput: unknown) {
  return {
    model,
    input: [
      {
        role: "system",
        content: [
          {
            type: "input_text",
            text: systemPrompt
          }
        ]
      },
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: JSON.stringify(userInput)
          }
        ]
      }
    ]
  };
}

function buildCodexResponsesBody(model: string, systemPrompt: string, userInput: unknown) {
  return {
    model,
    stream: true,
    store: false,
    instructions: systemPrompt,
    input: [
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: JSON.stringify(userInput)
          }
        ]
      }
    ],
    text: {
      verbosity: "medium"
    },
    include: ["reasoning.encrypted_content"]
  };
}

function parseSseEventChunks(raw: string) {
  return raw
    .split("\n\n")
    .map((chunk) =>
      chunk
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
    )
    .filter((dataLines) => dataLines.length > 0)
    .map((dataLines) => dataLines.join("\n").trim())
    .filter((joined) => joined && joined !== "[DONE]");
}

function parseSseData(raw: string) {
  const events: unknown[] = [];

  for (const joined of parseSseEventChunks(raw)) {
    try {
      events.push(JSON.parse(joined));
    } catch {
      // Ignore malformed SSE events.
    }
  }

  return events;
}

function extractProviderContent(payload: unknown, baseUrl: string) {
  if (usesResponsesApi(baseUrl) || usesCodexResponsesApi(baseUrl)) {
    const typed = payload as {
      output_text?: string;
      output?: Array<{
        content?: Array<{
          type?: string;
          text?: string;
        }>;
      }>;
    };

    if (typed.output_text) {
      return typed.output_text;
    }

    return typed.output
      ?.flatMap((entry) => entry.content ?? [])
      .find((entry) => (entry.type === "output_text" || entry.type === "text") && entry.text)?.text;
  }

  const typed = payload as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  return typed.choices?.[0]?.message?.content;
}

function extractCodexSseContent(raw: string) {
  const events = parseSseData(raw) as Array<{
    type?: string;
    delta?: string;
    response?: {
      output_text?: string;
      output?: Array<{
        content?: Array<{
          type?: string;
          text?: string;
        }>;
      }>;
    };
  }>;

  let outputText = "";

  for (const event of events) {
    if (event.type === "response.output_text.delta" && event.delta) {
      outputText += event.delta;
    }

    if ((event.type === "response.completed" || event.type === "response.done") && event.response) {
      return extractProviderContent(event.response, "https://chatgpt.com/backend-api/codex/responses");
    }
  }

  return outputText || undefined;
}

async function readProviderError(response: Response) {
  const text = await response.text();

  if (!text) {
    return `LLM provider failed with ${response.status}`;
  }

  try {
    const payload = JSON.parse(text) as {
      error?: {
        message?: string;
      };
    };

    return `LLM provider failed with ${response.status}: ${payload.error?.message ?? text}`;
  } catch {
    return `LLM provider failed with ${response.status}: ${text}`;
  }
}

async function resolveChatConnection(options: ChatLlmOptions) {
  if (options.connection !== undefined) {
    return normalizeRequestedConnection(options.connection);
  }

  return resolveConnectionWithRefresh(options.db ?? createMemoryDatabase(), {
    codexAuthFilePath: options.codexAuthFilePath,
    baseUrl: options.baseUrl,
    model: options.model,
    apiKeyConfig: options.apiKeyConfig,
    enableApiKeyFallback: options.enableApiKeyFallback
  });
}

function shouldRetryCodexOauthAfterAuthFailure(params: {
  status: number;
  errorMessage: string;
  connection: ResolvedLlmConnection | null;
  options: ChatLlmOptions;
}) {
  return (
    params.status === 401 &&
    params.connection?.authType === "codex-oauth" &&
    params.options.connection === undefined &&
    /expired|sign in again|signing in again/i.test(params.errorMessage)
  );
}

async function requestProviderText(
  connection: ResolvedLlmConnection,
  systemPrompt: string,
  userInput: unknown,
  onDelta?: (delta: string) => void
) {
  const response = await fetch(connection.baseUrl, {
    method: "POST",
    headers: connection.headers,
    body: JSON.stringify(
      usesCodexResponsesApi(connection.baseUrl)
        ? buildCodexResponsesBody(connection.model, systemPrompt, userInput)
        : usesResponsesApi(connection.baseUrl)
          ? buildResponsesBody(connection.model, systemPrompt, userInput)
          : buildChatCompletionsBody(connection.model, systemPrompt, userInput)
    )
  });

  if (!response.ok) {
    return {
      ok: false as const,
      status: response.status,
      errorMessage: await readProviderError(response)
    };
  }

  if (usesCodexResponsesApi(connection.baseUrl)) {
    const reader = response.body?.getReader();

    if (reader) {
      const decoder = new TextDecoder();
      let buffer = "";
      let outputText = "";

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        buffer += decoder.decode(value, {
          stream: true
        });

        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";

        for (const joined of parseSseEventChunks(chunks.join("\n\n"))) {
          try {
            const event = JSON.parse(joined) as {
              type?: string;
              delta?: string;
              response?: unknown;
            };

            if (event.type === "response.output_text.delta" && event.delta) {
              outputText += event.delta;
              onDelta?.(event.delta);
            }

            if ((event.type === "response.completed" || event.type === "response.done") && event.response) {
              const completedText = extractProviderContent(
                event.response,
                "https://chatgpt.com/backend-api/codex/responses"
              );
              return {
                ok: true as const,
                content: completedText ?? outputText,
                usage: extractTokenUsage(event.response)
              };
            }
          } catch {
            // Ignore malformed SSE events.
          }
        }
      }

      if (buffer.trim()) {
        const finalText = extractCodexSseContent(buffer) ?? outputText;
        return {
          ok: true as const,
          content: finalText,
          usage: null
        };
      }

      return {
        ok: true as const,
        content: outputText || undefined,
        usage: null
      };
    }

    const raw = await response.text();
    return {
      ok: true as const,
      content: extractCodexSseContent(raw),
      usage: null
    };
  }

  const payload = await response.json();
  const content = extractProviderContent(payload, connection.baseUrl);
  const usage = extractTokenUsage(payload);

  if (content) {
    onDelta?.(content);
  }

  return {
    ok: true as const,
    content,
    usage
  };
}

async function requestText(systemPrompt: string, userInput: unknown, options: ChatLlmOptions = {}) {
  let connection = await resolveChatConnection(options);

  if (!connection || connection.state !== "connected") {
    return null;
  }

  assertLlmDailyTokenBudgetAvailable("llm.chat");
  let providerResult = await requestProviderText(connection, systemPrompt, userInput, options.onDelta);

  if (
    !providerResult.ok &&
    shouldRetryCodexOauthAfterAuthFailure({
      status: providerResult.status,
      errorMessage: providerResult.errorMessage,
      connection,
      options
    })
  ) {
    await forceRefreshPreferredCodexOAuthConnection(options.db ?? createMemoryDatabase());
    const refreshedConnection = await resolveChatConnection(options);
    if (refreshedConnection?.state === "connected") {
      connection = refreshedConnection;
      providerResult = await requestProviderText(connection, systemPrompt, userInput, options.onDelta);
    }
  }

  if (!providerResult.ok) {
    throw new Error(providerResult.errorMessage);
  }

  if (providerResult.usage) {
    recordLlmTokenUsage({
      source: "llm.chat",
      model: connection.model,
      usage: providerResult.usage
    });
  }

  return providerResult.content ?? null;
}

function buildFallbackReply(message: string) {
  return `我已经收到你的目标：${message}。当前 MVP 支持普通对话、报告生成和高风险确认。如果你想执行任务，可以直接说“写一篇关于 xxx 的分析报告”。`;
}

function buildFallbackReport(topic: string) {
  return `# ${topic}分析报告

## 摘要

当前没有可用的大模型连接，因此先给出结构化草稿，便于你继续补充。

## 现状判断

- 这个主题适合先用公开资料做一轮事实核对。
- 优先识别市场信号、用户痛点和差异化机会。

## 关键观察

- 先梳理用户需求是否足够高频。
- 再判断现有方案是否已经过度拥挤。
- 最后评估进入门槛和执行成本。

## 建议动作

1. 先补一轮公开数据与案例。
2. 再拆成 2 到 3 个可验证假设。
3. 最后决定是否值得投入更重的调研或开发。`;
}

function stripCodeFence(value: string) {
  const trimmed = value.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced?.[1] ?? trimmed;
}

export type PublicLookupPlan = {
  strategy: "candidate_urls" | "search_first" | "direct_url";
  candidateUrls: string[];
};

function buildPublicLookupPlannerSystemPrompt() {
  return [
    "You plan public web lookups for SkillHarbor.",
    "Choose likely public sources for a user's query.",
    "Return JSON only.",
    "Schema:",
    "{",
    '  "strategy": "candidate_urls|search_first|direct_url",',
    '  "candidateUrls": ["https://..."]',
    "}",
    "Hard constraints:",
    "- Prefer public, non-login, likely accessible sources.",
    "- If there is a likely official or highly relevant public page, include it first.",
    "- If direct sources may be brittle or region-specific, you may use search-first.",
    "- Return only 1 to 3 candidateUrls.",
    "- Do not include explanations outside the JSON."
  ].join("\n");
}

export function buildIntentAnalysisSystemPrompt(
  params?: {
    decisionPolicy?: Pick<LoadedProjectSkill, "id" | "name" | "description" | "instructions">;
    routingNotes?: string[];
    routingRules?: Array<{
      target: string;
      when: string;
      avoid?: string;
    }>;
  }
) {
  const routingNoteBlock =
    params?.routingNotes && params.routingNotes.length > 0
      ? `Routing notes:\n- ${params.routingNotes.join("\n- ")}`
      : "";
  const routingRuleBlock =
    params?.routingRules && params.routingRules.length > 0
      ? [
          "Routing rules:",
          ...params.routingRules.map((rule) =>
            `- ${rule.target}: ${rule.when}${rule.avoid ? `；avoid: ${rule.avoid}` : ""}`
          )
        ].join("\n")
      : "";

  return [
    "You are the main routing agent for SkillHarbor.",
    "Decide the user's intent after deterministic preflight and suggest what the decision layer should do next.",
    "Return JSON only.",
    "Schema:",
    "{",
    '  "agent": "chat|browser_extract|browser_crawl|report|skill_task",',
    '  "taskType": "string",',
    '  "confidence": 0.0,',
    '  "riskLevel": "low|high",',
    '  "summary": "string",',
    '  "slots": {},',
    '  "missingSlots": [],',
    '  "needsClarification": true,',
    '  "clarifyingQuestions": [],',
    '  "suggestedAction": "execute|ask|confirm|handoff|stay_in_chat",',
    '  "matchedSkillId": "optional-string"',
    "}",
    "Hard constraints:",
    "- Respect the schema exactly and do not add extra fields.",
    "- The input already includes a preflight packet with deterministic hints. Use it instead of re-parsing the raw message from scratch.",
    "- Use conversationHistory and longTermMemories to resolve omitted references when possible.",
    "- If the user says '继续/详细展开/接着做', prefer inheriting prior entities from context instead of asking to repeat.",
    "- Use availableAgentContracts to understand each child agent's required slots and output boundaries before choosing an agent.",
    "- If a required input like seedUrl is missing, set needsClarification=true and list missingSlots.",
    "- If the message is discussion-first, explanatory, or comparing approaches, prefer agent=chat and suggestedAction=stay_in_chat.",
    "- If the user wants execution and the task is ready for a child agent, prefer suggestedAction=handoff.",
    "Default routing hints:",
    "- If the user clearly wants structured web data collection, prefer browser_crawl.",
    "- If the user asks for report writing, use report.",
    "- If a skill-specific task is a better fit, use skill_task and set matchedSkillId from availableSkills.",
    routingNoteBlock,
    routingRuleBlock,
    params?.decisionPolicy
      ? `Decision policy skill: ${params.decisionPolicy.name}\n${params.decisionPolicy.instructions}`
      : "Decision policy skill: unavailable. Fall back to conservative routing and ask when required inputs are missing."
  ].join("\n");
}

export async function generateIntentAnalysis(
  input: {
    message: string;
    runtimeContext?: ChatRuntimeContext;
    packet?: unknown;
    context?: unknown;
    availableSkills?: Array<{
      id: string;
      name: string;
      description: string;
      triggers: string[];
      layer: string;
      riskLevel: string;
      requiresTools: string[];
    }>;
    availableAgentContracts?: Array<{
      agentType: string;
      targetId: string;
      requiredSlots: string[];
      outputKinds: string[];
      allowedTools: string[];
      handoffMode: string;
    }>;
    matchedSkill?: {
      id: string;
      name: string;
      description: string;
    };
    decisionPolicy?: {
      id: string;
      name: string;
      description: string;
      instructions: string;
    };
  },
  options: ChatLlmOptions = {}
) {
  try {
    const text = await requestText(
      buildIntentAnalysisSystemPrompt({
        decisionPolicy: input.decisionPolicy,
        routingNotes: input.runtimeContext?.routingProfile.notes,
        routingRules: input.runtimeContext?.routingProfile.rules
      }),
      input.runtimeContext ?? input,
      options
    );

    if (!text) {
      return null;
    }

    return JSON.parse(stripCodeFence(text)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function generatePublicLookupPlan(query: string, options: ChatLlmOptions = {}) {
  try {
    const text = await requestText(
      buildPublicLookupPlannerSystemPrompt(),
      { query },
      options
    );

    if (!text) {
      return null;
    }

    const parsed = JSON.parse(stripCodeFence(text)) as Partial<PublicLookupPlan> | null;
    if (!parsed || !Array.isArray(parsed.candidateUrls)) {
      return null;
    }

    const strategy =
      parsed.strategy === "candidate_urls" ||
      parsed.strategy === "search_first" ||
      parsed.strategy === "direct_url"
        ? parsed.strategy
        : "candidate_urls";

    return {
      strategy,
      candidateUrls: parsed.candidateUrls.filter((value): value is string => typeof value === "string").slice(0, 3)
    } satisfies PublicLookupPlan;
  } catch {
    return null;
  }
}

export async function generateChatReply(message: string, options: ChatLlmOptions = {}) {
  const soul = options.runtimeContext?.soul;
  const routingProfile = options.runtimeContext?.routingProfile;
  const soulPrompt = soul
    ? [
        `Soul ID: ${soul.id}`,
        `Role: ${soul.role}`,
        `Style: ${soul.style}`,
        `Principles:\n- ${soul.principles.join("\n- ")}`
      ].join("\n")
    : "";

  try {
    const text = await requestText(
      [
        "You are SkillHarbor Chat Copilot.",
        "Reply in concise Chinese.",
        "If the user is asking for execution, explain the next useful step briefly and clearly.",
        "Do not ask the user to repeat links or entities that already exist in conversationHistory/longTermMemories unless necessary.",
        options.runtimeContext?.conversationSummary
          ? `Conversation summary:\n${options.runtimeContext.conversationSummary}`
          : "",
        routingProfile
          ? `Routing profile:\n- ${routingProfile.notes.join("\n- ")}`
          : "",
        soulPrompt
      ]
        .filter(Boolean)
        .join("\n"),
      options.runtimeContext
        ? {
            message,
            runtimeContext: options.runtimeContext
          }
        : { message },
      options
    );

    return text ?? buildFallbackReply(message);
  } catch {
    return buildFallbackReply(message);
  }
}

export async function generateReportArtifact(topic: string, options: ChatLlmOptions = {}) {
  try {
    const text = await requestText(
      "Write a concise Markdown report in Chinese. Include: title, summary, current landscape, key signals, recommendations, next steps. Return markdown only.",
      { topic },
      options
    );

    const title = `${topic}分析报告`;
    const content =
      text && text.trim().startsWith("#")
        ? text
        : `# ${title}\n\n${text ?? buildFallbackReport(topic)}`;

    return {
      title,
      content
    };
  } catch {
    return {
      title: `${topic}分析报告`,
      content: buildFallbackReport(topic)
    };
  }
}

export async function generateSkillReply(
  message: string,
  skill: LoadedProjectSkill,
  options: ChatLlmOptions = {}
) {
  const soul = options.runtimeContext?.soul;
  const summaryBlock = options.runtimeContext?.conversationSummary
    ? `Session summary:\n${options.runtimeContext.conversationSummary}`
    : "";
  const systemPrompt = [
    "You are SkillHarbor Chat Copilot. Reply in concise Chinese.",
    "Preserve conversation continuity using runtimeContext conversationHistory when references are omitted.",
    summaryBlock,
    soul
      ? `Soul:\n- Role: ${soul.role}\n- Style: ${soul.style}\n- Principles:\n  - ${soul.principles.join("\n  - ")}`
      : "",
    "Use the following project skill instructions when they are relevant.",
    `Skill Name: ${skill.name}`,
    `Skill Layer: ${skill.layer}`,
    `Skill Description: ${skill.description}`,
    skill.instructions
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    const text = await requestText(
      systemPrompt,
      options.runtimeContext
        ? {
            message,
            runtimeContext: options.runtimeContext
          }
        : { message },
      options
    );
    if (text) {
      return text;
    }
  } catch {
    // Fall back to a concise local response.
  }

  return `已命中技能“${skill.name}”。当前先按技能说明给出文本级结果；如果后续把它绑定到浏览器、文件或脚本工具，就可以继续升级成可执行 skill。`;
}
