import { NextResponse } from "next/server";

import { fetchGithubTrending } from "../../../../src/discovery/github";
import { fetchYoutubeHotVideos } from "../../../../src/discovery/youtube";

export async function GET() {
  const [trending, videos] = await Promise.all([
    fetchGithubTrending(),
    fetchYoutubeHotVideos()
  ]);

  return NextResponse.json({
    trending,
    videos
  });
}
