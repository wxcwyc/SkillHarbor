import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { extractSkillCommandTemplates } from "./skill-command-plan";
import type {
  LoadedProjectSkill,
  ProjectSkill,
  ProjectSkillExecutionMode,
  ProjectSkillLayer,
  ProjectSkillRiskLevel
} from "./types";

type FrontmatterValue = string | string[];
const SUPPORTED_SCRIPT_EXTENSIONS = new Set([".js", ".mjs", ".py", ".sh"]);

function stripQuotes(value: string) {
  return value.replace(/^["']|["']$/g, "");
}

function parseFrontmatter(source: string) {
  if (!source.startsWith("---\n")) {
    return {
      metadata: {} as Record<string, FrontmatterValue>,
      instructions: source.trim()
    };
  }

  const endIndex = source.indexOf("\n---", 4);
  if (endIndex === -1) {
    return {
      metadata: {} as Record<string, FrontmatterValue>,
      instructions: source.trim()
    };
  }

  const rawFrontmatter = source.slice(4, endIndex).trim();
  const instructions = source.slice(endIndex + 4).trim();
  const metadata: Record<string, FrontmatterValue> = {};
  const lines = rawFrontmatter.split("\n");

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]?.trimEnd() ?? "";
    if (!line.trim()) {
      continue;
    }

    const match = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line);
    if (!match) {
      continue;
    }

    const [, key, rawValue] = match;
    if (rawValue.trim()) {
      metadata[key] = stripQuotes(rawValue.trim());
      continue;
    }

    const values: string[] = [];
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const nestedLine = lines[cursor] ?? "";
      const nestedMatch = /^\s*-\s*(.+)$/.exec(nestedLine);
      if (!nestedMatch) {
        break;
      }

      values.push(stripQuotes(nestedMatch[1].trim()));
      index = cursor;
    }

    metadata[key] = values;
  }

  return {
    metadata,
    instructions
  };
}

async function findSkillFiles(rootDir: string): Promise<string[]> {
  const entries = await readdir(rootDir, {
    withFileTypes: true
  });
  const results: string[] = [];

  for (const entry of entries) {
    const absolutePath = path.join(rootDir, entry.name);

    if (entry.isDirectory()) {
      results.push(...(await findSkillFiles(absolutePath)));
      continue;
    }

    if (entry.isFile() && entry.name === "SKILL.md") {
      results.push(absolutePath);
    }
  }

  return results;
}

async function listSkillResources(directory: string, skillPath: string): Promise<string[]> {
  const entries = await readdir(directory, {
    withFileTypes: true
  });
  const resources: string[] = [];

  for (const entry of entries) {
    if (entry.name === ".git" || entry.name === "node_modules") {
      continue;
    }

    const absolutePath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      resources.push(...(await listSkillResources(absolutePath, skillPath)));
      continue;
    }

    if (entry.isFile() && absolutePath !== skillPath) {
      resources.push(absolutePath);
    }
  }

  return resources;
}

function asStringArray(value: FrontmatterValue | undefined) {
  if (!value) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
}

function asString(value: FrontmatterValue | undefined) {
  if (!value) {
    return undefined;
  }

  return Array.isArray(value) ? value[0] : value;
}

function resolveSkillEntryPath(directory: string, entry: string | undefined) {
  if (!entry) {
    return undefined;
  }

  const normalizedEntry = path.normalize(entry.trim());
  if (!normalizedEntry || path.isAbsolute(normalizedEntry)) {
    return undefined;
  }

  const absolutePath = path.resolve(directory, normalizedEntry);
  const relativePath = path.relative(directory, absolutePath);

  if (!relativePath || relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    return undefined;
  }

  return absolutePath;
}

function toSkillRelativePath(directory: string, absolutePath: string) {
  return path.relative(directory, absolutePath).split(path.sep).join("/");
}

function isSupportedScriptPath(entryPath: string) {
  return SUPPORTED_SCRIPT_EXTENSIONS.has(path.extname(entryPath).toLowerCase());
}

async function pathExists(absolutePath: string) {
  try {
    await access(absolutePath);
    return true;
  } catch {
    return false;
  }
}

