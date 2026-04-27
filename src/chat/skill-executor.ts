import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  chooseSkillCommandTemplates,
  resolveCandidateFilePath
} from "./skill-command-plan";
import type { ChatArtifact, ChatTurnContext, ChatTurnResult, LoadedProjectSkill } from "./types";

export type ProjectSkillExecutionHelpers = {
  reply: (
    message: string,
    runtimeContext?: unknown,
    options?: { onDelta?: (delta: string) => void }
  ) => Promise<string>;
  writeReport: (topic: string, options?: { onDelta?: (delta: string) => void }) => Promise<{
    title: string;
    content: string;
  }>;
  collectHotVideos: () => Promise<{
    title: string;
    items: Extract<ChatArtifact, { kind: "list" }>["items"];
  }>;
};

export type ProjectSkillExecutionInput = {
  message: string;
  context?: ChatTurnContext;
  skill: Pick<LoadedProjectSkill, "id" | "name" | "layer">;
  helpers: ProjectSkillExecutionHelpers;
};

type ProjectSkillHandlerModule = {
  run?: (input: ProjectSkillExecutionInput) => Promise<Partial<ChatTurnResult>>;
};

type ScriptRuntime = {
  command: string;
  args: string[];
};

type ScriptProcessResult = {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  timedOut: boolean;
  spawnError?: string;
};

type ScriptProtocolOutput = {
  reply?: unknown;
  artifact?: unknown;
  nextContext?: unknown;
};

type ResolvedCommandStep = {
  command: string;
  args: string[];
  candidateOutputPaths: string[];
};

function toSkillMeta(skill: LoadedProjectSkill) {
  return {
    id: skill.id,
    name: skill.name,
    layer: skill.layer
  } as const;
}

function buildSkillErrorResult(skill: LoadedProjectSkill, reply: string): ChatTurnResult {
  return {
    mode: "action",
    action: "skill",
    riskLevel: skill.riskLevel,
    requiresConfirmation: false,
    plan: [],
    reply,
    skill: toSkillMeta(skill)
  };
}

function normalizeSkillResult(skill: LoadedProjectSkill, result: Partial<ChatTurnResult>): ChatTurnResult {
  if (!result.reply || typeof result.reply !== "string") {
    return buildSkillErrorResult(skill, "这个 skill 的执行结果格式无效，缺少 reply。");
  }

  return {
    mode: result.mode ?? "action",
    action: result.action ?? "skill",
    riskLevel: result.riskLevel ?? skill.riskLevel,
    requiresConfirmation: result.requiresConfirmation ?? false,
    plan: result.plan ?? [],
    reply: result.reply,
    runId: result.runId,
    runtime: result.runtime,
    recommendation: result.recommendation,
    artifact: result.artifact,
    nextContext: result.nextContext,
    skill: toSkillMeta(skill),
    debug: result.debug
  };
}

function resolveScriptRuntime(entryPath: string): ScriptRuntime | undefined {
  const extension = entryPath.toLowerCase();

  if (extension.endsWith(".js") || extension.endsWith(".mjs")) {
    return {
      command: "node",
      args: [entryPath]
    };
  }

  if (extension.endsWith(".py")) {
    return {
      command: "python3",
      args: [entryPath]
    };
  }

  if (extension.endsWith(".sh")) {
    return {
      command: "bash",
      args: [entryPath]
    };
  }

  return undefined;
}

async function buildSkillImportUrl(entryPath: string) {
  const url = pathToFileURL(entryPath);

  if (process.env.NODE_ENV === "production") {
    return url.href;
  }

  const source = await readFile(entryPath);
  const hash = createHash("sha256").update(source).digest("hex");
  url.searchParams.set("v", hash);
  return url.href;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new Error("timeout"));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

