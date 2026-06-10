import { NextResponse } from "next/server";
import { join } from "node:path";

import { getVideoAsset } from "../../../../src/video/asset-store";
import { videoOpsStorePath } from "../../../../src/video/persistence";
import { buildFfmpegRenderPlan } from "../../../../src/youtube/highlights/render-ffmpeg";
import { executeFfmpegRenderPlan } from "../../../../src/youtube/highlights/render-runner";
import type { YoutubeCompositionPlan } from "../../../../src/youtube/highlights/composer-types";
import { getLocalVideoRecord } from "../../../../src/youtube/local-ingest";

export const runtime = "nodejs";

function sourcePathForVideoId(videoId: string) {
  if (videoId.startsWith("local:")) {
    return getLocalVideoRecord(videoId)?.storagePath;
  }

  if (videoId.startsWith("video_asset_")) {
    return getVideoAsset(videoId)?.storagePath;
  }

  return undefined;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { plan?: YoutubeCompositionPlan } | null;
  const plan = body?.plan;

  if (!plan?.clips?.length) {
    return NextResponse.json({ error: "Missing render plan clips" }, { status: 400 });
  }

  const sourcePathByVideoId = Object.fromEntries(
    [...new Set(plan.clips.map((clip) => clip.sourceVideoId))].map((videoId) => [
      videoId,
      sourcePathForVideoId(videoId),
    ])
  );
  const workDir = videoOpsStorePath(join("renders", plan.id.replace(/[^a-z0-9.-]+/gi, "_")));
  const outputPath = join(workDir, "output.mp4");
  const renderPlan = buildFfmpegRenderPlan({
    plan,
    sourcePathByVideoId,
    workDir,
    outputPath,
  });

  if (!renderPlan.available) {
    return NextResponse.json({ error: renderPlan.reason }, { status: 422 });
  }

  try {
    const result = await executeFfmpegRenderPlan(renderPlan);
    return NextResponse.json({ result, outputPath });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Video render failed" },
      { status: 500 }
    );
  }
}
