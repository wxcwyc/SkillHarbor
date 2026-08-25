import { createHash } from "node:crypto";

export type RevisionSlice = {
  id: string;
  sourceAssetId: string;
  startMs: number;
  endMs: number;
  enabled: boolean;
};

export function computeSliceSetRevision(slices: readonly RevisionSlice[]) {
  const canonicalSlices = [...slices]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map(({ id, sourceAssetId, startMs, endMs, enabled }) => [
      id,
      sourceAssetId,
      startMs,
      endMs,
      enabled,
    ]);

  return createHash("sha256")
    .update(JSON.stringify(canonicalSlices))
    .digest("hex");
}
