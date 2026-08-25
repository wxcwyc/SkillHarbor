import type { VideoInputType } from "../types";
import type { ClipMediaInput, MaterializedSegment } from "./types";

type MediaClip = {
  id: string;
  sourceAssetId: string;
  materializedSegmentId?: string;
  startMs: number;
  endMs: number;
};

type MediaAsset = {
  id: string;
  inputType: VideoInputType;
  storagePath?: string;
};

type ResolveClipMediaInputOptions = {
  clip: MediaClip;
  asset: MediaAsset;
  segment?: MaterializedSegment;
};

export function resolveClipMediaInput({
  clip,
  asset,
  segment,
}: ResolveClipMediaInputOptions): ClipMediaInput {
  if (clip.sourceAssetId !== asset.id || clip.endMs <= clip.startMs) {
    throw new Error("invalid_clip_media_input");
  }

  if (asset.inputType === "upload") {
    if (!asset.storagePath) throw new Error("source_media_missing");
    return {
      clipId: clip.id,
      storagePath: asset.storagePath,
      sourceOriginMs: 0,
      inputStartMs: clip.startMs,
      inputEndMs: clip.endMs,
    };
  }

  if (
    !segment
    || !clip.materializedSegmentId
    || segment.id !== clip.materializedSegmentId
    || segment.status !== "ready"
    || !segment.storagePath
    || segment.sourceAssetId !== clip.sourceAssetId
  ) {
    throw new Error("segment_not_ready");
  }
  if (clip.startMs < segment.sourceStartMs || clip.endMs > segment.sourceEndMs) {
    throw new Error("segment_out_of_bounds");
  }

  return {
    clipId: clip.id,
    storagePath: segment.storagePath,
    sourceOriginMs: segment.sourceStartMs,
    inputStartMs: clip.startMs - segment.sourceStartMs,
    inputEndMs: clip.endMs - segment.sourceStartMs,
  };
}
