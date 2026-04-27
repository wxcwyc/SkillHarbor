import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

type AssistantMemoryProfileRaw = {
  id: string;
  explicitRememberPattern: string;
  clearMemoryPattern: string;
  forgetPattern: string;
  forgetAllPattern: string;
  namePattern: string;
  preferredNamePattern: string;
  recallDefaultLimit: number;
  recallScanMultiplier: number;
  recallMinScan: number;
  forgetScanLimit: number;
  explicitAllowedSkillIds: string[];
  explicitAllowedAgentTypes: string[];
  profileAllowedSkillIds: string[];
  profileAllowedAgentTypes: string[];
};

export type AssistantMemoryProfile = {
  id: string;
  explicitRememberPattern: RegExp;
  clearMemoryPattern: RegExp;
  forgetPattern: RegExp;
  forgetAllPattern: RegExp;
  namePattern: RegExp;
  preferredNamePattern: RegExp;
  recallDefaultLimit: number;
  recallScanMultiplier: number;
  recallMinScan: number;
  forgetScanLimit: number;
  explicitAllowedSkillIds: string[];
  explicitAllowedAgentTypes: string[];
  profileAllowedSkillIds: string[];
  profileAllowedAgentTypes: string[];
};

const DEFAULT_MEMORY_PROFILE_RAW: AssistantMemoryProfileRaw = {
  id: "skillharbor-memory",
  explicitRememberPattern: "^(?:请)?记住[:：]?\\s*(.+)$",
  clearMemoryPattern: "^(?:请)?(?:清空|重置|删除)(?:我的)?(?:全部|所有)?记忆(?:库)?[。!！]?$",
  forgetPattern: "^(?:请)?(?:忘记|删除记忆|删除)\\s*[:：]?\\s*(.+)$",
  forgetAllPattern: "^(?:全部|所有|all)$",
  namePattern: "(?:我叫|我的名字是)\\s*([\\u4e00-\\u9fa5A-Za-z0-9_-]{2,40})",
  preferredNamePattern: "(?:叫我|称呼我)\\s*([\\u4e00-\\u9fa5A-Za-z0-9_-]{2,40})",
  recallDefaultLimit: 8,
  recallScanMultiplier: 4,
  recallMinScan: 40,
  forgetScanLimit: 200,
  explicitAllowedSkillIds: [],
  explicitAllowedAgentTypes: [],
  profileAllowedSkillIds: [],
  profileAllowedAgentTypes: []
};

function resolveMemoryConfigPath() {
  if (process.env.SKILLHARBOR_MEMORY_PATH?.trim()) {
    return process.env.SKILLHARBOR_MEMORY_PATH.trim();
  }

  return path.join(process.cwd(), "config", "assistant-memory.json");
}

function compilePattern(value: string | undefined, fallback: RegExp) {
  if (!value?.trim()) {
    return fallback;
  }

  try {
    return new RegExp(value, "i");
  } catch {
    return fallback;
  }
}

function normalizePositiveInteger(value: unknown, fallback: number, minimum = 1, maximum = 2000) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(minimum, Math.min(maximum, Math.floor(value)));
}

