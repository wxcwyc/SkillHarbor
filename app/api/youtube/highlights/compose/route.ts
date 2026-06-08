import { NextResponse } from "next/server";
import { getAnyLatestYoutubeHighlightTimeline } from "../../../../../src/youtube/store";
import { buildCompositionPlanFromTimeline } from "../../../../../src/youtube/highlights/compose-builder";
import { upsertCompositionPlan } from "../../../../../src/youtube/highlights/compose-store";
import type { YoutubeCompositionPlan } from "../../../../../src/youtube/highlights/composer-types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let plan: YoutubeCompositionPlan | null = null;
  try {
    plan = (await request.json()) as YoutubeCompositionPlan;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!plan?.videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }
  const shouldBuildFromTimeline =
    !("clips" in plan) &&
    !("id" in plan) &&
    !("profileId" in plan) &&
    !("timelineId" in plan);
  if (shouldBuildFromTimeline) {
    const timeline = await getAnyLatestYoutubeHighlightTimeline(plan.videoId);
    if (!timeline) {
      return NextResponse.json({ error: "No timeline found" }, { status: 404 });
    }
    const generatedPlan = buildCompositionPlanFromTimeline(timeline);
    const result = await upsertCompositionPlan(generatedPlan.videoId, generatedPlan);
    return NextResponse.json(result);
  }
  if (!Array.isArray(plan.clips)) {
    return NextResponse.json({ error: "Missing clips" }, { status: 400 });
  }

  const result = await upsertCompositionPlan(plan.videoId, plan);
  return NextResponse.json(result);
}
