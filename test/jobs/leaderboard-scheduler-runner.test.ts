import { describe, expect, test } from "vitest";

import {
  parseArgs,
  toSchedulerConfig,
  millisecondsUntilNextUtcRun
} from "../../scripts/leaderboard-scheduler-runner";

describe("leaderboard scheduler runner", () => {
  test("parses --once flag", () => {
    const parsed = parseArgs(["--once"]);
    expect(parsed.once).toBe(true);
  });

  test("builds config with defaults", () => {
    const cfg = toSchedulerConfig(parseArgs([]), {
      SKILLHARBOR_SCHEDULER_BASE_URL: "",
      SKILLHARBOR_SCHEDULER_TIMEOUT_MS: ""
    });

    expect(cfg.baseUrl).toBe("http://127.0.0.1:3000");
    expect(cfg.timeoutMs).toBe(10 * 60 * 1000);
    expect(cfg.once).toBe(false);
  });

  test("calculates next 12:59 UTC delay", () => {
    const now = new Date("2026-03-17T12:58:00.000Z");
    expect(millisecondsUntilNextUtcRun(now)).toBe(60_000);
  });
});