function normalizeRawProfile(raw: Partial<AssistantMemoryProfileRaw> | undefined): AssistantMemoryProfileRaw {
  if (!raw) {
    return DEFAULT_MEMORY_PROFILE_RAW;
  }

  return {
    id: typeof raw.id === "string" ? raw.id : DEFAULT_MEMORY_PROFILE_RAW.id,
    explicitRememberPattern:
      typeof raw.explicitRememberPattern === "string"
        ? raw.explicitRememberPattern
        : DEFAULT_MEMORY_PROFILE_RAW.explicitRememberPattern,
    clearMemoryPattern:
      typeof raw.clearMemoryPattern === "string"
        ? raw.clearMemoryPattern
        : DEFAULT_MEMORY_PROFILE_RAW.clearMemoryPattern,
    forgetPattern:
      typeof raw.forgetPattern === "string"
        ? raw.forgetPattern
        : DEFAULT_MEMORY_PROFILE_RAW.forgetPattern,
    forgetAllPattern:
      typeof raw.forgetAllPattern === "string"
        ? raw.forgetAllPattern
        : DEFAULT_MEMORY_PROFILE_RAW.forgetAllPattern,
    namePattern:
      typeof raw.namePattern === "string"
        ? raw.namePattern
        : DEFAULT_MEMORY_PROFILE_RAW.namePattern,
    preferredNamePattern:
      typeof raw.preferredNamePattern === "string"
        ? raw.preferredNamePattern
        : DEFAULT_MEMORY_PROFILE_RAW.preferredNamePattern,
    recallDefaultLimit: normalizePositiveInteger(
      raw.recallDefaultLimit,
      DEFAULT_MEMORY_PROFILE_RAW.recallDefaultLimit,
      1,
      100
    ),
    recallScanMultiplier: normalizePositiveInteger(
      raw.recallScanMultiplier,
      DEFAULT_MEMORY_PROFILE_RAW.recallScanMultiplier,
      1,
      20
    ),
    recallMinScan: normalizePositiveInteger(
      raw.recallMinScan,
      DEFAULT_MEMORY_PROFILE_RAW.recallMinScan,
      1,
      500
    ),
    forgetScanLimit: normalizePositiveInteger(
      raw.forgetScanLimit,
      DEFAULT_MEMORY_PROFILE_RAW.forgetScanLimit,
      1,
      2000
    ),
    explicitAllowedSkillIds: Array.isArray(raw.explicitAllowedSkillIds)
      ? raw.explicitAllowedSkillIds.filter((value): value is string => typeof value === "string")
      : DEFAULT_MEMORY_PROFILE_RAW.explicitAllowedSkillIds,
    explicitAllowedAgentTypes: Array.isArray(raw.explicitAllowedAgentTypes)
      ? raw.explicitAllowedAgentTypes.filter((value): value is string => typeof value === "string")
      : DEFAULT_MEMORY_PROFILE_RAW.explicitAllowedAgentTypes,
    profileAllowedSkillIds: Array.isArray(raw.profileAllowedSkillIds)
      ? raw.profileAllowedSkillIds.filter((value): value is string => typeof value === "string")
      : DEFAULT_MEMORY_PROFILE_RAW.profileAllowedSkillIds,
    profileAllowedAgentTypes: Array.isArray(raw.profileAllowedAgentTypes)
      ? raw.profileAllowedAgentTypes.filter((value): value is string => typeof value === "string")
      : DEFAULT_MEMORY_PROFILE_RAW.profileAllowedAgentTypes
  };
}

function compileProfile(raw: AssistantMemoryProfileRaw): AssistantMemoryProfile {
  return {
    id: raw.id,
    explicitRememberPattern: compilePattern(raw.explicitRememberPattern, /^(?:请)?记住[:：]?\s*(.+)$/i),
    clearMemoryPattern: compilePattern(
      raw.clearMemoryPattern,
      /^(?:请)?(?:清空|重置|删除)(?:我的)?(?:全部|所有)?记忆(?:库)?[。!！]?$/i
    ),
    forgetPattern: compilePattern(raw.forgetPattern, /^(?:请)?(?:忘记|删除记忆|删除)\s*[:：]?\s*(.+)$/i),
    forgetAllPattern: compilePattern(raw.forgetAllPattern, /^(?:全部|所有|all)$/i),
    namePattern: compilePattern(raw.namePattern, /(?:我叫|我的名字是)\s*([\u4e00-\u9fa5A-Za-z0-9_-]{2,40})/i),
    preferredNamePattern: compilePattern(
      raw.preferredNamePattern,
      /(?:叫我|称呼我)\s*([\u4e00-\u9fa5A-Za-z0-9_-]{2,40})/i
    ),
    recallDefaultLimit: raw.recallDefaultLimit,
    recallScanMultiplier: raw.recallScanMultiplier,
    recallMinScan: raw.recallMinScan,
    forgetScanLimit: raw.forgetScanLimit,
    explicitAllowedSkillIds: raw.explicitAllowedSkillIds,
    explicitAllowedAgentTypes: raw.explicitAllowedAgentTypes,
    profileAllowedSkillIds: raw.profileAllowedSkillIds,
    profileAllowedAgentTypes: raw.profileAllowedAgentTypes
  };
}

export function loadAssistantMemoryProfile(): AssistantMemoryProfile {
  const profilePath = resolveMemoryConfigPath();
  if (!existsSync(profilePath)) {
    return compileProfile(DEFAULT_MEMORY_PROFILE_RAW);
  }

  try {
    const parsed = JSON.parse(readFileSync(profilePath, "utf8")) as Partial<AssistantMemoryProfileRaw>;
    return compileProfile(normalizeRawProfile(parsed));
  } catch {
    return compileProfile(DEFAULT_MEMORY_PROFILE_RAW);
  }
}
