import { NextResponse } from "next/server";

import { getVideoAsset } from "../../../../src/video/asset-store";
import { prepareSliceMaterialization } from "../../../../src/video/materialization/service";
import { createDefaultOnlineMediaResolverRegistry } from "../../../../src/video/materialization/runtime";
import {
  findMaterializationJob,
  getMaterializedSegment,
} from "../../../../src/video/materialization/store";
import { listPortraitSlices } from "../../../../src/video/slices/store";

export const runtime = "nodejs";

function string(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function allowedPlatforms() {
  return new Set((process.env.VIDEO_MATERIALIZATION_PLATFORMS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean));
}

async function jobResponse(job: NonNullable<Awaited<ReturnType<typeof findMaterializationJob>>>) {
  const segmentIds = [...new Set(job.slices
    .map((slice) => slice.materializedSegmentId)
    .filter((id): id is string => Boolean(id)))];
  const segments = (await Promise.all(segmentIds.map(getMaterializedSegment)))
    .filter((segment) => segment !== null)
    .map((segment) => ({
      id: segment.id,
      sourceAssetId: segment.sourceAssetId,
      sourceStartMs: segment.sourceStartMs,
      sourceEndMs: segment.sourceEndMs,
      status: segment.status,
      attempt: segment.attempt,
      durationMs: segment.durationMs,
      sizeBytes: segment.sizeBytes,
      errorCode: segment.errorCode,
      retryable: segment.retryable,
      createdAt: segment.createdAt,
      updatedAt: segment.updatedAt,
      ...(segment.status === "ready" ? {
        playbackUrl: `/api/video/materialized-segments/${encodeURIComponent(segment.id)}`,
        thumbnailUrl: `/api/video/slice-thumbnail?segmentId=${encodeURIComponent(segment.id)}`,
      } : {}),
    }));
  return { job, segments };
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const portraitId = string(body?.portraitId);
  const expectedSliceSetRevision = string(body?.expectedSliceSetRevision);
  if (!portraitId || !expectedSliceSetRevision) {
    return NextResponse.json({ error: "portraitId and expectedSliceSetRevision are required" }, { status: 400 });
  }

  const slices = listPortraitSlices({ videoPortraitId: portraitId });
  if (slices.length === 0) {
    return NextResponse.json({ error: "portrait_slices_not_found" }, { status: 404 });
  }
  const jobIds = [...new Set(slices.map((slice) => slice.jobId))];
  if (jobIds.length !== 1) {
    return NextResponse.json({ error: "portrait_slices_invalid" }, { status: 409 });
  }
  const assets = [...new Set(slices.map((slice) => slice.sourceAssetId))]
    .map(getVideoAsset);
  if (assets.some((asset) => !asset)) {
    return NextResponse.json({ error: "source_asset_not_found" }, { status: 409 });
  }
  const resolvedAssets = assets.filter((asset) => asset !== null);
  const onlineAssets = resolvedAssets.filter((asset) => asset.inputType === "url");
  const platforms = allowedPlatforms();
  const resolverRegistry = createDefaultOnlineMediaResolverRegistry();
  if (onlineAssets.length > 0 && (
    process.env.VIDEO_MATERIALIZATION_ENABLED !== "true"
    || onlineAssets.some((asset) => !platforms.has(asset.source) || !resolverRegistry.getResolver(asset.source))
  )) {
    return NextResponse.json({ error: "policy_blocked" }, { status: 403 });
  }

  try {
    const result = await prepareSliceMaterialization({
      videoOpsJobId: jobIds[0]!,
      portraitId,
      expectedSliceSetRevision,
      slices,
      assets: resolvedAssets.map((asset) => ({
        id: asset.id,
        inputType: asset.inputType,
        updatedAt: asset.updatedAt,
        resolverVersion: resolverRegistry.getResolver(asset.source)?.version,
      })),
      quality: "720p",
      normalizationProfile: "mp4-h264-aac-v1",
      resolverVersion: "online-media-v1",
    });
    return NextResponse.json(result, { status: result.status === "required" ? 202 : 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "materialization_failed";
    return NextResponse.json({ error: message }, {
      status: message === "slice_revision_conflict" ? 409 : 422,
    });
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const materializationJobId = string(params.get("materializationJobId"));
  const portraitId = string(params.get("portraitId"));
  const sliceSetRevision = string(params.get("sliceSetRevision"));
  if (!materializationJobId && (!portraitId || !sliceSetRevision)) {
    return NextResponse.json({ error: "materializationJobId or portraitId with sliceSetRevision is required" }, { status: 400 });
  }

  const job = await findMaterializationJob(materializationJobId
    ? { id: materializationJobId }
    : { portraitId, sliceSetRevision });
  if (!job) return NextResponse.json({ error: "materialization_job_not_found" }, { status: 404 });
  return NextResponse.json(await jobResponse(job));
}
