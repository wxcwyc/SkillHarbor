import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { afterEach, describe, expect, test, vi } from "vitest";

import {
  assertLlmDailyTokenBudgetAvailable,
  getLlmDailyBudgetStatus,
  recordLlmTokenUsage
} from "../../src/llm/token-budget";

const originalLedgerPath = process.env.SKILLHARBOR_LLM_TOKEN_LEDGER_PATH;
const originalDailyLimit = process.env.SKILLHARBOR_LLM_DAILY_TOKEN_LIMIT;

afterEach(() => {
  if (originalLedgerPath === undefined) {
    delete process.env.SKILLHARBOR_LLM_TOKEN_LEDGER_PATH;
  } else {
    process.env.SKILLHARBOR_LLM_TOKEN_LEDGER_PATH = originalLedgerPath;
  }

  if (originalDailyLimit === undefined) {
    delete process.env.SKILLHARBOR_LLM_DAILY_TOKEN_LIMIT;
  } else {
    process.env.SKILLHARBOR_LLM_DAILY_TOKEN_LIMIT = originalDailyLimit;
  }
});

describe("llm daily token budget", () => {
  test("records per-day token usage and updates status", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "skillharbor-token-budget-"));
    const ledgerPath = join(tempDir, "ledger.json");
    process.env.SKILLHARBOR_LLM_TOKEN_LEDGER_PATH = ledgerPath;
    process.env.SKILLHARBOR_LLM_DAILY_TOKEN_LIMIT = "1000";

    try {
      const before = getLlmDailyBudgetStatus();
      expect(before.used).toBe(0);
      expect(before.exceeded).toBe(false);

      const after = recordLlmTokenUsage({
        source: "llm.item_detail",
        model: "gpt-5.4",
        usage: {
          inputTokens: 120,
          outputTokens: 80,
          totalTokens: 200
        }
      });

      expect(after.used).toBe(200);
      expect(after.remaining).toBe(800);
      expect(after.exceeded).toBe(false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test("blocks llm execution when reaching the configured daily limit", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "skillharbor-token-budget-"));
    const ledgerPath = join(tempDir, "ledger.json");
    process.env.SKILLHARBOR_LLM_TOKEN_LEDGER_PATH = ledgerPath;
    process.env.SKILLHARBOR_LLM_DAILY_TOKEN_LIMIT = "300";

    try {
      recordLlmTokenUsage({
        source: "llm.chat",
        model: "gpt-5.4",
        usage: {
          inputTokens: 200,
          outputTokens: 100,
          totalTokens: 300
        }
      });

      expect(() => assertLlmDailyTokenBudgetAvailable("llm.chat")).toThrow(
        /daily token limit/i
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