async function runScriptProcess(params: {
  command: string;
  args: string[];
  cwd: string;
  stdinPayload?: string;
  timeoutMs: number;
}): Promise<ScriptProcessResult> {
  return new Promise((resolve) => {
    const child = spawn(params.command, params.args, {
      cwd: params.cwd,
      stdio: ["pipe", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const finish = (result: ScriptProcessResult) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeoutHandle);
      resolve(result);
    };

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, params.timeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });

    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.once("error", (error) => {
      finish({
        stdout,
        stderr,
        exitCode: null,
        signal: null,
        timedOut,
        spawnError: error.message
      });
    });

    child.once("close", (exitCode, signal) => {
      finish({
        stdout,
        stderr,
        exitCode,
        signal,
        timedOut
      });
    });

    child.stdin.end(params.stdinPayload ?? "");
  });
}

function extractUrlFromMessage(message: string) {
  const match = message.match(/https?:\/\/[^\s)]+/i);
  return match?.[0];
}

function extractPathFromMessage(message: string) {
  const absoluteMatch = message.match(/(?:\/[\w.-]+)+\.[\w.-]+/);
  if (absoluteMatch?.[0]) {
    return absoluteMatch[0];
  }

  const relativeMatch = message.match(/(?:\.[/\\])?[\w./-]+\.[\w.-]+/);
  return relativeMatch?.[0];
}

function resolveSlotValue(params: {
  slot: string;
  message: string;
  context?: ChatTurnContext;
  previousOutput?: string;
}) {
  switch (params.slot) {
    case "message":
    case "question":
    case "query":
      return params.message;
    case "url":
    case "notebook_url":
      return (
        extractUrlFromMessage(params.message) ??
        params.context?.openedPage?.url ??
        params.context?.recentReference?.lastGithubRepoUrl ??
        params.context?.recentReference?.lastUrl
      );
    case "notebook_id": {
      const notebookIdMatch = params.message.match(/notebook\/([A-Za-z0-9_-]+)/i);
      return notebookIdMatch?.[1];
    }
    case "file_path":
      return extractPathFromMessage(params.message);
    case "cwd":
      return process.cwd();
    case "previous_output":
      return params.previousOutput;
    default:
      return undefined;
  }
}

function resolveCommandSteps(params: {
  message: string;
  context?: ChatTurnContext;
  skill: LoadedProjectSkill;
  templates: NonNullable<LoadedProjectSkill["commandTemplates"]>;
  previousOutput?: string;
}): {
  steps: ResolvedCommandStep[];
  missingSlots: string[];
} {
  const steps: ResolvedCommandStep[] = [];
  const missingSlots = new Set<string>();
  let previousOutput = params.previousOutput;

  for (const template of params.templates.slice(0, 3)) {
    const resolvedTokens: string[] = [];
    const candidateOutputPaths: string[] = [];
    const orderedTokens = [template.command, ...template.args];

    for (let index = 0; index < orderedTokens.length; index += 1) {
      const token = orderedTokens[index];
      if (!token) {
        continue;
      }

      if (token.kind === "literal") {
        resolvedTokens.push(token.value);
        const possiblePath = resolveCandidateFilePath(params.skill.directory, token.value);
        if (possiblePath && /\.(md|txt|json)$/i.test(possiblePath)) {
          candidateOutputPaths.push(possiblePath);
        }
        continue;
      }

      const value = resolveSlotValue({
        slot: token.name,
        message: params.message,
        context: params.context,
        previousOutput
      });

      if (value === undefined || value === null || value === "") {
        missingSlots.add(token.name);
        continue;
      }

      resolvedTokens.push(String(value));
    }

    if (resolvedTokens.length === 0) {
      continue;
    }

    const [command, ...args] = resolvedTokens;
    if (!command) {
      continue;
    }

    steps.push({
      command,
      args,
      candidateOutputPaths
    });

    previousOutput = undefined;
  }

  return {
    steps,
    missingSlots: Array.from(missingSlots)
  };
}

function formatCommandForDisplay(step: ResolvedCommandStep) {
  return [step.command, ...step.args].join(" ");
}

