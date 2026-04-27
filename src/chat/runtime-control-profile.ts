import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

type AssistantRuntimeControlProfileRaw = {
  id: string;
  confirmationPattern: string;
  cancellationPattern: string;
  openedPageSummaryPattern: string;
  recommendationSelectionActionPattern: string;
  listItemOpenActionPattern: string;
};

export type AssistantRuntimeControlProfile = {
  id: string;
  confirmationPattern: RegExp;
  cancellationPattern: RegExp;
  openedPageSummaryPattern: RegExp;
  recommendationSelectionActionPattern: RegExp;
  listItemOpenActionPattern: RegExp;
};

const DEFAULT_PROFILE_RAW: AssistantRuntimeControlProfileRaw = {
  id: "skillharbor-runtime-control",
  confirmationPattern: "^(确认|继续|继续执行|下一步|可以|好|好的|ok|yes|proceed|continue|go ahead)$",
  cancellationPattern: "^(取消|停止|先停|不用了|算了|cancel|stop|abort)$",
  openedPageSummaryPattern: "总结一下重点|总结重点|提取关键信息|提炼重点|关键信息|重点是什么",
  recommendationSelectionActionPattern: "继续|就这个|按|方向",
  listItemOpenActionPattern: "打开|看|查看|点开"
};

function resolveRuntimeControlPath() {
  if (process.env.SKILLHARBOR_RUNTIME_CONTROL_PATH?.trim()) {
    return process.env.SKILLHARBOR_RUNTIME_CONTROL_PATH.trim();
  }

  return path.join(process.cwd(), "config", "assistant-runtime-control.json");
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

function normalizeRawProfile(raw: Partial<AssistantRuntimeControlProfileRaw> | undefined) {
  if (!raw) {
    return DEFAULT_PROFILE_RAW;
  }

  return {
    id: typeof raw.id === "string" ? raw.id : DEFAULT_PROFILE_RAW.id,
    confirmationPattern:
      typeof raw.confirmationPattern === "string"
        ? raw.confirmationPattern
        : DEFAULT_PROFILE_RAW.confirmationPattern,
    cancellationPattern:
      typeof raw.cancellationPattern === "string"
        ? raw.cancellationPattern
        : DEFAULT_PROFILE_RAW.cancellationPattern,
    openedPageSummaryPattern:
      typeof raw.openedPageSummaryPattern === "string"
        ? raw.openedPageSummaryPattern
        : DEFAULT_PROFILE_RAW.openedPageSummaryPattern,
    recommendationSelectionActionPattern:
      typeof raw.recommendationSelectionActionPattern === "string"
        ? raw.recommendationSelectionActionPattern
        : DEFAULT_PROFILE_RAW.recommendationSelectionActionPattern,
    listItemOpenActionPattern:
      typeof raw.listItemOpenActionPattern === "string"
        ? raw.listItemOpenActionPattern
        : DEFAULT_PROFILE_RAW.listItemOpenActionPattern
  };
}

function compileProfile(raw: AssistantRuntimeControlProfileRaw): AssistantRuntimeControlProfile {
  return {
    id: raw.id,
    confirmationPattern: compilePattern(
      raw.confirmationPattern,
      /^(确认|继续|继续执行|下一步|可以|好|好的|ok|yes|proceed|continue|go ahead)$/i
    ),
    cancellationPattern: compilePattern(
      raw.cancellationPattern,
      /^(取消|停止|先停|不用了|算了|cancel|stop|abort)$/i
    ),
    openedPageSummaryPattern: compilePattern(
      raw.openedPageSummaryPattern,
      /总结一下重点|总结重点|提取关键信息|提炼重点|关键信息|重点是什么/i
    ),
    recommendationSelectionActionPattern: compilePattern(
      raw.recommendationSelectionActionPattern,
      /继续|就这个|按|方向/i
    ),
    listItemOpenActionPattern: compilePattern(
      raw.listItemOpenActionPattern,
      /打开|看|查看|点开/i
    )
  };
}

export function loadAssistantRuntimeControlProfile(): AssistantRuntimeControlProfile {
  const profilePath = resolveRuntimeControlPath();
  if (!existsSync(profilePath)) {
    return compileProfile(DEFAULT_PROFILE_RAW);
  }

  try {
    const parsed = JSON.parse(readFileSync(profilePath, "utf8")) as Partial<AssistantRuntimeControlProfileRaw>;
    return compileProfile(normalizeRawProfile(parsed));
  } catch {
    return compileProfile(DEFAULT_PROFILE_RAW);
  }
}
