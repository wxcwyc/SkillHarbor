import { NextResponse } from "next/server";

import { searchYoutubeAnalysis } from "../../../../../src/youtube/api";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const videoId = requestUrl.searchParams.get("videoId")?.trim();
  const query = requestUrl.searchParams.get("q")?.trim() ?? "";

  if (!videoId) {
    return NextResponse.json({ error: "Missing videoId" }, { status: 400 });
  }

  try {
    return NextResponse.json(await searchYoutubeAnalysis({ videoId, query }));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown YouTube analysis search failure" },
      { status: 500 }
    );
  }
}
