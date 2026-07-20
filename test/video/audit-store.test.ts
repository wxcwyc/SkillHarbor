import { beforeEach, describe, expect, test } from "vitest";
import { __resetVideoAuditStoreForTests, listVideoAuditEvents, recordVideoAuditEvent } from "../../src/video/audit/store";

beforeEach(() => __resetVideoAuditStoreForTests());

describe("video audit store", () => {
  test("persists filterable events while redacting secrets and bounding text", () => {
    recordVideoAuditEvent({ action: "analysis.completed", status: "degraded", jobId: "job_1", provider: "openai", fallback: "deterministic", metadata: { apiKey: "secret", nested: { authorization: "Bearer token" }, transcript: "x".repeat(800) } });
    const [event] = listVideoAuditEvents({ jobId: "job_1" });
    expect(event).toMatchObject({ action: "analysis.completed", provider: "openai", fallback: "deterministic", metadata: { apiKey: "[redacted]", nested: { authorization: "[redacted]" } } });
    expect(String(event?.metadata.transcript).length).toBeLessThan(510);
    expect(listVideoAuditEvents({ jobId: "other" })).toEqual([]);
  });
});
