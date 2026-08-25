import { describe, expect, it } from "vitest";

import { formatMaterializationLog } from "../../src/video/materialization/logging";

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
});
