import type { MaterializationErrorCode } from "./types";

export type MaterializationStage = "resolving" | "fetching" | "normalizing" | "validating";

export type MaterializationDiagnosticCategory =
  | "youtube_auth_required"
  | "youtube_page_reload_required"
  | "youtube_js_challenge_failed"
  | "youtube_no_formats"
  | "yt_dlp_timeout"
  | "yt_dlp_exit_nonzero";

export type MaterializationDiagnostic = {
  category: MaterializationDiagnosticCategory;
  exitCode?: number;
  signal?: string;
  timedOut?: boolean;
};

export type MaterializationLogEvent =
  | { type: "job_started"; jobId: string; segmentCount: number; attempt: number }
  | { type: "segment_stage"; jobId: string; segmentId: string; stage: MaterializationStage; attempt?: number; elapsedMs: number }
  | { type: "segment_ready"; jobId: string; segmentId: string; durationMs: number; sizeBytes: number; elapsedMs: number }
  | { type: "segment_failed"; jobId: string; segmentId: string; stage: MaterializationStage; code: MaterializationErrorCode; retryable: boolean; elapsedMs: number; diagnostic?: MaterializationDiagnostic }
  | { type: "job_ready"; jobId: string; elapsedMs: number }
  | { type: "job_failed"; jobId: string; code: MaterializationErrorCode | string; retryable?: boolean; elapsedMs: number; diagnostic?: MaterializationDiagnostic };

function causeChain(cause: unknown) {
  const values: unknown[] = [];
  let current = cause;
  for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
    values.push(current);
    current = "cause" in current ? current.cause : undefined;
  }
  return values;
}

export function safeMaterializationDiagnostic(cause: unknown): MaterializationDiagnostic | undefined {
  const chain = causeChain(cause);
  const details = chain.map((value) => {
    const record = value as Record<string, unknown>;
    return [value instanceof Error ? value.message : "", typeof record.stderr === "string" ? record.stderr : ""]
      .filter(Boolean)
      .join("\n");
  }).join("\n");
  const exitCode = chain
    .map((value) => (value as Record<string, unknown>).code)
    .find((code): code is number => typeof code === "number");
  const rawSignal = chain
    .map((value) => (value as Record<string, unknown>).signal)
    .find((signal): signal is string => typeof signal === "string" && /^SIG[A-Z0-9]+$/.test(signal));
  const timedOut = chain.some((value) => {
    const record = value as Record<string, unknown>;
    return record.code === "ETIMEDOUT" || record.timedOut === true || /timed?\s*out/i.test(value instanceof Error ? value.message : "");
  });

  let category: MaterializationDiagnosticCategory | undefined;
  if (/youtube_auth_required|sign in to confirm you(?:'|’)?re not a bot|use --cookies(?:-from-browser)? or --cookies for (?:the )?authentication/i.test(details)) {
    category = "youtube_auth_required";
  } else if (/reload the page/i.test(details)) {
    category = "youtube_page_reload_required";
  } else if (/(?:javascript|js|signature|nsig).*(?:challenge|solver|failed)|challenge solver/i.test(details)) {
    category = "youtube_js_challenge_failed";
  } else if (/no (?:video )?formats? (?:found|available)|requested format is not available/i.test(details)) {
    category = "youtube_no_formats";
  } else if (timedOut) {
    category = "yt_dlp_timeout";
  } else if (exitCode !== undefined) {
    category = "yt_dlp_exit_nonzero";
  }
  if (!category) return undefined;
  return {
    category,
    ...(exitCode === undefined ? {} : { exitCode }),
    ...(rawSignal ? { signal: rawSignal } : {}),
    ...(timedOut ? { timedOut: true } : exitCode !== undefined || rawSignal ? { timedOut: false } : {}),
  };
}

export function formatMaterializationLog(event: MaterializationLogEvent, debug: boolean) {
  const entries: Array<[string, string | number | boolean]> = [];
  for (const [key, value] of Object.entries(event)) {
    if (key !== "type" && key !== "diagnostic" && (typeof value === "string" || typeof value === "number" || typeof value === "boolean")) {
      entries.push([key, value]);
    }
  }
  const diagnostic = "diagnostic" in event ? event.diagnostic : undefined;
  if (debug && diagnostic) {
    entries.push(["diagnostic", diagnostic.category]);
    for (const [key, value] of Object.entries(diagnostic)) {
      if (key !== "category" && value !== undefined) entries.push([key, value]);
    }
  }
  return `${event.type} ${entries.map(([key, value]) => `${key}=${String(value)}`).join(" ")}`;
}

export function shouldLogMaterializationEvent(event: MaterializationLogEvent, debug: boolean) {
  return debug || event.type === "segment_failed" || event.type === "job_failed" || event.type === "job_ready";
}
