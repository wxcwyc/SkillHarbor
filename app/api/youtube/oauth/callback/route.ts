import { NextResponse } from "next/server";

import { getSharedPublishingDatabase } from "../../../../../src/video/publishing/shared-database";
import {
  createYouTubeOAuthService,
  toYouTubeOAuthErrorResponse,
} from "../../../../../src/video/publishing/youtube-oauth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const service = createYouTubeOAuthService({
      db: getSharedPublishingDatabase(),
      fetch,
      clientId: process.env.YOUTUBE_CLIENT_ID,
      clientSecret: process.env.YOUTUBE_CLIENT_SECRET,
      redirectUri: process.env.YOUTUBE_REDIRECT_URI,
    });
    await service.completeCallback({
      code: url.searchParams.get("code"),
      state: url.searchParams.get("state"),
    });
    return new NextResponse(null, {
      status: 303,
      headers: {
        location: "/clip/publications/channels?youtube=connected",
      },
    });
  } catch (error) {
    const { status, body } = toYouTubeOAuthErrorResponse(error);
    return NextResponse.json(body, { status });
  }
}