function askForMissingSlotReply(missingSlots: string[]) {
  const labels = missingSlots.map((slot) => {
    switch (slot) {
      case "url":
      case "notebook_url":
        return "URL";
      case "file_path":
        return "文件路径";
      case "question":
      case "query":
      case "message":
        return "问题内容";
      case "notebook_id":
        return "notebook ID";
      default:
        return slot;
    }
  });

  return `执行这个 skill 还缺参数：${labels.join("、")}。请补充后我继续执行。`;
}

async function loadArtifactFromCandidatePaths(paths: string[]): Promise<ChatArtifact | undefined> {
  for (const candidatePath of paths) {
    try {
      const content = await readFile(candidatePath, "utf8");
      const ext = path.extname(candidatePath).toLowerCase();

      if (ext === ".json") {
        return {
          kind: "report",
          title: path.basename(candidatePath),
          format: "json",
          content
        };
      }

      return {
        kind: "report",
        title: path.basename(candidatePath),
        format: "markdown",
        content
      };
    } catch {
      continue;
    }
  }

  return undefined;
}

async function executeSkillByCommandTemplates(input: {
  message: string;
  context?: ChatTurnContext;
  skill: LoadedProjectSkill;
  timeoutMs: number;
}): Promise<ChatTurnResult | undefined> {
  const availableTemplates = input.skill.commandTemplates ?? [];
  if (availableTemplates.length === 0) {
    return undefined;
  }

  const pendingPlan =
    input.context?.pendingAction?.kind === "skill_execution_plan" &&
    input.context.pendingAction.skillId === input.skill.id
      ? input.context.pendingAction
      : undefined;

  const selectedTemplates = pendingPlan
    ? pendingPlan.templateRaws
        .map((raw) => availableTemplates.find((template) => template.raw === raw))
        .filter((template): template is NonNullable<LoadedProjectSkill["commandTemplates"]>[number] =>
          Boolean(template)
        )
    : chooseSkillCommandTemplates({
        message: input.message,
        templates: availableTemplates
      });

  if (selectedTemplates.length === 0) {
    return undefined;
  }

  const { steps, missingSlots } = resolveCommandSteps({
    message: pendingPlan?.originalMessage ?? input.message,
    context: input.context,
    skill: input.skill,
    templates: selectedTemplates
  });

  if (steps.length === 0) {
    return undefined;
  }

  if (missingSlots.length > 0) {
    return buildSkillErrorResult(input.skill, askForMissingSlotReply(missingSlots));
  }

  if (!pendingPlan && steps.length > 1) {
    return {
      mode: "action",
      action: "skill",
      riskLevel: input.skill.riskLevel,
      requiresConfirmation: true,
      plan: [
        "识别到多步 skill 执行链路",
        "先展示执行计划并等待确认",
        "确认后逐步执行每个 checkpoint"
      ],
      reply: [
        `这个 skill 预计分 ${steps.length} 步执行：`,
        ...steps.map((step, index) => `${index + 1}. ${formatCommandForDisplay(step)}`),
        "回复“确认”后我先执行第 1 步。"
      ].join("\n"),
      skill: toSkillMeta(input.skill),
      nextContext: {
        ...(input.context ?? {}),
        pendingAction: {
          kind: "skill_execution_plan",
          skillId: input.skill.id,
          originalMessage: input.message,
          templateRaws: selectedTemplates.map((template) => template.raw),
          nextStep: 0,
          totalSteps: steps.length
        }
      }
    };
  }

  let finalStdout = "";
  const candidateOutputPaths: string[] = [];
  const startStepIndex = pendingPlan ? pendingPlan.nextStep : 0;
  const endStepIndex = pendingPlan ? pendingPlan.nextStep + 1 : steps.length;

  if (startStepIndex < 0 || startStepIndex >= steps.length) {
    return buildSkillErrorResult(input.skill, "这个 skill 的执行计划上下文已失效，请重新发起请求。");
  }

  for (let index = startStepIndex; index < endStepIndex; index += 1) {
    const step = steps[index];
    if (!step) {
      continue;
    }
    const scriptResult = await runScriptProcess({
      command: step.command,
      args: step.args,
      cwd: input.skill.directory,
      timeoutMs: input.timeoutMs
    });

    if (scriptResult.timedOut) {
      return buildSkillErrorResult(input.skill, "这个 skill 执行超时，请稍后重试。");
    }

    if (scriptResult.spawnError) {
      return buildSkillErrorResult(input.skill, `这个 skill 执行失败：${scriptResult.spawnError}`);
    }

    if (scriptResult.exitCode !== 0) {
      const detail = scriptResult.stderr.trim();
      const suffix = detail ? `（stderr: ${detail}）` : "";
      return buildSkillErrorResult(input.skill, `这个 skill 脚本执行失败，退出码 ${scriptResult.exitCode}${suffix}`);
    }

    if (scriptResult.stderr.trim()) {
      return buildSkillErrorResult(input.skill, `这个 skill 脚本输出了 stderr：${scriptResult.stderr.trim()}`);
    }

    finalStdout = scriptResult.stdout.trim();
    candidateOutputPaths.push(...step.candidateOutputPaths);
  }

  if (pendingPlan && startStepIndex + 1 < steps.length) {
    const completedStep = steps[startStepIndex];
    return {
      mode: "action",
      action: "skill",
      riskLevel: input.skill.riskLevel,
      requiresConfirmation: true,
      plan: [
        "执行当前 checkpoint",
        "记录阶段结果",
        "等待确认后继续下一步"
      ],
      reply: [
        `已完成第 ${startStepIndex + 1}/${steps.length} 步：${completedStep ? formatCommandForDisplay(completedStep) : ""}`,
        finalStdout ? `输出摘要：${finalStdout.slice(0, 200)}` : "当前步骤没有文本输出。",
        `回复“确认”后继续第 ${startStepIndex + 2} 步。`
      ].join("\n"),
      skill: toSkillMeta(input.skill),
      nextContext: {
        ...(input.context ?? {}),
        pendingAction: {
          kind: "skill_execution_plan",
          skillId: input.skill.id,
          originalMessage: pendingPlan.originalMessage,
          templateRaws: pendingPlan.templateRaws,
          nextStep: startStepIndex + 1,
          totalSteps: steps.length,
          lastCompletedStep: startStepIndex + 1,
          lastCompletedCommand: completedStep ? formatCommandForDisplay(completedStep) : undefined,
          lastOutputSummary: finalStdout ? finalStdout.slice(0, 200) : "（无文本输出）"
        }
      }
    };
  }

  if (!finalStdout) {
    const artifact = await loadArtifactFromCandidatePaths(candidateOutputPaths);
    if (artifact) {
      return normalizeSkillResult(input.skill, {
        reply: `已完成 skill 执行，并生成文件产物：${artifact.title}。`,
        artifact
      });
    }
    return buildSkillErrorResult(input.skill, "这个 skill 脚本没有输出结果。");
  }

  try {
    const parsed = JSON.parse(finalStdout) as ScriptProtocolOutput;
    if (typeof parsed.reply === "string" && parsed.reply.trim()) {
      return normalizeSkillResult(input.skill, {
        reply: parsed.reply,
        artifact: parsed.artifact as ChatArtifact | undefined,
        nextContext: parsed.nextContext as ChatTurnContext | null | undefined
      });
    }
  } catch {
    // Plain text output falls through as reply.
  }

  return normalizeSkillResult(input.skill, {
    reply: finalStdout
  });
}

