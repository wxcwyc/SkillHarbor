import { describe, expect, it } from "vitest";

import { computeSliceSetRevision } from "../../src/video/materialization/revision";

const slices = [
  {
    id: "slice-b",
    sourceAssetId: "asset-1",
    startMs: 20_000,
    endMs: 30_000,
    enabled: false,
  },
  {
    id: "slice-a",
    sourceAssetId: "asset-1",
    startMs: 1_000,
    endMs: 10_000,
    enabled: true,
  },
];

describe("computeSliceSetRevision", () => {
  it("is stable when the input order changes", () => {
    expect(computeSliceSetRevision(slices)).toBe(
      computeSliceSetRevision([...slices].reverse()),
    );
  });

  it.each([
    ["range", { ...slices[0], endMs: 31_000 }],
    ["enabled state", { ...slices[0], enabled: true }],
    ["source asset", { ...slices[0], sourceAssetId: "asset-2" }],
  ])("changes when the %s changes", (_label, changedSlice) => {
    expect(computeSliceSetRevision([changedSlice, slices[1]])).not.toBe(
      computeSliceSetRevision(slices),
    );
  });
});
