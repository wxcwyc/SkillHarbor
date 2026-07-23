import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetEvidenceStoreForTests,
  listEvidenceRecords,
} from "../../src/video/evidence/store";
import { persistImportedEvidence } from "../../src/video/evidence/import-persistence";

beforeEach(() => __resetEvidenceStoreForTests());

describe("imported evidence persistence", () => {
  test("removes the visible evidence when internal source capture persistence fails", () => {
    const captureFailure = new Error("capture store unavailable");

    expect(() => persistImportedEvidence({
      evidence: {
        assetId: "video_asset_1",
        kind: "user",
        sourceUrl: "https://example.com/source",
        sourceTitle: "Example",
        text: "资料摘要\n整理后的中文资料。",
        capturedAt: "2026-07-23T10:00:00.000Z",
        factKind: "context",
      },
      capture: {
        assetId: "video_asset_1",
        adapter: "generic",
        sourceUrl: "https://example.com/source",
        finalUrl: "https://example.com/source",
        sourceTitle: "Example",
        rawText: "raw source",
        capturedAt: "2026-07-23T10:00:00.000Z",
      },
    }, {
      createSourceCapture: vi.fn(() => {
        throw captureFailure;
      }),
    })).toThrow(captureFailure);

    expect(listEvidenceRecords({ includeInactive: true })).toEqual([]);
  });
});