async function executeScriptSkill(input: {
  message: string;
  context?: ChatTurnContext;
  skill: LoadedProjectSkill;
  timeoutMs: number;
}): Promise<ChatTurnResult> {
  if (!input.skill.entryPath) {
    return buildSkillErrorResult(input.skill, "这个 skill 配置不完整，缺少可执行入口。");
  }

  const runtime = resolveScriptRuntime(input.skill.entryPath);
  const templateResult = await executeSkillByCommandTemplates({
    message: input.message,
    context: input.context,
    skill: input.skill,
    timeoutMs: input.timeoutMs
  });

  if (templateResult) {
    return templateResult;
  }

  if (!runtime) {
    return buildSkillErrorResult(input.skill, "这个 skill 脚本入口类型不受支持。");
  }

  const stdinPayload = JSON.stringify({
    message: input.message,
    context: input.context ?? {},
    skill: {
      id: input.skill.id,
      name: input.skill.name
    },
    workspace: {
      cwd: process.cwd()
    }
  });

  const scriptResult = await runScriptProcess({
    command: runtime.command,
    args: runtime.args,
    cwd: input.skill.directory,
    stdinPayload,
    timeoutMs: input.timeoutMs
  });

  if (scriptResult.timedOut) {
    return buildSkillErrorResult(input.skill, "这个 skill 执行超时，请稍后重试。");
  }

  if (scriptResult.spawnError) {
    return buildSkillErrorResult(input.skill, `这个 skill 执行失败：${scriptResult.spawnError}`);
  }

  if (scriptResult.exitCode !== 0) {
    const detail = scriptResult.stderr.trim();
    const suffix = detail ? `（stderr: ${detail}）` : "";
    return buildSkillErrorResult(input.skill, `这个 skill 脚本执行失败，退出码 ${scriptResult.exitCode}${suffix}`);
  }

  if (scriptResult.stderr.trim()) {
    return buildSkillErrorResult(input.skill, `这个 skill 脚本输出了 stderr：${scriptResult.stderr.trim()}`);
  }

  const output = scriptResult.stdout.trim();
  if (!output) {
    return buildSkillErrorResult(input.skill, "这个 skill 脚本没有输出结果。");
  }

  let parsed: ScriptProtocolOutput;

  try {
    parsed = JSON.parse(output) as ScriptProtocolOutput;
  } catch {
    return buildSkillErrorResult(input.skill, "这个 skill 脚本输出不是合法 JSON。");
  }

  if (typeof parsed.reply !== "string" || !parsed.reply.trim()) {
    return buildSkillErrorResult(input.skill, "这个 skill 的执行结果格式无效，缺少 reply。");
  }

  return normalizeSkillResult(input.skill, {
    reply: parsed.reply,
    artifact: parsed.artifact as ChatArtifact | undefined,
    nextContext: parsed.nextContext as ChatTurnContext | null | undefined
  });
}

