import type { VideoInputType } from "../types";
import { computeSliceSetRevision, type RevisionSlice } from "./revision";
import {
  createMaterializationJob,
  getOrCreateMaterializedSegment,
} from "./store";
import type { MaterializationQuality } from "./types";

type MaterializationAsset = {
  id: string;
  inputType: VideoInputType;
  updatedAt: string;
  resolverVersion?: string;
};

type PrepareSliceMaterializationInput = {
  videoOpsJobId: string;
  portraitId: string;
  expectedSliceSetRevision: string;
  slices: RevisionSlice[];
  assets: MaterializationAsset[];
  quality: MaterializationQuality;
  normalizationProfile: string;
  resolverVersion: string;
};

export async function prepareSliceMaterialization(
  input: PrepareSliceMaterializationInput,
) {
  const sliceSetRevision = computeSliceSetRevision(input.slices);
  if (sliceSetRevision !== input.expectedSliceSetRevision) {
    throw new Error("slice_revision_conflict");
  }

  const assetsById = new Map(input.assets.map((asset) => [asset.id, asset]));
  for (const slice of input.slices) {
    if (!assetsById.has(slice.sourceAssetId)) throw new Error("source_asset_not_found");
  }

  const enabledOnlineSlices = input.slices.filter((slice) => (
    slice.enabled && assetsById.get(slice.sourceAssetId)?.inputType === "url"
  ));
  if (enabledOnlineSlices.length === 0) {
    return { status: "not_required" as const, sliceSetRevision };
  }

  const segmentIdBySliceId = new Map<string, string>();
  await Promise.all(enabledOnlineSlices.map(async (slice) => {
    const asset = assetsById.get(slice.sourceAssetId)!;
    const segment = await getOrCreateMaterializedSegment({
      sourceAssetId: slice.sourceAssetId,
      sourceRevision: asset.updatedAt,
      sourceStartMs: slice.startMs,
      sourceEndMs: slice.endMs,
      quality: input.quality,
      normalizationProfile: input.normalizationProfile,
      resolverVersion: asset.resolverVersion ?? input.resolverVersion,
    });
    segmentIdBySliceId.set(slice.id, segment.id);
  }));

  const job = await createMaterializationJob({
    videoOpsJobId: input.videoOpsJobId,
    portraitId: input.portraitId,
    expectedSliceSetRevision: input.expectedSliceSetRevision,
    slices: input.slices.map((slice) => ({
      ...slice,
      materializedSegmentId: segmentIdBySliceId.get(slice.id),
    })),
  });
  return { status: "required" as const, sliceSetRevision, job };
}
