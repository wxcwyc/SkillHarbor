import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetSourceCaptureStoreForTests,
  createSourceCapture,
  getSourceCapture,
} from "../../src/video/evidence/source-capture-store";
import { videoOpsStorePath } from "../../src/video/persistence";

beforeEach(() => __resetSourceCaptureStoreForTests());

describe("evidence source capture store", () => {
  test("creates and persists an internal capture linked to its task and evidence", () => {
    const capture = createSourceCapture({
      jobId: "videoops_job_1",
      assetId: "video_asset_1",
      evidenceId: "evidence_1",
      adapter: "steam",
      sourceUrl: "https://store.steampowered.com/app/1812450/",
      finalUrl: "https://store.steampowered.com/app/1812450/",
      sourceTitle: "Bellwright",
      rawText: "{\"name\":\"Bellwright\"}",
      capturedAt: "2026-07-23T09:00:00.000Z",
    });

    expect(capture).toMatchObject({
      id: expect.stringMatching(/^source_capture_/),
      jobId: "videoops_job_1",
      assetId: "video_asset_1",
      evidenceId: "evidence_1",
      adapter: "steam",
      sourceTitle: "Bellwright",
      rawText: "{\"name\":\"Bellwright\"}",
      contentHash: `sha256:${createHash("sha256").update("{\"name\":\"Bellwright\"}").digest("hex")}`,
      capturedAt: "2026-07-23T09:00:00.000Z",
      createdAt: expect.any(String),
    });

    const persisted = JSON.parse(
      readFileSync(videoOpsStorePath("source-captures.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(persisted[capture.id]).toEqual(capture);
    expect(getSourceCapture(capture.id)).toEqual(capture);
  });

  test("bounds raw text before hashing and does not expose mutable store state", () => {
    const capture = createSourceCapture({
      jobId: "videoops_job_2",
      assetId: "video_asset_2",
      evidenceId: "evidence_2",
      adapter: "generic",
      sourceUrl: "https://example.com/source",
      finalUrl: "https://example.com/source",
      sourceTitle: "Example",
      rawText: "原".repeat(60_000),
      capturedAt: "2026-07-23T09:05:00.000Z",
    });

    expect(capture.rawText).toHaveLength(50_000);
    expect(capture.contentHash).toBe(
      `sha256:${createHash("sha256").update(capture.rawText).digest("hex")}`,
    );

    capture.rawText = "mutated";
    expect(getSourceCapture(capture.id)?.rawText).toHaveLength(50_000);
  });

  test("preserves captured raw text whitespace for trace verification", () => {
    const rawText = "  source line one\nsource line two  ";
    const capture = createSourceCapture({
      jobId: "videoops_job_whitespace",
      assetId: "video_asset_whitespace",
      evidenceId: "evidence_whitespace",
      adapter: "generic",
      sourceUrl: "https://example.com/source",
      finalUrl: "https://example.com/source",
      sourceTitle: "Example",
      rawText,
      capturedAt: "2026-07-23T09:07:00.000Z",
    });

    expect(capture.rawText).toBe(rawText);
    expect(capture.contentHash).toBe(
      `sha256:${createHash("sha256").update(rawText).digest("hex")}`,
    );
  });

  test("supports the same job, asset, or analysis association shapes as evidence", () => {
    const assetCapture = createSourceCapture({
      assetId: "video_asset_3",
      evidenceId: "evidence_3",
      adapter: "steam",
      sourceUrl: "https://store.steampowered.com/app/620/",
      finalUrl: "https://store.steampowered.com/app/620/",
      sourceTitle: "Portal 2",
      rawText: "{}",
      capturedAt: "2026-07-23T09:10:00.000Z",
    });
    const analysisCapture = createSourceCapture({
      analysisBundleId: "analysis_4",
      evidenceId: "evidence_4",
      adapter: "generic",
      sourceUrl: "https://example.com/source",
      finalUrl: "https://example.com/source",
      sourceTitle: "Example",
      rawText: "{}",
      capturedAt: "2026-07-23T09:11:00.000Z",
    });

    expect(assetCapture).toMatchObject({ assetId: "video_asset_3", jobId: undefined });
    expect(analysisCapture).toMatchObject({ analysisBundleId: "analysis_4", assetId: undefined });
  });

  test("rejects captures without any evidence association", () => {
    expect(() =>
      createSourceCapture({
        evidenceId: "evidence_5",
        adapter: "steam",
        sourceUrl: "https://store.steampowered.com/app/620/",
        finalUrl: "https://store.steampowered.com/app/620/",
        sourceTitle: "Portal 2",
        rawText: "{}",
        capturedAt: "2026-07-23T09:10:00.000Z",
      }),
    ).toThrow("source capture association is required");
  });
});
