import { readFileSync, statSync, utimesSync } from "node:fs";
import { beforeEach, describe, expect, test } from "vitest";

import {
  __clearEvidenceMemoryForTests,
  __resetEvidenceStoreForTests,
  createEvidenceRecord,
  deactivateEvidenceRecord,
  getEvidenceRecord,
  listEvidenceRecords,
  reactivateEvidenceRecord,
  updateEvidenceRecord,
} from "../../src/video/evidence/store";
import { videoOpsStorePath } from "../../src/video/persistence";

beforeEach(() => __resetEvidenceStoreForTests());

describe("evidence store", () => {
  test("creates and persists official evidence with source-policy defaults", () => {
    const record = createEvidenceRecord({
      jobId: "videoops_job_1",
      assetId: "video_asset_1",
      analysisBundleId: "video_analysis_1",
      kind: "official",
      sourceUrl: "https://example.com/specs",
      sourceTitle: "Official specs",
      text: "The device supports 65W fast charging.",
      startMs: 1_500,
      endMs: 4_500,
      capturedAt: "2026-07-17T00:00:00.000Z",
      factKind: "fact",
    });

    expect(record).toMatchObject({
      id: expect.stringMatching(/^evidence_/),
      jobId: "videoops_job_1",
      assetId: "video_asset_1",
      analysisBundleId: "video_analysis_1",
      kind: "official",
      sourceUrl: "https://example.com/specs",
      sourceTitle: "Official specs",
      text: "The device supports 65W fast charging.",
      startMs: 1_500,
      endMs: 4_500,
      capturedAt: "2026-07-17T00:00:00.000Z",
      trustLevel: "primary",
      factKind: "fact",
      adoptionState: "pending",
      isActive: true,
    });
    expect(record.createdAt).toBeTruthy();
    expect(record.updatedAt).toBe(record.createdAt);

    const persisted = JSON.parse(readFileSync(videoOpsStorePath("evidence-records.json"), "utf8")) as Record<
      string,
      { trustLevel: string; kind: string }
    >;
    expect(persisted[record.id]).toMatchObject({
      kind: "official",
      trustLevel: "primary",
    });
  });

  test("rejects invalid source url combinations for trusted and official sources", () => {
    expect(() =>
      createEvidenceRecord({
        kind: "official",
        sourceUrl: "http://example.com/specs",
        text: "Untrusted transport.",
        capturedAt: "2026-07-17T00:00:00.000Z",
        factKind: "fact",
      }),
    ).toThrow("official evidence requires an https sourceUrl");

    expect(() =>
      createEvidenceRecord({
        kind: "trusted",
        text: "Missing citation.",
        capturedAt: "2026-07-17T00:00:00.000Z",
        factKind: "fact",
      }),
    ).toThrow("trusted evidence requires an https sourceUrl");

    expect(() =>
      createEvidenceRecord({
        kind: "official",
        sourceUrl: "https://127.0.0.1/internal",
        text: "Private source.",
        capturedAt: "2026-07-17T00:00:00.000Z",
        factKind: "fact",
      }),
    ).toThrow("official evidence requires an https sourceUrl");
  });

  test("requires explicit confirmation before inference evidence can be adopted as fact", () => {
    const record = createEvidenceRecord({
      jobId: "videoops_job_2",
      assetId: "video_asset_2",
      analysisBundleId: "video_analysis_2",
      kind: "inference",
      text: "The speaker is likely comparing battery life.",
      capturedAt: "2026-07-17T01:00:00.000Z",
      factKind: "claim",
    });

    expect(record).toMatchObject({
      trustLevel: "inferred",
      adoptionState: "pending",
      confirmedAsFactAt: undefined,
    });

    expect(() =>
      updateEvidenceRecord(record.id, {
        adoptionState: "adopted",
      }),
    ).toThrow("inference evidence cannot be adopted without explicit confirmation");

    const adopted = updateEvidenceRecord(record.id, {
      adoptionState: "adopted",
      confirmedAsFactAt: "2026-07-17T01:05:00.000Z",
      factKind: "fact",
    });

    expect(adopted).toMatchObject({
      id: record.id,
      kind: "inference",
      trustLevel: "inferred",
      adoptionState: "adopted",
      confirmedAsFactAt: "2026-07-17T01:05:00.000Z",
      factKind: "fact",
    });
  });

  test("updates records without exposing mutable stored state", () => {
    const record = createEvidenceRecord({
      jobId: "videoops_job_3",
      assetId: "video_asset_3",
      kind: "video",
      text: "At 00:12 the product is submerged in water.",
      startMs: 12_000,
      endMs: 16_000,
      capturedAt: "2026-07-17T02:00:00.000Z",
      factKind: "fact",
    });

    record.text = "mutated";

    const updated = updateEvidenceRecord(record.id, {
      sourceTitle: "Water resistance demo",
      adoptionState: "adopted",
    });

    expect(updated).toMatchObject({
      id: record.id,
      text: "At 00:12 the product is submerged in water.",
      sourceTitle: "Water resistance demo",
      trustLevel: "primary",
      adoptionState: "adopted",
    });
    expect(updated?.updatedAt).not.toBe(record.updatedAt);

    const stored = getEvidenceRecord(record.id);
    expect(stored).toMatchObject({
      text: "At 00:12 the product is submerged in water.",
      sourceTitle: "Water resistance demo",
    });

    if (stored) {
      stored.text = "tampered";
    }
    expect(getEvidenceRecord(record.id)?.text).toBe("At 00:12 the product is submerged in water.");
  });

  test("lists active records by association and deactivates them persistently", () => {
    const active = createEvidenceRecord({
      jobId: "videoops_job_4",
      assetId: "video_asset_4",
      analysisBundleId: "video_analysis_4",
      kind: "platform",
      sourceUrl: "https://www.youtube.com/watch?v=demo",
      text: "Platform title says the demo is a six-hour endurance test.",
      capturedAt: "2026-07-17T03:00:00.000Z",
      factKind: "context",
    });
    const other = createEvidenceRecord({
      jobId: "videoops_job_other",
      assetId: "video_asset_other",
      kind: "user",
      text: "User notes that the box includes a charger.",
      capturedAt: "2026-07-17T03:05:00.000Z",
      factKind: "correction",
    });

    expect(listEvidenceRecords({ jobId: "videoops_job_4" }).map((item) => item.id)).toEqual([active.id]);
    expect(listEvidenceRecords({ assetId: "video_asset_4" }).map((item) => item.id)).toEqual([active.id]);
    expect(listEvidenceRecords({ analysisBundleId: "video_analysis_4" }).map((item) => item.id)).toEqual([
      active.id,
    ]);

    const deactivated = deactivateEvidenceRecord(active.id);
    expect(deactivated).toMatchObject({
      id: active.id,
      isActive: false,
      deactivatedAt: expect.any(String),
    });
    expect(listEvidenceRecords({ jobId: "videoops_job_4" })).toEqual([]);
    expect(listEvidenceRecords({ jobId: "videoops_job_4", includeInactive: true })[0]).toMatchObject({
      id: active.id,
      isActive: false,
    });

    const reactivated = reactivateEvidenceRecord(active.id);
    expect(reactivated).toMatchObject({
      id: active.id,
      isActive: true,
      deactivatedAt: undefined,
    });
    expect(listEvidenceRecords({ jobId: "videoops_job_4" }).map((item) => item.id)).toEqual([active.id]);

    __clearEvidenceMemoryForTests();

    expect(getEvidenceRecord(active.id)).toMatchObject({
      id: active.id,
      isActive: true,
    });
    expect(listEvidenceRecords({ includeInactive: true }).map((item) => item.id)).toEqual([active.id, other.id]);
  });

  test("does not rewrite valid records during a cold load", () => {
    const record = createEvidenceRecord({
      assetId: "video_asset_cold_load",
      kind: "video",
      text: "Visible fact in the source video.",
      capturedAt: "2026-07-17T03:00:00.000Z",
      factKind: "fact",
    });
    const storePath = videoOpsStorePath("evidence-records.json");
    const frozen = new Date("2026-01-01T00:00:00.000Z");
    utimesSync(storePath, frozen, frozen);

    __clearEvidenceMemoryForTests();
    expect(getEvidenceRecord(record.id)?.id).toBe(record.id);

    expect(Math.floor(statSync(storePath).mtimeMs / 1000)).toBe(Math.floor(frozen.getTime() / 1000));
  });
});
