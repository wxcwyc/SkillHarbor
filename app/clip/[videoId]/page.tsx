import { notFound, redirect } from "next/navigation";

import { findVideoAssetBySourceAndPlatformVideoId, getVideoAsset } from "../../../src/video/asset-store";
import { ingestVideoUrl } from "../../../src/video/ingest";
import { createVideoOpsJob, findLatestVideoOpsJobForAsset } from "../../../src/video/job-store";
import { ensureLocalVideoAsset } from "../../../src/video/job-service";
import type { VideoAsset } from "../../../src/video/types";

export const runtime = "nodejs";

type Props = {
  params: Promise<{ videoId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function buildClipRedirectPath(
  jobId: string,
  searchParams: Record<string, string | string[] | undefined>,
) {
  const nextSearchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === "string") {
      nextSearchParams.set(key, value);
      continue;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        nextSearchParams.append(key, item);
      }
    }
  }

  const query = nextSearchParams.toString();
  const path = `/clip/jobs/${encodeURIComponent(jobId)}`;
  return query ? `${path}?${query}` : path;
}

function findOrCreateJob(assetId: string) {
  return findLatestVideoOpsJobForAsset(assetId) ?? createVideoOpsJob({
    sourceAssetIds: [assetId],
  });
}

export default async function ClipCompatibilityPage({ params, searchParams }: Props) {
  const [{ videoId: encodedVideoId }, sp] = await Promise.all([params, searchParams]);
  const videoId = decodeURIComponent(encodedVideoId);

  let asset: VideoAsset | null = getVideoAsset(videoId);

  if (!asset && videoId.startsWith("local:")) {
    asset = ensureLocalVideoAsset(videoId);
  }

  if (!asset && !videoId.startsWith("video_asset_") && !videoId.startsWith("local:")) {
    asset = findVideoAssetBySourceAndPlatformVideoId("youtube", videoId);
    if (!asset) {
      asset = await ingestVideoUrl(`https://www.youtube.com/watch?v=${videoId}`);
    }
  }

  if (!asset) {
    notFound();
  }

  const job = findOrCreateJob(asset.id);
  redirect(buildClipRedirectPath(job.id, sp));
}
