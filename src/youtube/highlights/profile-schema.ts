import type {
  HighlightAiRefineTask,
  HighlightProfile,
  HighlightProfileValidationResult,
  HighlightRuleOperator,
  HighlightSignalKey
} from "./profile-types";

export const HIGHLIGHT_SIGNAL_KEYS = [
  "transcript",
  "metadata",
  "audioPeak",
  "silenceBreak",
  "subtitleDensity",
  "emotion",
  "sceneChange",
  "frameOcr",
  "hud",
  "commentsHeat",
  "manualMarkers"
] as const satisfies readonly HighlightSignalKey[];

export const HIGHLIGHT_RULE_OPERATORS = [
  "ocrAny",
  "transcriptAny",
  "metadataAny",
  "emotionAny",
  "audioPeak",
  "silenceBreak",
  "sceneChange",
  "hudAny",
  "manualMarker"
] as const satisfies readonly HighlightRuleOperator[];

const AI_REFINE_TASKS = ["rerank", "reason", "title", "voiceover"] as const satisfies readonly HighlightAiRefineTask[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateStringArray(value: unknown) {
  return Array.isArray(value) && value.every((item) => isNonEmptyString(item));
}

export function validateHighlightProfile(input: unknown): HighlightProfileValidationResult {
  const errors: string[] = [];

  if (!isRecord(input)) {
    return {
      ok: false,
      errors: ["profile must be an object"]
    };
  }

  if (!isNonEmptyString(input.id)) {
    errors.push("id is required");
  }

  if (!isNonEmptyString(input.name)) {
    errors.push("name is required");
  }

  if (!isNonEmptyString(input.scope)) {
    errors.push("scope is required");
  }

  if (!isFiniteNumber(input.priority)) {
    errors.push("priority must be a number");
  }

  if (!isRecord(input.classificationHints)) {
    errors.push("classificationHints is required");
  }

  if (!isRecord(input.signals)) {
    errors.push("signals is required");
  } else {
    for (const [key, value] of Object.entries(input.signals)) {
      if (!HIGHLIGHT_SIGNAL_KEYS.includes(key as HighlightSignalKey)) {
        errors.push(`unknown signal: ${key}`);
      }
      if (!isFiniteNumber(value) || (typeof value === "number" && (value < 0 || value > 1))) {
        errors.push(`signal ${key} must be a number between 0 and 1`);
      }
    }
  }

  if (!isRecord(input.output)) {
    errors.push("output is required");
  } else {
    const requiredOutputKeys = [
      "targetCount",
      "minClipMs",
      "maxClipMs",
      "paddingBeforeMs",
      "paddingAfterMs",
      "mergeGapMs"
    ];
    for (const key of requiredOutputKeys) {
      if (!isFiniteNumber(input.output[key]) || (input.output[key] as number) < 0) {
        errors.push(`output.${key} must be a non-negative number`);
      }
    }

    const minClipMs = input.output.minClipMs;
    const maxClipMs = input.output.maxClipMs;
    if (isFiniteNumber(minClipMs) && isFiniteNumber(maxClipMs) && minClipMs > maxClipMs) {
      errors.push("output.minClipMs must be less than or equal to output.maxClipMs");
    }
  }

  if (!Array.isArray(input.rules)) {
    errors.push("rules must be an array");
  } else {
    input.rules.forEach((rule, index) => {
      if (!isRecord(rule)) {
        errors.push(`rules[${index}] must be an object`);
        return;
      }

      if (!isNonEmptyString(rule.id)) {
        errors.push(`rules[${index}].id is required`);
      }
      if (!isNonEmptyString(rule.label)) {
        errors.push(`rules[${index}].label is required`);
      }
      const score = rule.score;
      if (!isFiniteNumber(score) || score < 0 || score > 1) {
        errors.push(`rules[${index}].score must be a number between 0 and 1`);
      }
      if (!isRecord(rule.when)) {
        errors.push(`rules[${index}].when is required`);
        return;
      }

      for (const [operator, value] of Object.entries(rule.when)) {
        if (!HIGHLIGHT_RULE_OPERATORS.includes(operator as HighlightRuleOperator)) {
          errors.push(`unsupported rule operator: ${operator}`);
          continue;
        }

        if (["audioPeak", "silenceBreak", "sceneChange", "manualMarker"].includes(operator)) {
          if (typeof value !== "boolean") {
            errors.push(`rules[${index}].when.${operator} must be boolean`);
          }
        } else if (!validateStringArray(value)) {
          errors.push(`rules[${index}].when.${operator} must be a string array`);
        }
      }
    });
  }

  if (input.aiRefine !== undefined) {
    if (!isRecord(input.aiRefine)) {
      errors.push("aiRefine must be an object");
    } else {
      if (typeof input.aiRefine.enabled !== "boolean") {
        errors.push("aiRefine.enabled must be boolean");
      }
      const topPercent = input.aiRefine.topPercent;
      if (!isFiniteNumber(topPercent) || topPercent <= 0 || topPercent > 100) {
        errors.push("aiRefine.topPercent must be between 1 and 100");
      }
      const maxCandidates = input.aiRefine.maxCandidates;
      if (!isFiniteNumber(maxCandidates) || maxCandidates < 1) {
        errors.push("aiRefine.maxCandidates must be greater than zero");
      }
      if (
        !Array.isArray(input.aiRefine.tasks) ||
        !input.aiRefine.tasks.every((task) => AI_REFINE_TASKS.includes(task as HighlightAiRefineTask))
      ) {
        errors.push("aiRefine.tasks contains unsupported task");
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors
  };
}

export function assertHighlightProfile(input: unknown): HighlightProfile {
  const result = validateHighlightProfile(input);
  if (!result.ok) {
    throw new Error(`Invalid highlight profile: ${result.errors.join("; ")}`);
  }

  return input as HighlightProfile;
}
