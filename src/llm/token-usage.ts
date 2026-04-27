export type LlmTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
};

function toTokenNumber(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }

  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) || parsed < 0 ? 0 : parsed;
  }

  return 0;
}

function normalizeUsageShape(value: unknown): LlmTokenUsage | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const usage = value as Record<string, unknown>;
  const totalTokens = toTokenNumber(
    usage.total_tokens ?? usage.totalTokens ?? usage.total
  );
  const inputTokens = toTokenNumber(
    usage.input_tokens ?? usage.prompt_tokens ?? usage.inputTokens ?? usage.promptTokens
  );
  const outputTokens = toTokenNumber(
    usage.output_tokens ?? usage.completion_tokens ?? usage.outputTokens ?? usage.completionTokens
  );

  const derivedTotal = totalTokens > 0 ? totalTokens : inputTokens + outputTokens;
  if (derivedTotal <= 0) {
    return null;
  }

  return {
    inputTokens,
    outputTokens,
    totalTokens: derivedTotal
  };
}

export function extractTokenUsage(payload: unknown): LlmTokenUsage | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const typed = payload as Record<string, unknown>;
  const direct = normalizeUsageShape(typed.usage);
  if (direct) {
    return direct;
  }

  const nested = normalizeUsageShape((typed.response as Record<string, unknown> | undefined)?.usage);
  if (nested) {
    return nested;
  }

  return null;
}

export function mergeTokenUsages(usages: Array<LlmTokenUsage | null | undefined>): LlmTokenUsage | null {
  const totals: LlmTokenUsage = {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0
  };

  for (const usage of usages) {
    if (!usage) {
      continue;
    }

    totals.inputTokens += usage.inputTokens;
    totals.outputTokens += usage.outputTokens;
    totals.totalTokens += usage.totalTokens;
  }

  return totals.totalTokens > 0 ? totals : null;
}
