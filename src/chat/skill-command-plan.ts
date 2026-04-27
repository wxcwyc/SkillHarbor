import path from "node:path";
import type {
  SkillCommandArgumentToken,
  SkillCommandSlot,
  SkillCommandTemplate
} from "./types";

const SHELL_BLOCK_PATTERN = /```(?:bash|sh|shell|zsh)\s*\n([\s\S]*?)```/gim;
const UNSAFE_PATTERN = /[|;&<>`]|[$][(]/;

function toSlotName(raw: string): SkillCommandSlot | undefined {
  const normalized = raw.trim().toLowerCase();

  if (normalized === "message") {
    return "message";
  }
  if (normalized === "question") {
    return "question";
  }
  if (normalized === "query") {
    return "query";
  }
  if (normalized === "url") {
    return "url";
  }
  if (normalized === "notebook_url" || normalized === "notebook-url") {
    return "notebook_url";
  }
  if (normalized === "notebook_id" || normalized === "notebook-id") {
    return "notebook_id";
  }
  if (normalized === "file_path" || normalized === "file-path" || normalized === "path" || normalized === "file") {
    return "file_path";
  }
  if (normalized === "cwd") {
    return "cwd";
  }
  if (normalized === "previous_output" || normalized === "previous-output") {
    return "previous_output";
  }

  return undefined;
}

function inferSlotFromFlag(flag: string): SkillCommandSlot | undefined {
  const normalized = flag.trim().toLowerCase();

  if (normalized === "--question") {
    return "question";
  }
  if (normalized === "--query") {
    return "query";
  }
  if (normalized === "--url") {
    return "url";
  }
  if (normalized === "--notebook-url") {
    return "notebook_url";
  }
  if (normalized === "--notebook-id") {
    return "notebook_id";
  }
  if (normalized === "--file" || normalized === "--path" || normalized === "--file-path") {
    return "file_path";
  }

  return undefined;
}

function tokenizeShellLine(line: string) {
  const tokens: string[] = [];
  let cursor = 0;
  let current = "";
  let quote: "'" | '"' | null = null;

  while (cursor < line.length) {
    const char = line[cursor] ?? "";
    cursor += 1;

    if (quote) {
      if (char === quote) {
        quote = null;
      } else if (char === "\\" && quote === '"' && cursor < line.length) {
        const nextChar = line[cursor] ?? "";
        current += nextChar;
        cursor += 1;
      } else {
        current += char;
      }
      continue;
    }

    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }

    if (/\s/.test(char)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }

    current += char;
  }

  if (quote) {
    return [];
  }

  if (current) {
    tokens.push(current);
  }

  return tokens;
}

function parseSlotToken(token: string, previousFlag?: string): SkillCommandArgumentToken {
  const curlyMatch = token.match(/^{{\s*([a-zA-Z0-9_-]+)\s*}}$/);
  if (curlyMatch?.[1]) {
    const slot = toSlotName(curlyMatch[1]);
    if (slot) {
      return {
        kind: "slot",
        name: slot
      };
    }
  }

  const bracketMatch = token.match(/^\[([A-Z0-9_-]+)\]$/i);
  if (bracketMatch?.[1]) {
    const slot = toSlotName(bracketMatch[1]);
    if (slot) {
      return {
        kind: "slot",
        name: slot
      };
    }
  }

  if ((token === "..." || token === "…") && previousFlag) {
    const inferred = inferSlotFromFlag(previousFlag);
    if (inferred) {
      return {
        kind: "slot",
        name: inferred
      };
    }
  }

  if (/^<([a-zA-Z0-9_-]+)>$/.test(token)) {
    const match = token.match(/^<([a-zA-Z0-9_-]+)>$/);
    const slot = match?.[1] ? toSlotName(match[1]) : undefined;
    if (slot) {
      return {
        kind: "slot",
        name: slot
      };
    }
  }

  return {
    kind: "literal",
    value: token
  };
}

function normalizeCommandLine(rawLine: string) {
  return rawLine.trim().replace(/^\$\s+/, "");
}

function hasScriptReference(tokens: string[]) {
  return tokens.some((token) => /(^|\/)scripts\/.+\.(?:js|mjs|py|sh)$/i.test(token));
}

function parseCommandTemplate(rawLine: string): SkillCommandTemplate | undefined {
  const normalizedLine = normalizeCommandLine(rawLine);
  if (!normalizedLine || normalizedLine.startsWith("#")) {
    return undefined;
  }

  if (UNSAFE_PATTERN.test(normalizedLine)) {
    return undefined;
  }

  const tokens = tokenizeShellLine(normalizedLine);
  if (tokens.length === 0 || !hasScriptReference(tokens)) {
    return undefined;
  }

  const parsedTokens: SkillCommandArgumentToken[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    const previousFlag = index > 0 ? tokens[index - 1] : undefined;
    parsedTokens.push(parseSlotToken(token, previousFlag));
  }

  const [command, ...args] = parsedTokens;
  if (!command) {
    return undefined;
  }

  const slots = Array.from(
    new Set(
      parsedTokens
        .map((token) => (token.kind === "slot" ? token.name : undefined))
        .filter((slot): slot is SkillCommandSlot => Boolean(slot))
    )
  );

  return {
    raw: normalizedLine,
    command,
    args,
    slots
  };
}

export function extractSkillCommandTemplates(instructions: string): SkillCommandTemplate[] {
  const templates: SkillCommandTemplate[] = [];

  for (const block of instructions.matchAll(SHELL_BLOCK_PATTERN)) {
    const body = block[1] ?? "";

    for (const line of body.split("\n")) {
      const parsed = parseCommandTemplate(line);
      if (!parsed) {
        continue;
      }

      templates.push(parsed);
    }
  }

  const deduped = new Map<string, SkillCommandTemplate>();
  for (const template of templates) {
    const key = `${template.raw}|${template.slots.join(",")}`;
    if (!deduped.has(key)) {
      deduped.set(key, template);
    }
  }

  return Array.from(deduped.values());
}

function tokenizeMessageForRanking(message: string) {
  return message
    .toLowerCase()
    .split(/[\s,.;:!?，。；：！？/()（）]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2);
}

function stringifyToken(token: SkillCommandArgumentToken) {
  if (token.kind === "literal") {
    return token.value;
  }

  return `{{${token.name}}}`;
}

function commandTemplateText(template: SkillCommandTemplate) {
  return [stringifyToken(template.command), ...template.args.map(stringifyToken)].join(" ").toLowerCase();
}

function scoreTemplate(message: string, template: SkillCommandTemplate) {
  const messageTokens = tokenizeMessageForRanking(message);
  const text = commandTemplateText(template);
  let score = 0;

  for (const token of messageTokens) {
    if (text.includes(token)) {
      score += token.length;
    }
  }

  if (text.includes("--question") && /问|问题|question|ask|查询|查一下|check/i.test(message)) {
    score += 12;
  }
  if (text.includes(" add ") && /添加|新增|add/i.test(message)) {
    score += 8;
  }
  if (text.includes(" list ") && /列表|列出|list/i.test(message)) {
    score += 8;
  }
  if (text.includes(" search ") && /搜索|查找|search/i.test(message)) {
    score += 8;
  }
  if (text.includes(" status ") && /状态|status/i.test(message)) {
    score += 8;
  }

  if (template.slots.includes("question") || template.slots.includes("query") || template.slots.includes("message")) {
    score += 2;
  }

  return score;
}

export function chooseSkillCommandTemplates(params: {
  message: string;
  templates: SkillCommandTemplate[];
}): SkillCommandTemplate[] {
  if (params.templates.length === 0) {
    return [];
  }

  const ranked = [...params.templates]
    .map((template) => ({
      template,
      score: scoreTemplate(params.message, template)
    }))
    .sort((left, right) => right.score - left.score);

  const top = ranked[0]?.template;
  if (!top) {
    return [];
  }

  const chainRequested = /然后|接着|再|下一步|步骤|step|and then/i.test(params.message);
  if (!chainRequested) {
    return [top];
  }

  const second = ranked[1]?.template;
  if (!second) {
    return [top];
  }

  const topCommand = stringifyToken(top.command);
  const secondCommand = stringifyToken(second.command);
  if (topCommand !== secondCommand) {
    return [top];
  }

  return [top, second];
}

export function resolveCandidateFilePath(cwd: string, value: string) {
  if (!value) {
    return undefined;
  }

  const absolutePath = path.isAbsolute(value) ? value : path.resolve(cwd, value);
  const normalized = path.normalize(absolutePath);
  return normalized;
}