function collectScriptPathMentions(instructions: string) {
  const counts = new Map<string, number>();
  const pattern = /(?:^|[\s(`'"])(scripts\/[^\s)`'"`]+?\.(?:js|mjs|py|sh))/gim;

  for (const match of instructions.matchAll(pattern)) {
    const rawPath = match[1]?.trim();
    if (!rawPath) {
      continue;
    }

    const normalized = rawPath.replace(/\\/g, "/");
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }

  return counts;
}

async function inferScriptEntryPathFromInstructions(directory: string, instructions: string) {
  const markerPattern =
    /(?:^|\n)\s*(?:entry|entrypoint|entry-point|入口|入口脚本|执行入口)\s*[:：]\s*`?(scripts\/[^\s`]+?\.(?:js|mjs|py|sh))`?/gim;
  const markedCandidates = Array.from(instructions.matchAll(markerPattern))
    .map((match) => match[1]?.trim().replace(/\\/g, "/"))
    .filter((value): value is string => Boolean(value));

  for (const candidate of markedCandidates) {
    const absolutePath = resolveSkillEntryPath(directory, candidate);
    if (!absolutePath) {
      continue;
    }

    if (await pathExists(absolutePath)) {
      return absolutePath;
    }
  }

  for (const candidate of ["scripts/run.js", "scripts/run.mjs", "scripts/run.py", "scripts/run.sh"]) {
    const absolutePath = resolveSkillEntryPath(directory, candidate);
    if (!absolutePath) {
      continue;
    }

    if (await pathExists(absolutePath)) {
      return absolutePath;
    }
  }

  const mentions = collectScriptPathMentions(instructions);
  const resolvedMentions: Array<{
    relativePath: string;
    absolutePath: string;
    count: number;
  }> = [];

  for (const [relativePath, count] of mentions.entries()) {
    const absolutePath = resolveSkillEntryPath(directory, relativePath);
    if (!absolutePath) {
      continue;
    }

    if (!(await pathExists(absolutePath))) {
      continue;
    }

    resolvedMentions.push({
      relativePath,
      absolutePath,
      count
    });
  }

  if (resolvedMentions.length === 0) {
    return undefined;
  }

  if (resolvedMentions.length === 1) {
    return resolvedMentions[0]?.absolutePath;
  }

  const sorted = [...resolvedMentions].sort((left, right) => {
    if (right.count !== left.count) {
      return right.count - left.count;
    }

    return left.relativePath.localeCompare(right.relativePath);
  });

  const topCandidate = sorted[0];
  const secondCandidate = sorted[1];

  if (!topCandidate || !secondCandidate) {
    return topCandidate?.absolutePath;
  }

  return topCandidate.count > secondCandidate.count ? topCandidate.absolutePath : undefined;
}

function resolveExecutionMode(entryPath: string | undefined, entryFromFrontmatter: boolean): ProjectSkillExecutionMode {
  if (!entryPath) {
    return "prompt";
  }

  if (entryFromFrontmatter) {
    return "handler";
  }

  return isSupportedScriptPath(entryPath) ? "script" : "prompt";
}

function asLayer(value: FrontmatterValue | undefined, skillPath: string): ProjectSkillLayer {
  const scalar = Array.isArray(value) ? value[0] : value;
  if (scalar === "system" || scalar === "business") {
    return scalar;
  }

  if (skillPath.includes(`${path.sep}system${path.sep}`)) {
    return "system";
  }

  return "business";
}

function asRiskLevel(value: FrontmatterValue | undefined): ProjectSkillRiskLevel {
  const scalar = Array.isArray(value) ? value[0] : value;
  return scalar === "high" ? "high" : "low";
}

function inferTriggers(name: string, value: FrontmatterValue | undefined) {
  const explicit = asStringArray(value);
  if (explicit.length > 0) {
    return explicit;
  }

  const normalizedName = name.trim();
  const parts = normalizedName
    .split(/[-_\s/]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 3);

  return Array.from(new Set([normalizedName, ...parts]));
}

export async function loadProjectSkills(options: { rootDir?: string } = {}): Promise<ProjectSkill[]> {
  const rootDir = options.rootDir ?? path.join(process.cwd(), "skills");
  const skillPaths = await findSkillFiles(rootDir);
  const loadedSkills = await Promise.all(
    skillPaths.map(async (skillPath) => {
      const source = await readFile(skillPath, "utf8");
      const { metadata, instructions } = parseFrontmatter(source);
      const directory = path.dirname(skillPath);
      const name = asString(metadata.name) ?? path.basename(directory);
      const declaredEntry = asString(metadata.entry);
      const declaredEntryPath = resolveSkillEntryPath(directory, declaredEntry);
      const inferredEntryPath =
        declaredEntry === undefined
          ? await inferScriptEntryPathFromInstructions(directory, instructions)
          : undefined;
      const resolvedEntryPath = declaredEntryPath ?? inferredEntryPath;
      const entry = declaredEntry ?? (inferredEntryPath ? toSkillRelativePath(directory, inferredEntryPath) : undefined);
      const commandTemplates = extractSkillCommandTemplates(instructions);

      return {
        id: path.basename(directory),
        name,
        description: asString(metadata.description) ?? "",
        layer: asLayer(metadata.layer, skillPath),
        triggers: inferTriggers(name, metadata.triggers),
        requiresTools: asStringArray(metadata.requiresTools),
        riskLevel: asRiskLevel(metadata.riskLevel),
        path: skillPath,
        directory,
        resources: await listSkillResources(directory, skillPath),
        metadata,
        entry,
        entryPath: resolvedEntryPath,
        executionMode: resolveExecutionMode(resolvedEntryPath, Boolean(declaredEntryPath)),
        commandTemplates
      } satisfies ProjectSkill;
    })
  );

  const deduped = new Map<string, ProjectSkill>();

  for (const skill of loadedSkills) {
    const existing = deduped.get(skill.id);
    if (!existing) {
      deduped.set(skill.id, skill);
      continue;
    }

    const existingDepth = existing.path.split(path.sep).length;
    const incomingDepth = skill.path.split(path.sep).length;

    if (incomingDepth < existingDepth) {
      deduped.set(skill.id, skill);
    }
  }

  return Array.from(deduped.values());
}

export async function loadSkillInstructions(skill: ProjectSkill): Promise<LoadedProjectSkill> {
  const source = await readFile(skill.path, "utf8");
  const { instructions } = parseFrontmatter(source);

  return {
    ...skill,
    instructions
  };
}
