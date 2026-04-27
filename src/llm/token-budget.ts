import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { LlmTokenUsage } from "./token-usage";

const DEFAULT_LEDGER_PATH = join(process.cwd(), ".data", "llm-token-usage.json");
const DEFAULT_DAILY_LIMIT = 0;
const ENTRY_LIMIT_PER_DAY = 400;

type LlmTokenUsageEntry = LlmTokenUsage & {
  at: string;
  source: string;
  model?: string;
};

type LlmTokenUsageDayBucket = {
  date: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  entries: LlmTokenUsageEntry[];
};

type LlmTokenUsageLedger = {
  version: 1;
  updatedAt: string;
  days: Record<string, LlmTokenUsageDayBucket>;
};

export type LlmDailyBudgetStatus = {
  date: string;
  limit: number;
  used: number;
  remaining: number;
  exceeded: boolean;
  nextResetAt: string;
};

export class LlmDailyTokenLimitError extends Error {
  readonly status: LlmDailyBudgetStatus;

  constructor(status: LlmDailyBudgetStatus, source: string) {
    super(
      `LLM daily token limit reached (source=${source}, used=${status.used}, limit=${status.limit}). Next reset at ${status.nextResetAt}.`
    );
    this.name = "LlmDailyTokenLimitError";
    this.status = status;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function resolveLedgerPath() {
  const configured = process.env.SKILLHARBOR_LLM_TOKEN_LEDGER_PATH?.trim();
  return configured ? configured : DEFAULT_LEDGER_PATH;
}

function readDailyLimit() {
  const raw = process.env.SKILLHARBOR_LLM_DAILY_TOKEN_LIMIT?.trim();
  if (!raw) {
    return DEFAULT_DAILY_LIMIT;
  }

  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) || parsed <= 0 ? DEFAULT_DAILY_LIMIT : parsed;
}

function toLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toNextLocalMidnightIso(date = new Date()) {
  const next = new Date(date);
  next.setHours(24, 0, 0, 0);
  return next.toISOString();
}

function emptyLedger(): LlmTokenUsageLedger {
  return {
    version: 1,
    updatedAt: nowIso(),
    days: {}
  };
}

function readLedger(): LlmTokenUsageLedger {
  const path = resolveLedgerPath();
  if (!existsSync(path)) {
    return emptyLedger();
  }

  try {
    const raw = readFileSync(path, "utf8");
    const parsed = JSON.parse(raw) as Partial<LlmTokenUsageLedger> | null;
    if (!parsed || typeof parsed !== "object") {
      return emptyLedger();
    }

    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : nowIso(),
      days: parsed.days && typeof parsed.days === "object" ? parsed.days : {}
    };
  } catch {
    return emptyLedger();
  }
}

function writeLedger(ledger: LlmTokenUsageLedger) {
  const path = resolveLedgerPath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(ledger, null, 2), "utf8");
}

function getOrCreateDayBucket(ledger: LlmTokenUsageLedger, date: string) {
  const existing = ledger.days[date];
  if (existing) {
    return existing;
  }

  const bucket: LlmTokenUsageDayBucket = {
    date,
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    entries: []
  };
  ledger.days[date] = bucket;
  return bucket;
}

export function getLlmDailyBudgetStatus(now = new Date()): LlmDailyBudgetStatus {
  const date = toLocalDateKey(now);
  const limit = readDailyLimit();
  const ledger = readLedger();
  const used = ledger.days[date]?.totalTokens ?? 0;
  const exceeded = limit > 0 && used >= limit;
  const remaining = limit > 0 ? Math.max(0, limit - used) : Number.POSITIVE_INFINITY;

  return {
    date,
    limit,
    used,
    remaining,
    exceeded,
    nextResetAt: toNextLocalMidnightIso(now)
  };
}

export function isLlmDailyTokenLimitExceeded(now = new Date()) {
  return getLlmDailyBudgetStatus(now).exceeded;
}

export function assertLlmDailyTokenBudgetAvailable(source: string, now = new Date()) {
  const status = getLlmDailyBudgetStatus(now);
  if (!status.exceeded) {
    return status;
  }

  throw new LlmDailyTokenLimitError(status, source);
}

export function recordLlmTokenUsage(input: {
  source: string;
  model?: string;
  usage: LlmTokenUsage;
  at?: Date;
}) {
  const usage = input.usage;
  if (!usage || usage.totalTokens <= 0) {
    return getLlmDailyBudgetStatus(input.at ?? new Date());
  }

  const at = input.at ?? new Date();
  const date = toLocalDateKey(at);
  const ledger = readLedger();
  const bucket = getOrCreateDayBucket(ledger, date);

  bucket.calls += 1;
  bucket.inputTokens += usage.inputTokens;
  bucket.outputTokens += usage.outputTokens;
  bucket.totalTokens += usage.totalTokens;
  bucket.entries.push({
    at: at.toISOString(),
    source: input.source,
    model: input.model,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens
  });
  if (bucket.entries.length > ENTRY_LIMIT_PER_DAY) {
    bucket.entries = bucket.entries.slice(-ENTRY_LIMIT_PER_DAY);
  }

  ledger.updatedAt = nowIso();
  writeLedger(ledger);

  return getLlmDailyBudgetStatus(at);
}
