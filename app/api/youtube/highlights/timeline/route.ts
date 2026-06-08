import { NextResponse } from "next/server";
import { getAnyLatestYoutubeHighlightTimeline } from "../../../../../src/youtube/store";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const videoId = new URL(request.url).searchParams.get("videoId")?.trim();
  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  const timeline = await getAnyLatestYoutubeHighlightTimeline(videoId);
  if (!timeline) {
    return NextResponse.json({ error: "No timeline found" }, { status: 404 });
  }

  return NextResponse.json(timeline);
}
