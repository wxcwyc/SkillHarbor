#!/usr/bin/env node

const DEFAULT_BASE_URL = "http://127.0.0.1:3000";
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;

export function parseArgs(argv) {
  const result = {
    once: false
  };

  for (const arg of argv) {
    if (arg === "--once") {
      result.once = true;
      continue;
    }

    if (arg.startsWith("--base-url=")) {
      result.baseUrl = arg.slice("--base-url=".length);
      continue;
    }

    if (arg.startsWith("--timeout-ms=")) {
      const parsed = Number.parseInt(arg.slice("--timeout-ms=".length), 10);
      if (!Number.isNaN(parsed) && parsed > 0) {
        result.timeoutMs = parsed;
      }
    }
  }

  return result;
}

export function toSchedulerConfig(args, env) {
  const envTimeout = env.SKILLHARBOR_SCHEDULER_TIMEOUT_MS
    ? Number.parseInt(env.SKILLHARBOR_SCHEDULER_TIMEOUT_MS, 10)
    : Number.NaN;

  return {
    once: args.once,
    baseUrl: args.baseUrl || env.SKILLHARBOR_SCHEDULER_BASE_URL || DEFAULT_BASE_URL,
    timeoutMs:
      args.timeoutMs ??
      (Number.isNaN(envTimeout) || envTimeout <= 0 ? DEFAULT_TIMEOUT_MS : envTimeout)
  };
}

export function millisecondsUntilNextUtcRun(now = new Date()) {
  const next = new Date(now);
  next.setUTCHours(12, 59, 0, 0);

  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }

  return next.getTime() - now.getTime();
}

export async function triggerSnapshot(baseUrl, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `${baseUrl.replace(/\/$/, "")}/api/jobs/leaderboard-snapshot?prefetch=background`;
    const response = await fetch(url, {
      method: "POST",
      signal: controller.signal
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Snapshot request failed with ${response.status}: ${body}`);
    }

    return response.json();
  } finally {
    clearTimeout(timeout);
  }
}

export async function runScheduler(config) {
  const runOnce = async () => {
    const payload = await triggerSnapshot(config.baseUrl, config.timeoutMs);
    const github = payload?.github ?? {};
    const youtube = payload?.youtube ?? {};
    const budget = payload?.llmTokenBudget ?? {};
    const budgetText =
      typeof budget.used === "number" && typeof budget.limit === "number"
        ? `, llm tokens=${budget.used}/${budget.limit > 0 ? budget.limit : "unlimited"}`
        : "";
    console.log(
      `[Scheduler] snapshot ok at ${payload?.capturedAt ?? "unknown"} (github daily=${github.daily ?? 0}, weekly=${github.weekly ?? 0}, monthly=${github.monthly ?? 0}, youtube hot=${youtube.hot ?? 0}${budgetText})`
    );
  };

  if (config.once) {
    await runOnce();
    return;
  }

  while (true) {
    const delay = millisecondsUntilNextUtcRun();
    const runAt = new Date(Date.now() + delay).toISOString();
    console.log(`[Scheduler] next run at ${runAt} (in ${Math.floor(delay / 1000)}s)`);

    await new Promise((resolve) => setTimeout(resolve, delay));

    try {
      await runOnce();
    } catch (error) {
      console.error("[Scheduler] snapshot failed", error);
    }
  }
}

export async function runCli(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  const config = toSchedulerConfig(args, env);
  await runScheduler(config);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runCli().catch((error) => {
    console.error("[Scheduler] fatal error", error);
    process.exitCode = 1;
  });
}
