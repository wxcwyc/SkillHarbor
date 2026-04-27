import { NextResponse } from "next/server";

import { getYoutubeDetailSummary } from "../../../../src/youtube/api";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const url = requestUrl.searchParams.get("url")?.trim();
  const videoId = requestUrl.searchParams.get("videoId")?.trim();
  const summaryUrl = url || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : "");

  if (!summaryUrl) {
    return NextResponse.json({ error: "Missing url or videoId" }, { status: 400 });
  }

  const summary = await getYoutubeDetailSummary({ url: summaryUrl });
  return NextResponse.json({ summary });
}
