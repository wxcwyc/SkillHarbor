import { describe, expect, it } from "vitest";

import {
  formatMaterializationLog,
  shouldLogMaterializationEvent,
  type MaterializationLogEvent,
} from "../../src/video/materialization/logging";

describe("materialization logging", () => {
  const failedEvent = {
    type: "segment_failed" as const,
    jobId: "job-1",
    segmentId: "segment-1",
    stage: "resolving" as const,
    code: "youtube_auth_required" as const,
    retryable: true,
    elapsedMs: 25,
    diagnostic: {
      category: "youtube_auth_required" as const,
      exitCode: 1,
      signal: "SIGTERM",
      timedOut: false,
    },
  };

  it("omits extractor diagnostics by default", () => {
    expect(formatMaterializationLog(failedEvent, false)).toBe(
      "segment_failed jobId=job-1 segmentId=segment-1 stage=resolving code=youtube_auth_required retryable=true elapsedMs=25",
    );
  });

  it("includes only allowlisted extractor diagnostics in debug mode", () => {
    expect(formatMaterializationLog(failedEvent, true)).toBe(
      "segment_failed jobId=job-1 segmentId=segment-1 stage=resolving code=youtube_auth_required retryable=true elapsedMs=25 diagnostic=youtube_auth_required exitCode=1 signal=SIGTERM timedOut=false",
    );
  });

  it("keeps default output to failures and the final job summary", () => {
    const events = [
      { type: "job_started", jobId: "job-1", segmentCount: 1, attempt: 1 },
      { type: "segment_stage", jobId: "job-1", segmentId: "segment-1", stage: "fetching", elapsedMs: 10 },
      { type: "segment_ready", jobId: "job-1", segmentId: "segment-1", durationMs: 1_000, sizeBytes: 10, elapsedMs: 20 },
      { type: "job_ready", jobId: "job-1", elapsedMs: 21 },
      failedEvent,
    ] satisfies MaterializationLogEvent[];

    expect(events.filter((event) => shouldLogMaterializationEvent(event, false)).map((event) => event.type))
      .toEqual(["job_ready", "segment_failed"]);
    expect(events.every((event) => shouldLogMaterializationEvent(event, true))).toBe(true);
  });
});