export async function executeProjectSkill(input: {
  message: string;
  context?: ChatTurnContext;
  skill: LoadedProjectSkill;
  helpers: ProjectSkillExecutionHelpers;
  timeoutMs?: number;
}): Promise<ChatTurnResult> {
  if (input.skill.executionMode === "prompt" || !input.skill.entryPath) {
    return buildSkillErrorResult(input.skill, "这个 skill 配置不完整，缺少可执行入口。");
  }

  const timeoutMs = input.timeoutMs ?? 10_000;

  if (input.skill.executionMode === "script") {
    return executeScriptSkill({
      message: input.message,
      context: input.context,
      skill: input.skill,
      timeoutMs
    });
  }

  try {
    const module = (await import(await buildSkillImportUrl(input.skill.entryPath))) as ProjectSkillHandlerModule;

    if (typeof module.run !== "function") {
      return buildSkillErrorResult(input.skill, "这个 skill 配置不完整，缺少可执行的 run() 导出。");
    }

    const result = await withTimeout(
      module.run({
        message: input.message,
        context: input.context,
        skill: toSkillMeta(input.skill),
        helpers: input.helpers
      }),
      timeoutMs
    );

    return normalizeSkillResult(input.skill, result);
  } catch (error) {
    if (error instanceof Error && error.message === "timeout") {
      return buildSkillErrorResult(input.skill, "这个 skill 执行超时，请稍后重试。");
    }

    return buildSkillErrorResult(
      input.skill,
      `这个 skill 执行失败：${error instanceof Error ? error.message : "未知错误"}`
    );
  }
}
